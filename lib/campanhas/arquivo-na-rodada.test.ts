import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { recordSend } from "@/lib/agent-engine/pacing/store";
import { beginServiceAtOrigin } from "@/lib/atendimento/origem";
import { audit } from "@/lib/audit";
import { RODAPE_PADRAO } from "./rodape";
import { rodarUmaRodadaDeCampanha } from "@/lib/campanhas/rodada";
import { verificarRecursoDoPlano } from "@/lib/billing/acesso";

vi.mock("@/lib/billing/acesso", () => ({ verificarRecursoDoPlano: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: vi.fn() }));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({
  getRequestPool: vi.fn(() => ({ query: vi.fn() })),
}));
vi.mock("@/lib/agent-engine/pacing/engine", () => ({
  decidePacing: () => ({ allow: true }),
  dayStartInTz: (agora: Date) => agora,
}));
vi.mock("@/lib/agent-engine/pacing/store", () => ({
  loadChannelKnobs: vi.fn(async () => ({ knobs: { timezone: "UTC" }, numberActivatedAt: null })),
  loadPacingState: vi.fn(async () => ({ sentToday: 0, lastSentAt: null })),
  recordSend: vi.fn(async () => undefined),
}));
vi.mock("@/lib/atendimento/origem", () => ({ beginServiceAtOrigin: vi.fn() }));
vi.mock("@/lib/campanhas/elegibilidade", () => ({
  motivoParaExcluir: () => null,
  recusouMarketing: () => false,
}));
vi.mock("@/lib/campanhas/exclusoes", () => ({ hashDoEndereco: () => "hash-fixture" }));
vi.mock("@/lib/campanhas/rodizio", () => ({
  poolDaCampanha: (principal: string) => [principal],
  escolherNumero: () => ({ sessionId: "canal", motivo: "principal" }),
}));
vi.mock("@/lib/campanhas/ritmo", () => ({
  podeMandarAgora: () => ({ pode: true }),
  proximaTentativa: () => null,
}));

const ORG = "org-da-campanha";
const AGORA = new Date("2026-10-16T12:00:00Z");
const BASE = {
  id: "campanha-1",
  organization_id: ORG,
  channel_session_id: "canal",
  name: "Campanha",
  message_body: "Olá!",
  content_version: 1,
  intervalo_segundos: null,
  janela_inicio_hora: null,
  janela_fim_hora: null,
  teto_diario: null,
  teto_horario: null,
};
const midia = (tipo: string, mime: string) => ({
  tipo,
  storage_path: `${ORG}/campanhas/campanha-1/00000000-0000-4000-8000-000000000001.bin`,
  media_mime: mime,
  media_size_bytes: 1000,
});

interface Consulta {
  tabela: string;
  campos: string;
  alteracao?: Record<string, unknown>;
  filtros: Array<[string, unknown]>;
}

function banco(
  campanha: Record<string, unknown>,
  {
    urlAssinada = "https://supa.example/storage/v1/object/sign/x" as string | null,
    settings = undefined as unknown,
  } = {},
) {
  const pausaAplicada = true;
  const erroNaPausa = false;
  const consultas: Consulta[] = [];
  const tabelas: string[] = [];
  const from = (tabela: string) => {
    tabelas.push(tabela);
    const consulta: Consulta = { tabela, campos: "", filtros: [] };
    const resposta = () => {
      consultas.push(consulta);
      // A leitura do rodapé (`settings`) é a única de `organizations` que pede
      // UMA linha; as outras (suspensas, paradas) pedem lista.
      if (tabela === "organizations")
        return consulta.campos === "settings" ? { data: { settings }, error: null } : { data: [], error: null };
      if (tabela === "campaigns") {
        if (!consulta.alteracao) return { data: [campanha], error: null };
        if (consulta.alteracao.status === "paused")
          return {
            data: pausaAplicada ? [{ id: campanha.id }] : [],
            error: erroNaPausa ? { message: "Banco indisponível" } : null,
          };
        return { data: [], error: null };
      }
      if (tabela === "channel_sessions")
        return { data: { status: "WORKING", daily_message_limit: null }, error: null };
      if (tabela === "campaign_suppressions") return { data: null, error: null };
      if (tabela === "campaign_recipients") {
        if (consulta.alteracao?.status === "sending")
          return { data: [{ id: "destinatario" }], error: null };
        if (consulta.alteracao || consulta.campos === "sent_at") return { data: [], error: null };
        return {
          data: [
            {
              id: "destinatario",
              contact_id: "contato",
              recipient_address: "endereco-de-teste",
              rendered_body: null,
              contacts: {
                id: "contato",
                name: "Pessoa",
                phone_number: null,
                is_blocked: false,
                is_anonymized: false,
                consent: null,
              },
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    };
    const builder = {
      select: (campos: string) => {
        consulta.campos = campos;
        return builder;
      },
      update: (alteracao: Record<string, unknown>) => {
        consulta.alteracao = alteracao;
        return builder;
      },
      eq: (coluna: string, valor: unknown) => {
        consulta.filtros.push([coluna, valor]);
        return builder;
      },
      lte: () => builder,
      gte: () => builder,
      or: () => builder,
      not: () => builder,
      in: () => builder,
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => resposta(),
      then: (resolve: (valor: ReturnType<typeof resposta>) => unknown) =>
        Promise.resolve(resposta()).then(resolve),
    };
    return builder;
  };
  const storage = {
    from: () => ({
      createSignedUrl: async () =>
        urlAssinada ? { data: { signedUrl: urlAssinada }, error: null } : { data: null, error: { message: "Object not found" } },
    }),
  };
  // A janela do worker vem da função do banco (0585): uma campanha por número.
  const rpc = async () => ({ data: [campanha], error: null });
  return { admin: { from, storage, rpc } as unknown as SupabaseClient, consultas, tabelas };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(verificarRecursoDoPlano).mockResolvedValue({ ok: true });
  vi.mocked(beginServiceAtOrigin).mockResolvedValue({ conversation_id: "conversa" } as Awaited<
    ReturnType<typeof beginServiceAtOrigin>
  >);
  vi.mocked(sendMessageHandler).mockResolvedValue({ id: "mensagem", status: "sent" } as Awaited<
    ReturnType<typeof sendMessageHandler>
  >);
});

const entradas = () => vi.mocked(sendMessageHandler).mock.calls.map((c) => c[2] as Record<string, unknown>);
const contextos = () => vi.mocked(sendMessageHandler).mock.calls.map((c) => c[1] as unknown as Record<string, unknown>);

describe("o arquivo da campanha na rodada", () => {
  it("sem arquivo, continua uma bolha de texto, com a chave de sempre", async () => {
    const stub = banco({ ...BASE, midia: null });
    expect((await rodarUmaRodadaDeCampanha(stub.admin, AGORA)).enviadas).toBe(1);
    expect(entradas()).toHaveLength(1);
    expect(entradas()[0]).toMatchObject({ type: "text", body: `Olá!\n\n${RODAPE_PADRAO}` });
    expect(entradas()[0]!.media_url).toBeUndefined();
    expect((entradas()[0]!.metadata as Record<string, unknown>).idempotency_key).toBe("campaign:destinatario");
  });

  it("foto: uma bolha, com o texto como legenda e a URL assinada", async () => {
    const stub = banco({ ...BASE, midia: midia("image", "image/jpeg") });
    expect((await rodarUmaRodadaDeCampanha(stub.admin, AGORA)).enviadas).toBe(1);
    expect(entradas()).toHaveLength(1);
    expect(entradas()[0]).toMatchObject({
      type: "image",
      body: `Olá!\n\n${RODAPE_PADRAO}`,
      media_url: "https://supa.example/storage/v1/object/sign/x",
      media_mime: "image/jpeg",
    });
  });

  it("áudio: o texto primeiro, depois o áudio — chaves distintas, a última é a de sempre", async () => {
    const stub = banco({ ...BASE, midia: midia("audio", "audio/ogg") });
    expect((await rodarUmaRodadaDeCampanha(stub.admin, AGORA)).enviadas).toBe(1);
    expect(entradas().map((e) => e.type)).toEqual(["text", "audio"]);
    expect(entradas()[1]!.body).toBeUndefined();
    const chaves = entradas().map((e) => (e.metadata as Record<string, unknown>).idempotency_key);
    expect(chaves).toEqual(["campaign:destinatario:0", "campaign:destinatario"]);
    const ids = contextos().map((c) => c.internalMessageId);
    expect(new Set(ids).size).toBe(2);
  });

  it("áudio não sai sozinho quando o texto falhou", async () => {
    vi.mocked(sendMessageHandler).mockResolvedValueOnce({ id: "m", status: "failed" } as Awaited<
      ReturnType<typeof sendMessageHandler>
    >);
    const stub = banco({ ...BASE, midia: midia("audio", "audio/ogg") });
    expect((await rodarUmaRodadaDeCampanha(stub.admin, AGORA)).enviadas).toBe(0);
    expect(entradas().map((e) => e.type)).toEqual(["text"]);
  });

  it("arquivo sumido: não manda nada, devolve o destinatário à fila e pausa a campanha", async () => {
    const stub = banco({ ...BASE, midia: midia("video", "video/mp4") }, { urlAssinada: null });
    const r = await rodarUmaRodadaDeCampanha(stub.admin, AGORA);
    expect(r.enviadas).toBe(0);
    expect(sendMessageHandler).not.toHaveBeenCalled();
    const devolvido = stub.consultas.find(
      (q) => q.tabela === "campaign_recipients" && q.alteracao?.status === "pending",
    );
    expect(devolvido?.filtros).toContainEqual(["status", "sending"]);
    const pausa = stub.consultas.find((q) => q.tabela === "campaigns" && q.alteracao?.status === "paused");
    expect(pausa?.alteracao).toMatchObject({ failure_code: "midia_indisponivel" });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "campaign.paused", metadata: { reason: "midia_indisponivel" } }),
    );
  });
});

describe("o rodapé de saída na rodada", () => {
  it("vem ligado por padrão, mesmo em organização que nunca abriu a configuração", async () => {
    const stub = banco({ ...BASE, midia: null }, { settings: {} });
    await rodarUmaRodadaDeCampanha(stub.admin, AGORA);
    expect(entradas()[0]!.body).toBe(`Olá!\n\n${RODAPE_PADRAO}`);
  });

  it("desligado em Campanhas › Configuração, a mensagem sai sem ele", async () => {
    const stub = banco(
      { ...BASE, midia: null },
      { settings: { campanhas: { rodape_ligado: false } } },
    );
    await rodarUmaRodadaDeCampanha(stub.admin, AGORA);
    expect(entradas()[0]!.body).toBe("Olá!");
  });

  it("com texto próprio, sai o texto da organização", async () => {
    const stub = banco(
      { ...BASE, midia: null },
      { settings: { campanhas: { rodape_texto: "Não quer mais? Responda PARE." } } },
    );
    await rodarUmaRodadaDeCampanha(stub.admin, AGORA);
    expect(entradas()[0]!.body).toBe("Olá!\n\nNão quer mais? Responda PARE.");
  });
});
