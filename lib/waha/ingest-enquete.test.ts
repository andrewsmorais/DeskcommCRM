import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

/**
 * O VOTO NA ENQUETE DO MENU vira resposta do cliente (`poll.vote`).
 *
 * Entra pelo caminho de produção (`dispatchWahaEvent`), como os irmãos de
 * reação e citação. O que estas provas seguram:
 *   - o voto vira mensagem do contato com o TEXTO da opção, na conversa da
 *     ENQUETE (nunca resolvida pelo remetente, que pode vir como `@lid`);
 *   - carimba a conversa e roda a pós-entrada (é o que entrega ao chatbot);
 *   - voto nosso, voto desmarcado, enquete que não é nossa e texto que não é
 *     opção daquela enquete são ignorados;
 *   - a reentrega do mesmo voto não duplica.
 */

const carimbos = vi.hoisted(() => ({ marcadas: [] as unknown[], efeitos: [] as unknown[] }));
vi.mock("@/lib/channels/marcar-conversa", () => ({
  marcarConversaComMensagem: async (_a: unknown, args: unknown) => {
    carimbos.marcadas.push(args);
  },
}));
vi.mock("@/lib/channels/pos-entrada", () => ({
  aplicarEfeitosPosEntrada: async (_a: unknown, args: unknown) => {
    carimbos.efeitos.push(args);
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } }));

import { dispatchWahaEvent, type WahaEnvelope } from "@/lib/waha/ingest";

type Linha = Record<string, unknown>;

function banco(linhas: Linha[], sessoesDoChatbot: Linha[] = [SESSAO_ESPERANDO]) {
  const inseridas: Linha[] = [];
  const admin = {
    from(tabela: string) {
      if (tabela === "chatbot_sessions") {
        const filtros: Array<[string, unknown]> = [];
        const cadeia = {
          select: () => cadeia,
          eq(c: string, v: unknown) {
            filtros.push([c, v]);
            return cadeia;
          },
          limit: () => cadeia,
          async maybeSingle() {
            return { data: sessoesDoChatbot.find((l) => filtros.every(([c, v]) => l[c] === v)) ?? null, error: null };
          },
        };
        return cadeia;
      }
      if (tabela !== "messages") throw new Error(`tabela inesperada: ${tabela}`);
      return {
        select() {
          const filtros: Array<[string, unknown]> = [];
          let externos: string[] = [];
          const cadeia = {
            eq(c: string, v: unknown) {
              filtros.push([c, v]);
              return cadeia;
            },
            in(c: string, v: string[]) {
              if (c === "external_id") externos = v;
              return cadeia;
            },
            limit: () => cadeia,
            async maybeSingle() {
              const achada = [...linhas, ...inseridas].find(
                (l) => filtros.every(([c, v]) => l[c] === v) && externos.includes(l.external_id as string),
              );
              return { data: achada ?? null, error: null };
            },
          };
          return cadeia;
        },
        insert(linha: Linha) {
          return {
            select: () => ({
              async maybeSingle() {
                if ([...linhas, ...inseridas].some((l) => l.external_id === linha.external_id))
                  return { data: null, error: { code: "23505", message: "duplicate" } };
                inseridas.push({ ...linha, id: `nova-${inseridas.length + 1}` });
                return { data: { id: `nova-${inseridas.length}` }, error: null };
              },
            }),
          };
        },
      };
    },
  };
  return { admin, inseridas };
}

const SESSAO_ESPERANDO: Linha = {
  id: "sessao-do-chatbot",
  organization_id: "org-1",
  conversation_id: "conversa-1",
  status: "waiting_input",
};

const ENQUETE: Linha = {
  id: "msg-enquete",
  organization_id: "org-1",
  channel_session_id: "sessao-1",
  conversation_id: "conversa-1",
  contact_id: "contato-1",
  direction: "outbound",
  external_id: "3EB0ABCDEF123456",
  metadata: { escolhas: { pergunta: "Com quem?", opcoes: ["Vinícius", "Pedro"], enquete: true } },
};

const sessao = { id: "sessao-1", organization_id: "org-1", status: "WORKING" } as unknown as Parameters<
  typeof dispatchWahaEvent
>[1];

const voto = (extra: { selectedOptions?: string[]; fromMe?: boolean; pollId?: string; voteId?: string } = {}) =>
  ({
    event: "poll.vote",
    session: "s1",
    payload: {
      vote: {
        id: extra.voteId ?? "true_999@lid_VOTO1",
        from: "999@lid",
        fromMe: extra.fromMe ?? false,
        selectedOptions: extra.selectedOptions ?? ["Vinícius"],
        timestamp: 1_766_000_000,
      },
      poll: { id: extra.pollId ?? "true_999@lid_3EB0ABCDEF123456", to: "999@lid", fromMe: true },
    },
  }) as unknown as WahaEnvelope;

beforeEach(() => {
  carimbos.marcadas.length = 0;
  carimbos.efeitos.length = 0;
});

describe("poll.vote: o voto vira a resposta do cliente", () => {
  it("grava a opção como mensagem do contato, na conversa da enquete, e entrega ao pipeline", async () => {
    const { admin, inseridas } = banco([ENQUETE]);
    await dispatchWahaEvent(admin as never, sessao, voto(), "req-1");
    expect(inseridas).toHaveLength(1);
    expect(inseridas[0]).toMatchObject({
      organization_id: "org-1",
      conversation_id: "conversa-1",
      contact_id: "contato-1",
      direction: "inbound",
      body: "Vinícius",
      external_id: "true_999@lid_VOTO1",
    });
    expect(carimbos.marcadas).toHaveLength(1);
    expect(carimbos.efeitos).toEqual([
      // `escolhaDeMenu`: o toque na opção não passa pela detecção de pedido de saída.
      expect.objectContaining({
        conversationId: "conversa-1",
        contactId: "contato-1",
        texto: "Vinícius",
        escolhaDeMenu: true,
      }),
    ]);
  });

  it("reentrega do mesmo voto não duplica nem acorda o pipeline de novo", async () => {
    const { admin, inseridas } = banco([ENQUETE]);
    await dispatchWahaEvent(admin as never, sessao, voto(), "req-1");
    await dispatchWahaEvent(admin as never, sessao, voto(), "req-2");
    expect(inseridas).toHaveLength(1);
    expect(carimbos.efeitos).toHaveLength(1);
  });

  it.each([
    ["voto nosso", { fromMe: true }],
    ["voto desmarcado", { selectedOptions: [] }],
    ["enquete que não é nossa", { pollId: "true_999@lid_OUTRA" }],
    ["texto que não é opção da enquete", { selectedOptions: ["Opção forjada"] }],
  ])("%s: ignorado", async (_nome, extra) => {
    const { admin, inseridas } = banco([ENQUETE]);
    await dispatchWahaEvent(admin as never, sessao, voto(extra), "req-1");
    expect(inseridas).toHaveLength(0);
    expect(carimbos.efeitos).toHaveLength(0);
  });

  it("chatbot que não espera mais resposta: o toque na enquete antiga é ignorado", async () => {
    for (const sessoes of [[], [{ ...SESSAO_ESPERANDO, status: "completed" }], [{ ...SESSAO_ESPERANDO, conversation_id: "outra" }]]) {
      const { admin, inseridas } = banco([ENQUETE], sessoes);
      await dispatchWahaEvent(admin as never, sessao, voto(), "req-1");
      expect(inseridas).toHaveLength(0);
    }
    expect(carimbos.efeitos).toHaveLength(0);
  });

  it("enquete mandada por outro número da empresa não serve de ponte", async () => {
    const { admin, inseridas } = banco([{ ...ENQUETE, channel_session_id: "outro-numero" }]);
    await dispatchWahaEvent(admin as never, sessao, voto(), "req-1");
    expect(inseridas).toHaveLength(0);
  });

  it("enquete de outra organização não serve de ponte", async () => {
    const { admin, inseridas } = banco([{ ...ENQUETE, organization_id: "org-2" }]);
    await dispatchWahaEvent(admin as never, sessao, voto(), "req-1");
    expect(inseridas).toHaveLength(0);
  });
});
