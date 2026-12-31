/**
 * A sessão que espera uma resposta, contra o Postgres real e o CÓDIGO REAL do
 * executor (auditoria run-11, 30/12/2026):
 *   - CB-1: o dono responde pelo celular → o chatbot não fala por cima, nem pela
 *     mensagem que chega, nem pelo relógio; o "Aguardar" espera a vez;
 *   - CB-2: conversa encerrada ou pergunta de mais de um dia → "Oi, bom dia!" abre
 *     conversa nova em vez de virar a resposta; pesquisa e opção do menu valem;
 *   - CB-5: remarcar o mesmo horário depois de cancelar marca de novo;
 *   - CB-6: mensagem mandada antes de a pergunta sair não é "não entendi";
 *   - CB-9: opção sem ligação e passo apagado devolvem a mensagem ao caminho da IA.
 *
 * Fora: envio ao WhatsApp (espião que grava a linha, como o handler), plano, janela
 * e Agenda (dublês).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";

const container = process.env.TEST_DB_CONTAINER;
if (!container) {
  throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");
}
const PORT = Number(process.env.TEST_DB_PORT ?? 54329);
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`,
  max: 3,
});

const enviadas: string[] = [];
const chavesDaAgenda: string[] = [];
const HORARIO = "2027-01-05T13:00:00.000Z";

vi.mock("@/app/api/v1/messages/_handler", () => ({
  sendMessageHandler: vi.fn(
    async (_admin: unknown, ctx: { organization_id: string }, input: { conversation_id: string; body?: string }) => {
      enviadas.push(input.body ?? "");
      const { rows } = await pool.query<{ created_at: string }>(
        `insert into messages (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body, sent_via, sent_at, created_at)
         select organization_id, id, channel_session_id, contact_id, 'text', 'outbound', 'sent', $3, 'automation', clock_timestamp(), clock_timestamp()
           from conversations where organization_id = $1 and id = $2
         returning created_at::text as created_at`,
        [ctx.organization_id, input.conversation_id, input.body ?? ""],
      );
      return { status: "sent", created_at: rows[0]!.created_at };
    },
  ),
}));
vi.mock("@/app/api/v1/agenda/agendamentos/_handler", () => ({
  marcarAgendamentoHandler: vi.fn(async (_a: unknown, ctx: { idempotencyKey: string }) => {
    chavesDaAgenda.push(ctx.idempotencyKey);
    return { status: "confirmed" };
  }),
  alterarAgendamentoHandler: vi.fn(),
  cancelarAgendamentoHandler: vi.fn(),
}));
vi.mock("@/lib/agenda/consulta", () => ({
  horariosLivresDaOrg: vi.fn(async () => ({
    ok: true,
    fusoDaRegra: "America/Sao_Paulo",
    slots: [{ inicio: new Date(HORARIO), fim: new Date("2027-01-05T14:00:00.000Z") }],
  })),
}));
vi.mock("@/lib/billing", () => ({
  getOrganizationBilling: vi.fn(async () => ({ ok: true, billing: null })),
}));
vi.mock("@/lib/automation/janela-do-canal", () => ({ adiarAteAJanelaAbrir: vi.fn(async () => null) }));
vi.mock("@/lib/automation/throttle", () => ({ espacarEnvio: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));

import {
  atenderPeloChatbot,
  retomarChatbotPeloRelogio,
  type PedidoDeRetomada,
} from "@/lib/chatbot/executar";

const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
const admin = { rpc: async () => ({ error: null }) } as never;
const ORG = "f5f5f5f5-0000-4000-8000-000000000001";
const NUMERO = "f5f5f5f5-0000-4000-8000-000000000002";
const FLUXO = "f5f5f5f5-0000-4000-8000-000000000003";
let seq = 0;
const id = (p: string) => `f5f5f5f5-${p}-4000-8000-${String(++seq).padStart(12, "0")}`;
type Conversa = { contato: string; conversa: string };

const no = (nid: string, type: string, data: Record<string, unknown> = {}) => ({ id: nid, type, position: { x: 0, y: 0 }, data });
const liga = (s: string, t: string, h = "proximo") => ({ id: `${s}-${h}-${t}`, source: s, target: t, sourceHandle: h });

async function desenho(nodes: unknown[], edges: unknown[]) {
  await pool.query(
    `insert into chatbot_flows (id, organization_id, name, status, is_active, grafo)
     values ($1, $2, 'Espera', 'active', true, $3::jsonb)
     on conflict (id) do update set grafo = excluded.grafo, is_active = true`,
    [FLUXO, ORG, JSON.stringify({ nodes, edges })],
  );
}
async function conversaNova(): Promise<Conversa> {
  const contato = id("2222");
  const conversa = id("3333");
  await pool.query(`insert into contacts (id, organization_id, name, phone_number) values ($1, $2, 'Cliente', $3)`, [contato, ORG, `+55319${String(seq).padStart(8, "0")}`]);
  await pool.query(
    `insert into conversations (id, organization_id, contact_id, channel_session_id, status, is_group) values ($1, $2, $3, $4, 'open', false)`,
    [conversa, ORG, contato, NUMERO],
  );
  return { contato, conversa };
}
/** A mensagem do contato entra na conversa (sem ser atendida ainda). */
async function escreve(c: Conversa, body: string): Promise<string> {
  const mid = id("4444");
  await pool.query(
    `insert into messages (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body, sent_via, sent_at, created_at)
     values ($1, $2, $3, $4, $5, 'text', 'inbound', 'delivered', $6, 'external_device', clock_timestamp(), clock_timestamp())`,
    [mid, ORG, c.conversa, NUMERO, c.contato, body],
  );
  return mid;
}
async function atende(c: Conversa, mid: string) {
  enviadas.length = 0;
  const r = await atenderPeloChatbot(
    pool,
    admin,
    { organizationId: ORG, conversationId: c.conversa, contactId: c.contato, channelSessionId: NUMERO, inboundMessageId: mid },
    log,
  );
  return { r, enviadas: [...enviadas] };
}
const chega = async (c: Conversa, body: string) => atende(c, await escreve(c, body));
/** Alguém da equipe escreve: pela tela (`user`) ou pelo celular (`external_device`). */
const pessoaEscreve = (c: Conversa, via: string, body = "Oi, aqui é o João", haMinutos = 0) =>
  pool.query(
    `insert into messages (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body, sent_via, sent_at, created_at)
     values ($1, $2, $3, $4, 'text', 'outbound', 'sent', $5, $6, now(), clock_timestamp() - make_interval(mins => $7))`,
    [ORG, c.conversa, NUMERO, c.contato, body, via, haMinutos],
  );
const sessao = async (c: Conversa) =>
  (
    await pool.query<{ id: string; status: string; no_atual: string | null }>(
      `select id, status, no_atual from chatbot_sessions where organization_id = $1 and conversation_id = $2`,
      [ORG, c.conversa],
    )
  ).rows[0]!;
const envelhece = (c: Conversa, horas: number) =>
  pool.query(
    `update chatbot_sessions set started_at = started_at - make_interval(hours => $2), updated_at = updated_at - make_interval(hours => $2) where conversation_id = $1`,
    [c.conversa, horas],
  );
async function relogio(c: Conversa) {
  const { rows } = await pool.query<{ payload: PedidoDeRetomada }>(
    `select payload from event_log where event_type = 'chatbot.retomada_requested' and payload->>'conversation_id' = $1 order by created_at desc limit 1`,
    [c.conversa],
  );
  await pool.query(`update chatbot_sessions set retomar_em = now() - interval '1 minute' where conversation_id = $1`, [c.conversa]);
  enviadas.length = 0;
  return { r: await retomarChatbotPeloRelogio(pool, admin, rows[0]!.payload, ORG, log), enviadas: [...enviadas] };
}
const fecha = (c: Conversa) => pool.query(`select fn_service_status($1, $2, 'closed')`, [ORG, c.conversa]);

const MENU = [
  no("i", "inicio_canal"),
  no("oi", "enviar_mensagem", { texto: "Bem-vindo!" }),
  no("m", "pedir_escolher", { pergunta: "Qual?", opcoes: ["Corte", "Barba"], prazo_minutos: 5 }),
  no("q", "pedir_digitar", { pergunta: "Qual dia?", variavel: "dia" }),
  no("t", "transferir_equipe", { mensagem: "Anotado: {{dia}}" }),
  no("l", "enviar_mensagem", { texto: "Ainda está aí?" }),
];
const LIGACOES = [
  liga("i", "oi"), liga("oi", "m"), liga("m", "q", "opcao-0"), liga("m", "q", "opcao-1"),
  liga("m", "t", "invalida"), liga("m", "l", "sem_resposta"), liga("l", "m"), liga("q", "t"),
];

beforeAll(async () => {
  await pool.query(
    `insert into organizations (id, slug, legal_name, display_name, timezone) values ($1, 'chatbot-espera', 'e', 'e', 'America/Sao_Paulo') on conflict (id) do nothing`,
    [ORG],
  );
  await pool.query(
    `insert into channel_sessions (id, organization_id, waha_session_name, status, webhook_secret_encrypted)
     values ($1, $2, 'espera-numero', 'WORKING', '\\x00'::bytea) on conflict (id) do nothing`,
    [NUMERO, ORG],
  );
});
beforeEach(async () => {
  enviadas.length = 0;
  chavesDaAgenda.length = 0;
  await desenho(MENU, LIGACOES);
});
afterAll(async () => {
  await pool.end();
});

describe("CB-1 — uma pessoa da equipe entrou na conversa", () => {
  it.each(["external_device", "user"])("resposta de pessoa (%s): o chatbot sai e não diz 'não entendi'", async (via) => {
    const c = await conversaNova();
    await chega(c, "oi");
    await pessoaEscreve(c, via);
    expect(await chega(c, "pode ser às 15h então?")).toEqual({ r: "nao_atende", enviadas: [] });
    expect((await sessao(c)).status).toBe("completed");
  });

  it("o prazo da pergunta também não escreve por cima", async () => {
    const c = await conversaNova();
    await chega(c, "oi");
    await pessoaEscreve(c, "external_device");
    expect(await relogio(c)).toEqual({ r: "descartado", enviadas: [] });
  });

  it("o eco do próprio chatbot não conta como pessoa", async () => {
    const c = await conversaNova();
    await chega(c, "oi");
    await pessoaEscreve(c, "external_device", "Bem-vindo!");
    expect((await chega(c, "1")).enviadas).toEqual(["Qual dia?"]);
  });

  it("'Aguardar' espera a vez enquanto a pessoa conversa e depois segue", async () => {
    await desenho(
      [no("i", "inicio_canal"), no("a", "aguardar_intervalo", { quantidade: 1, unidade: "dias" }), no("f", "enviar_mensagem", { texto: "Como foi?" })],
      [liga("i", "a"), liga("a", "f")],
    );
    const c = await conversaNova();
    await chega(c, "oi");
    await envelhece(c, 3);
    await pessoaEscreve(c, "external_device", "Já te respondo", 10);
    expect(await chega(c, "obrigado")).toEqual({ r: "nao_atende", enviadas: [] });
    expect((await sessao(c)).status).toBe("waiting_timer");
    const espera = await relogio(c);
    expect(espera.enviadas).toEqual([]);
    expect(espera.r).toHaveProperty("adiarAte");
    await pool.query(`update messages set created_at = created_at - interval '2 hours' where conversation_id = $1 and sent_via = 'external_device' and direction = 'outbound'`, [c.conversa]);
    expect(await relogio(c)).toEqual({ r: "retomou", enviadas: ["Como foi?"] });
  });
});

describe("CB-2 — a pergunta tem validade", () => {
  it("conversa encerrada: 'Oi, bom dia!' abre conversa nova, não vira o dia marcado", async () => {
    const c = await conversaNova();
    await chega(c, "oi");
    await chega(c, "1");
    await fecha(c);
    expect((await chega(c, "Oi, bom dia!")).enviadas).toEqual(["Bem-vindo!", "Qual?\n\n1. Corte\n2. Barba"]);
  });

  it("um dia sem responder, na mesma conversa: também recomeça", async () => {
    const c = await conversaNova();
    await chega(c, "oi");
    await chega(c, "1");
    await pool.query(`update conversations set service_started_at = now() - interval '40 hours' where id = $1`, [c.conversa]);
    await envelhece(c, 23);
    expect((await sessao(c)).status).toBe("waiting_input");
    await envelhece(c, 2);
    expect((await chega(c, "Oi, bom dia!")).enviadas[0]).toBe("Bem-vindo!");
  });

  it("a opção do menu vale mesmo com a conversa encerrada no meio", async () => {
    const c = await conversaNova();
    await chega(c, "oi");
    await fecha(c);
    expect((await chega(c, "Barba")).enviadas).toEqual(["Qual dia?"]);
  });

  it("pesquisa de satisfação: a nota dada dias depois, com a conversa fechada, ainda é registrada", async () => {
    await desenho(
      [no("i", "inicio_canal"), no("n", "pedir_avaliacao", { pergunta: "Nota?" }), no("f", "enviar_mensagem", { texto: "Obrigado!" })],
      [liga("i", "n"), liga("n", "f")],
    );
    const c = await conversaNova();
    await chega(c, "oi");
    await envelhece(c, 72);
    await fecha(c);
    expect((await chega(c, "5")).enviadas).toEqual(["Obrigado!"]);
    const { rows } = await pool.query(`select nota from chatbot_avaliacoes where conversation_id = $1`, [c.conversa]);
    expect(rows).toEqual([{ nota: 5 }]);
  });
});

describe("CB-6 — várias mensagens seguidas", () => {
  it("as que chegaram antes do menu não contam como resposta errada; a escolha de verdade vale", async () => {
    const c = await conversaNova();
    const juntas = [await escreve(c, "oi"), await escreve(c, "tudo bem?"), await escreve(c, "queria marcar um horário")];
    expect((await atende(c, juntas[0]!)).enviadas).toHaveLength(2);
    for (const mid of juntas.slice(1)) expect(await atende(c, mid)).toEqual({ r: "atendeu", enviadas: [] });
    expect((await chega(c, "1")).enviadas).toEqual(["Qual dia?"]);
    // E a resposta errada de verdade, depois do menu, continua recebendo o aviso.
    const d = await conversaNova();
    await chega(d, "oi");
    expect((await chega(d, "hein?")).enviadas[0]).toContain("Não entendi");
  });
});

describe("CB-5 — remarcar o mesmo horário", () => {
  it("cada escolha tem a própria chave: a segunda marca de novo; o replay da mesma mensagem não", async () => {
    await desenho(
      [no("i", "inicio_canal", { gatilho: "palavra_chave", palavras: ["marcar"] }), no("ag", "agendar_horario", { event_type_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7" })],
      [liga("i", "ag")],
    );
    const c = await conversaNova();
    for (let rodada = 0; rodada < 2; rodada++) {
      await chega(c, "quero marcar");
      const escolha = await escreve(c, "1");
      await atende(c, escolha);
      expect(chavesDaAgenda[rodada]).toContain(escolha);
      expect(chavesDaAgenda[rodada]).toContain(HORARIO);
    }
    expect(new Set(chavesDaAgenda).size).toBe(2);
  });
});

describe("CB-9 — ninguém fica falando sozinho", () => {
  it("opção sem ligação e passo apagado devolvem a mensagem ao caminho da IA", async () => {
    await desenho(MENU, LIGACOES.filter((l) => l.sourceHandle !== "opcao-1"));
    const c = await conversaNova();
    await chega(c, "oi");
    expect(await chega(c, "2")).toEqual({ r: "nao_atende", enviadas: [] });

    await desenho(MENU, LIGACOES);
    const d = await conversaNova();
    await chega(d, "oi");
    await desenho(MENU.filter((n) => n.id !== "m"), [liga("i", "oi")]);
    expect(await chega(d, "1")).toEqual({ r: "nao_atende", enviadas: [] });
    expect((await sessao(d)).status).toBe("completed");
  });
});
