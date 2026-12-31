import { afterEach, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { createLogger } from "../../obs/logger";

const envioNormal = vi.hoisted(() => vi.fn());
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: envioNormal }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));

import { deveRetomarSessao, redriveQueued } from "./session-reconciler";

afterEach(() => vi.restoreAllMocks());

/**
 * A regra que decide se o watchdog RELIGA a sessão. Religar FAILED é o que o
 * vigia de saúde recusa (pode ser banimento); SCAN_QR_CODE e STARTING já têm
 * dono. Só STOPPED: credencial no disco, sessão parada depois de restart.
 */
describe("deveRetomarSessao", () => {
  it("retoma só STOPPED", () => {
    expect(deveRetomarSessao("STOPPED")).toBe(true);
    expect(deveRetomarSessao("stopped")).toBe(true);
  });

  it.each(["WORKING", "STARTING", "SCAN_QR_CODE", "FAILED", ""])(
    "não religa %s — ou já está no ar, ou precisa de humano",
    (status) => {
      expect(deveRetomarSessao(status)).toBe(false);
    },
  );
});

describe("redrive pré-go-live", () => {
  it("não envia se a releitura da configuração falha", async () => {
    const send = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
    const { query } = bancoComFila([presa({ id: "message-test", organization_id: "org-test" })], {
      acesso: () => { throw new Error("banco indisponível"); },
    });

    expect(await redriveQueued({ query } as unknown as pg.Pool, {
      wahaBaseUrl: "http://127.0.0.1:9999", wahaApiKey: "test-key",
      intervalMs: 1, redriveMinAgeMs: 0, redriveBatchSize: 10, redriveSpacingMs: 0, agora: RELOGIO,
    }, createLogger())).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(expect.stringMatching(/select s\.metadata[\s\S]*m\.organization_id = \$2/), ["message-test", "org-test"]);
  });
});

/**
 * O RESGATE ALCANÇA A MENSAGEM QUE A AUTOMAÇÃO DEIXOU NA FILA (#652).
 *
 * O carimbo novo só é honesto se o resgate de `queued` souber dele. O registro
 * da automação conta com este resgate quando diz que o envio ficou adiado
 * (`lib/automation/desfecho-do-envio.ts`): uma linha `'automation'` presa com o
 * canal fora ficaria `queued` para sempre enquanto a Atividade da regra diz que
 * a mensagem ainda vai sair.
 *
 * O banco falso abaixo APLICA o filtro de `sent_via` que está na consulta —
 * devolver a linha de qualquer jeito faria o teste passar nos dois mundos, e é
 * justamente o vocabulário da consulta que está sob teste.
 */
function vocabularioDeSentVia(sql: string): string[] | null {
  const igual = /sent_via\s*=\s*'([a-z_]+)'/i.exec(sql);
  const conjunto = /sent_via\s+in\s*\(([^)]*)\)/i.exec(sql);
  if (!igual && !conjunto) return null;
  return [
    ...(igual ? [igual[1]!] : []),
    ...(conjunto ? [...conjunto[1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!) : []),
  ];
}

interface LinhaPresa {
  id: string;
  organization_id: string;
  conversation_id: string;
  body: string;
  sent_via: string;
  waha_session_name: string;
  wa_identity: string | null;
  wa_lid: string | null;
  phone_number: string | null;
  is_group: boolean;
  group_chat_id: string | null;
  type: string;
  metadata: Record<string, unknown>;
  [coluna: string]: unknown;
}

const RELOGIO = () => new Date("2026-12-30T15:00:00Z"); // meio-dia em São Paulo: janela aberta

function presa(troca: Partial<LinhaPresa> = {}): LinhaPresa {
  return {
    id: "m-1", organization_id: "org-1", conversation_id: "conversa-1", channel_session_id: "sessao-1",
    contact_id: "contato-1", body: "Olá!", sent_via: "ai", sent_by_user_id: null, type: "text",
    media_url: null, media_storage_path: null, media_mime: null, media_size_bytes: null,
    reply_to_message_id: null, metadata: {}, daily_message_limit: null, waha_session_name: "default",
    wa_identity: null, wa_lid: null, phone_number: "+5531999998888", is_group: false, group_chat_id: null,
    ...troca,
  };
}

function bancoComFila(fila: LinhaPresa[], opcoes: { acesso?: () => never } = {}) {
  const consultas: string[] = [];
  const query = vi.fn(async (sql: string) => {
    consultas.push(sql);
    if (/count\(\*\)/i.test(sql)) return { rows: [{ n: "0" }] };
    if (/with fila as/i.test(sql)) {
      const vocabulario = vocabularioDeSentVia(sql);
      if (vocabulario === null) return { rows: [] };
      return { rows: fila.filter((l) => vocabulario.includes(l.sent_via)).map((l) => ({ ...l })) };
    }
    if (/'reenvio_iniciado_em', \$3/.test(sql)) return { rows: [{ metadata: { ...fila[0]?.metadata, reenvio_iniciado_em: "agora" } }] };
    if (/select\s+s\.metadata/i.test(sql)) {
      opcoes.acesso?.();
      return { rows: fila.length === 0 ? [] : [{ metadata: {}, phone_number: "+5531999998888" }] };
    }
    return { rows: [] };
  });
  return { query, consultas };
}

describe("resgate da fila — a mensagem da AUTOMAÇÃO é alcançada (#652)", () => {
  it("⭐ linha `sent_via='automation'` presa em queued é reenviada pelo watchdog", async () => {
    const send = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ id: { id: "3EB0ABCDEF" } }), { status: 200 }));
    const { query } = bancoComFila([
      presa({
        id: "m-automacao",
        organization_id: "org-1",
        conversation_id: "conversa-1",
        body: "Olá! Vi que você preencheu o formulário.",
        sent_via: "automation",
        waha_session_name: "default",
        wa_identity: null,
        wa_lid: null,
        phone_number: "+5531999998888",
        is_group: false,
        group_chat_id: null,
      }),
    ]);

    const reenviadas = await redriveQueued({ query } as unknown as pg.Pool, {
      wahaBaseUrl: "http://127.0.0.1:9999",
      wahaApiKey: "test-key",
      intervalMs: 1,
      redriveMinAgeMs: 0,
      redriveBatchSize: 10,
      redriveSpacingMs: 0, agora: RELOGIO,
    }, createLogger());

    expect(
      reenviadas,
      "a mensagem da automação ficou presa em `queued`: o resgate só olha sent_via='ai'",
    ).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("CONTROLE: a linha de dispositivo externo não é reenviada — quem a mandou não foi o CRM", async () => {
    // Sem esta direção, um resgate que ignorasse o filtro passaria — e reenviar
    // uma mensagem do celular é mandar de novo o que a pessoa já escreveu.
    const send = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    const { query } = bancoComFila([
      presa({
        id: "m-celular",
        organization_id: "org-1",
        conversation_id: "conversa-1",
        body: "oi, tudo bem?",
        sent_via: "external_device",
        waha_session_name: "default",
        wa_identity: null,
        wa_lid: null,
        phone_number: "+5531999998888",
        is_group: false,
        group_chat_id: null,
      }),
    ]);

    expect(
      await redriveQueued({ query } as unknown as pg.Pool, {
        wahaBaseUrl: "http://127.0.0.1:9999",
        wahaApiKey: "test-key",
        intervalMs: 1,
        redriveMinAgeMs: 0,
        redriveBatchSize: 10,
        redriveSpacingMs: 0, agora: RELOGIO,
      }, createLogger()),
    ).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});


describe("o que não é texto simples sai pelo envio NORMAL, na mesma linha", () => {
  const cfg = {
    wahaBaseUrl: "http://127.0.0.1:9999", wahaApiKey: "test-key", intervalMs: 1,
    redriveMinAgeMs: 0, redriveBatchSize: 10, redriveSpacingMs: 0, agora: RELOGIO,
  };

  it.each([
    ["foto", { type: "image", body: "Olha a cor", media_storage_path: "org-1/conversa-1/a.jpg", media_mime: "image/jpeg", media_size_bytes: "10" }],
    ["foto sem legenda", { type: "image", body: null, media_url: "https://exemplo.com/a.jpg" }],
    ["menu do chatbot", { type: "text", metadata: { escolhas: { pergunta: "Qual?", opcoes: ["A", "B"] } } }],
    ["resposta citando outra", { type: "text", reply_to_message_id: "m-0" }],
  ])("%s", async (_nome, troca) => {
    envioNormal.mockReset().mockResolvedValue({ status: "sent" });
    const direto = vi.spyOn(globalThis, "fetch");
    const linha = presa(troca as Partial<LinhaPresa>);
    const { query } = bancoComFila([linha]);
    expect(await redriveQueued({ query } as unknown as pg.Pool, cfg, createLogger())).toBe(1);
    expect(direto, "saiu só o texto, sem o arquivo").not.toHaveBeenCalled();
    const [, ctx, input] = envioNormal.mock.calls[0]!;
    expect(ctx).toMatchObject({ organization_id: "org-1", internalMessageId: "m-1", actor: { type: "ai_agent" } });
    expect(input).toMatchObject({
      conversation_id: "conversa-1",
      type: linha.type,
      // A reserva vai junto: é ela que diz ao envio que quem chama é o vigia.
      metadata: { reenvio_iniciado_em: "agora" },
    });
    expect(input.media_storage_path ?? null).toBe(linha.media_storage_path);
    expect(input.media_url ?? null).toBe(linha.media_url);
    expect(input.reply_to_message_id ?? null).toBe(linha.reply_to_message_id);
  });

  it("autoria preservada: a agendada segue em nome de quem agendou", async () => {
    envioNormal.mockReset().mockResolvedValue({ status: "sent" });
    const { query } = bancoComFila([presa({ sent_via: "user", sent_by_user_id: "ana", type: "image", media_url: "https://exemplo.com/a.jpg" })]);
    await redriveQueued({ query } as unknown as pg.Pool, cfg, createLogger());
    expect(envioNormal.mock.calls[0]![1].actor).toEqual({ type: "user", id: "ana" });
  });
});
