import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/channels/pos-entrada", () => ({ aplicarEfeitosPosEntrada: vi.fn() }));
vi.mock("@/lib/dev/kick-local-pipeline", () => ({ acelerarPipelineDeEventos: vi.fn() }));
vi.mock("@/lib/escalacao/atendimento-manual", () => ({ pausarIaPorAtendimentoManual: vi.fn() }));
vi.mock("@/lib/leads/atribuicao-de-anuncio", async (original) => ({ ...(await original<object>()), estamparAtribuicaoDoContato: vi.fn() }));
vi.mock("@/lib/plataformas-de-anuncio/google/atribuicao", () => ({ extrairEEstamparAtribuicaoGoogle: vi.fn() }));

import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";
import { dispatchWahaEvent, type WahaPayload } from "@/lib/waha/ingest";
import { FalhaTransitoriaDeIngestao } from "@/lib/waha/falha-transitoria";

/**
 * Auditoria run-11, pela porta de produção (`dispatchWahaEvent`):
 *   WA-4  localização, vários contatos e tipo sem leitura NÃO somem;
 *   WA-5  a edição e o "apagar para todos" do CLIENTE acham a mensagem dele;
 *   WA-9  falha do banco numa mensagem de grupo sobe, para o canal reentregar;
 *   WA-10 o ack só avança: "entregue" atrasado não desfaz a "lida".
 *
 * O banco é de mentira, mas os filtros são APLICADOS às linhas — devolver a linha
 * de qualquer jeito passaria nos dois mundos.
 */
type Linha = Record<string, unknown> & { external_id?: string | null; ack?: number | null };
const CHAT = "5531988887777@c.us";
const ID = "3EB0AAAABBBBCCCCDDDD";
const SESSAO = { id: "s-1", organization_id: "org-1", is_warmup_complete: null, warmup_started_at: null };

function banco(messages: Linha[] = [], erros: Record<string, { code?: string; message: string }> = {}) {
  const casaOu = (l: Linha, expressao: string) =>
    expressao.split(",").some((t) => {
      const [coluna, op, valor] = t.split(".");
      const v = l[coluna!] as number | null | undefined;
      return op === "is" ? v == null : v != null && v < Number(valor);
    });
  const from = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    let patch: Linha | null = null;
    let nova: Linha | null = null;
    const resolver = async () => {
      const erro = erros[tabela];
      if (erro) return { data: null, error: erro };
      if (tabela !== "messages") return { data: null, error: null };
      if (nova) {
        messages.push({ id: `m${messages.length}`, ...nova });
        return { data: { id: `m${messages.length - 1}` }, error: null };
      }
      const casadas = messages.filter((l) => filtros.every((f) => f(l)));
      if (patch) for (const l of casadas) Object.assign(l, patch);
      return { data: casadas, error: null };
    };
    const q = {
      select: () => q,
      insert: (l: Linha) => { nova = l; return q; },
      update: (l: Linha) => { patch = l; return q; },
      eq: (c: string, v: unknown) => { filtros.push((l) => l[c] === v); return q; },
      in: (c: string, v: unknown[]) => { filtros.push((l) => v.includes(l[c])); return q; },
      or: (e: string) => { filtros.push((l) => casaOu(l, e)); return q; },
      like: (c: string, padrao: string) => {
        const fim = padrao.replace("%", "").replace("\\", "");
        filtros.push((l) => String(l[c]).endsWith(fim));
        return q;
      },
      gte: () => q, is: () => q, limit: () => q, order: () => q,
      maybeSingle: async () => {
        const r = await resolver();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      },
      then: (ok: (v: unknown) => unknown, ruim?: (e: unknown) => unknown) => resolver().then(ok, ruim),
    };
    return q;
  };
  const rpc = async (fn: string) => ({
    data: fn === "fn_upsert_wa_contact" ? "contato-1" : fn === "fn_upsert_wa_conversation" ? "conversa-1" : null,
    error: null,
  });
  return { admin: { from, rpc }, messages };
}

const receber = (b: ReturnType<typeof banco>, event: string, payload: Record<string, unknown>) =>
  dispatchWahaEvent(b.admin as never, SESSAO as never, { event, session: "x", payload: payload as WahaPayload }, "req");
const doCliente = (extra: Record<string, unknown>) => ({
  id: `false_${CHAT}_${ID}`, from: CHAT, fromMe: false, timestamp: 1767100000, ...extra,
});
const vcard = (nome: string, tel: string) => `BEGIN:VCARD\nVERSION:3.0\nFN:${nome}\nTEL;waid=1:${tel}\nEND:VCARD`;

beforeEach(() => vi.mocked(aplicarEfeitosPosEntrada).mockClear());

describe("WA-4 — o que o cliente manda sem texto nem arquivo", () => {
  it.each([
    ["NOWEB", { _data: { message: { locationMessage: { degreesLatitude: -19.9, degreesLongitude: -43.9, name: "Loja" } } } }],
    ["NOWEB, ao vivo e em mensagem temporária", { _data: { message: { ephemeralMessage: { message: { liveLocationMessage: { degreesLatitude: -19.9, degreesLongitude: -43.9 } } } } } }],
    ["campo `location` do WAHA", { type: "location", location: { latitude: "-19.9", longitude: "-43.9" } }],
    ["WEBJS, com a miniatura no body", { type: "location", body: "/9j/4AAQSkZJRg", _data: { lat: -19.9, lng: -43.9 } }],
  ])("localização (%s) entra com o link do mapa e as coordenadas", async (_n, extra) => {
    const b = banco();
    await receber(b, "message.any", doCliente(extra));
    expect(b.messages).toHaveLength(1);
    expect(b.messages[0]).toMatchObject({
      type: "location",
      body: expect.stringContaining("https://maps.google.com/?q=-19.9,-43.9"),
      metadata: { location: { latitude: -19.9, longitude: -43.9 } },
    });
    expect(aplicarEfeitosPosEntrada).toHaveBeenCalledTimes(1);
  });

  it("vários contatos entram TODOS, com nome e telefone", async () => {
    const b = banco();
    await receber(b, "message.any", doCliente({
      _data: { message: { contactsArrayMessage: { contacts: [
        { displayName: "Ana", vcard: vcard("Ana", "+5531911112222") },
        { displayName: "Bruno", vcard: vcard("Bruno", "+5531933334444") },
      ] } } },
    }));
    expect(b.messages[0]).toMatchObject({ type: "text", body: "👤 Ana: +5531911112222\n👤 Bruno: +5531933334444" });
  });

  it("CONTROLE: um contato só continua sendo o cartão de sempre", async () => {
    const b = banco();
    await receber(b, "message.any", doCliente({ _data: { message: { contactMessage: { vcard: vcard("Ana", "+5531911112222") } } } }));
    expect(b.messages[0]).toMatchObject({ type: "contact", body: expect.stringContaining("BEGIN:VCARD") });
  });

  it("tipo que o CRM não lê entra com aviso, e diz qual era", async () => {
    const b = banco();
    await receber(b, "message.any", doCliente({ _data: { message: { messageContextInfo: {}, orderMessage: { orderId: "1" } } } }));
    expect(b.messages[0]).toMatchObject({
      type: "text",
      body: expect.stringContaining("ainda não mostra"),
      metadata: { raw_type: "orderMessage" },
    });
  });

  it.each([
    ["nada no payload", {}],
    ["sincronia do aparelho", { _data: { message: { protocolMessage: { type: 5 } } } }],
    ["chave de grupo", { _data: { message: { senderKeyDistributionMessage: {}, messageContextInfo: {} } } }],
    ["voto de enquete", { _data: { message: { pollUpdateMessage: {} } } }],
    ["só o álbum que embrulha as fotos", { _data: { message: { albumMessage: { expectedImageCount: 3 } } } }],
  ])("CONTROLE: evento técnico continua fora (%s)", async (_n, extra) => {
    const b = banco();
    await receber(b, "message.any", doCliente(extra));
    expect(b.messages).toHaveLength(0);
    expect(aplicarEfeitosPosEntrada).not.toHaveBeenCalled();
  });
});

describe("WA-5 — edição e apagamento", () => {
  const gravadas = () => [
    { id: "cliente", organization_id: "org-1", external_id: `false_${CHAT}_${ID}`, body: "preço 100" },
    { id: "nossa", organization_id: "org-1", external_id: "3EB0NOSSANOSSANOSSA1", body: "ok" },
    { id: "vizinha", organization_id: "org-2", external_id: `false_${CHAT}_${ID}`, body: "de outra empresa" },
  ];

  it.each([["só a cauda", ID], ["o id composto", `false_${CHAT}_${ID}`]])(
    "a edição do cliente acha a mensagem dele quando o evento traz %s",
    async (_n, editedMessageId) => {
      const b = banco(gravadas());
      await receber(b, "message.edited", doCliente({ id: `false_${CHAT}_OUTRO`, editedMessageId, body: "preço 90" }));
      expect(b.messages.map((m) => m.body)).toEqual(["preço 90", "ok", "de outra empresa"]);
      expect(b.messages[0]).toHaveProperty("edited_at");
    },
  );

  it("o 'apagar para todos' do cliente carimba a mensagem dele, mesmo com o chat em outro formato", async () => {
    const b = banco(gravadas());
    await receber(b, "message.revoked", { id: "x", from: "999@lid", revokedMessageId: ID });
    expect(b.messages[0]).toHaveProperty("revoked_at");
    expect(b.messages[1]).not.toHaveProperty("revoked_at");
    expect(b.messages[2]).not.toHaveProperty("revoked_at");
  });

  it("a nossa, gravada só com a cauda, segue sendo achada", async () => {
    const b = banco(gravadas());
    await receber(b, "message.revoked", { id: "x", from: CHAT, revokedMessageId: `true_${CHAT}_3EB0NOSSANOSSANOSSA1` });
    expect(b.messages[1]).toHaveProperty("revoked_at");
    expect(b.messages[0]).not.toHaveProperty("revoked_at");
  });
});

describe("WA-9 — mensagem de grupo e falha do banco", () => {
  it("a chave do grupo não pôde ser lida: a falha SOBE em vez de virar 'grupo desligado'", async () => {
    const b = banco([], { channel_session_groups: { code: "57014", message: "statement timeout" } });
    await expect(
      receber(b, "message.any", { id: `false_1@g.us_${ID}_2@c.us`, from: "1@g.us", participant: "2@c.us", body: "oi" }),
    ).rejects.toBeInstanceOf(FalhaTransitoriaDeIngestao);
  });

  it("CONTROLE: grupo desligado segue descartado em silêncio", async () => {
    const b = banco();
    await receber(b, "message.any", { id: `false_1@g.us_${ID}_2@c.us`, from: "1@g.us", participant: "2@c.us", body: "oi" });
    expect(b.messages).toHaveLength(0);
  });
});

describe("WA-10 — o ack só avança", () => {
  const acks = async (inicial: number | null, ...chegam: number[]) => {
    const b = banco([{ organization_id: "org-1", external_id: ID, ack: inicial, status: "sent" }]);
    for (const ack of chegam) await receber(b, "message.ack", { id: `true_${CHAT}_${ID}`, ack });
    return b.messages[0]!;
  };

  it("enviada → entregue → lida", async () => {
    expect(await acks(0, 1, 2, 3)).toMatchObject({ ack: 3, status: "read", read_at: expect.any(String) });
  });
  it("'entregue' que chega depois da 'lida' não a desfaz", async () => {
    expect(await acks(0, 3, 2)).toMatchObject({ ack: 3, status: "read" });
  });
  it("sem ack ainda, o primeiro vale", async () => {
    expect(await acks(null, 2)).toMatchObject({ ack: 2, status: "delivered" });
  });
  it("pendente (0) não põe de volta em 'enviando' o que já saiu", async () => {
    expect(await acks(null, 0)).toMatchObject({ status: "sent" });
  });
  it("falha do banco no ack pede a reentrega", async () => {
    const b = banco([], { messages: { code: "57014", message: "timeout" } });
    await expect(receber(b, "message.ack", { id: `true_${CHAT}_${ID}`, ack: 3 })).rejects.toBeInstanceOf(FalhaTransitoriaDeIngestao);
  });
});
