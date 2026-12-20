/**
 * O AGENTE ABRE O MENU DO CHATBOT NO MEIO DA CONVERSA — a cadeia inteira contra
 * o Postgres real (decisão do dono em 20/12/2026).
 *
 *   ferramenta do agente (`abrirMenuPeloAgente`, emit_event de verdade)
 *     → drain do worker (`drenarComandosDoChatbot`, código real)
 *       → o fluxo começa pelo "Iniciar pelo agente de IA" e manda o menu
 *         (com a marca de enquete) → o cliente toca "Pedro" → o chatbot segue
 *         pelo caminho do Pedro, e a IA nem é acordada ("atendeu").
 *
 * E o que não pode abrir: fluxo desligado e conversa com atendente.
 *
 * Fora: envio ao WhatsApp (espião que guarda o corpo e o metadata), plano,
 * janela e auditoria — têm teste próprio.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";

const enviadas: Array<{ body: string; metadata?: Record<string, unknown> }> = [];
vi.mock("@/app/api/v1/messages/_handler", () => ({
  sendMessageHandler: vi.fn(
    async (_admin: unknown, _ctx: unknown, input: { body?: string; metadata?: Record<string, unknown> }) => {
      enviadas.push({ body: input.body ?? "", ...(input.metadata ? { metadata: input.metadata } : {}) });
      return { status: "sent" };
    },
  ),
}));
vi.mock("@/lib/billing", () => ({
  getOrganizationBilling: vi.fn(async () => ({ ok: true, billing: null })),
}));
vi.mock("@/lib/automation/janela-do-canal", () => ({
  adiarAteAJanelaAbrir: vi.fn(async () => null),
}));
vi.mock("@/lib/automation/throttle", () => ({ espacarEnvio: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({ rpc: async () => ({ error: null }) })) }));

import { atenderPeloChatbot } from "@/lib/chatbot/executar";
import { drenarComandosDoChatbot } from "@/lib/agent-engine/edge/crm/drain";
import { abrirMenuPeloAgente, menusQueOAgentePodeAbrir } from "@/lib/chatbot/aberto-pelo-agente";

const PORT = Number(process.env.TEST_DB_PORT ?? 54329);
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`,
  max: 3,
});
const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
const admin = { rpc: async () => ({ error: null }) } as never;

const ORG = "abababab-0000-4000-8000-000000000001";
const SESSION = "abababab-0000-4000-8000-000000000003";
const FLUXO = "abababab-0000-4000-8000-0000000000f1";
const DESLIGADO = "abababab-0000-4000-8000-0000000000f2";
const ATENDENTE = "abababab-0000-4000-8000-000000000005";
let seq = 0;
const id = (p: string) => `abababab-${p}-4000-8000-${String(++seq).padStart(12, "0")}`;

const no = (nid: string, type: string, data: Record<string, unknown> = {}) => ({
  id: nid,
  type,
  position: { x: 0, y: 0 },
  data,
});
const liga = (source: string, target: string, sourceHandle = "proximo") => ({
  id: `${source}-${sourceHandle}-${target}`,
  source,
  target,
  sourceHandle,
});

const desenho = {
  nodes: [
    no("ini", "inicio_agente", { quando_usar: "quando o cliente quiser marcar um horário" }),
    no("quem", "pedir_escolher", { pergunta: "Com quem você quer cortar?", opcoes: ["Vinícius", "Pedro"], enquete: true }),
    no("vini", "enviar_mensagem", { texto: "Ótimo, com o Vinícius!" }),
    no("pedro", "enviar_mensagem", { texto: "Ótimo, com o Pedro!" }),
  ],
  edges: [liga("ini", "quem"), liga("quem", "vini", "opcao-0"), liga("quem", "pedro", "opcao-1")],
};

async function conversaNova(opcoes: { atendente?: string } = {}) {
  const contato = id("1111");
  const conversa = id("2222");
  await pool.query(`insert into contacts (id, organization_id, name, phone_number) values ($1, $2, 'Cliente', $3)`, [
    contato,
    ORG,
    `+55119${String(seq).padStart(8, "0")}`,
  ]);
  await pool.query(
    `insert into conversations (id, organization_id, contact_id, channel_session_id, status, is_group,
                                assigned_to_user_id, assignee_kind)
     values ($1, $2, $3, $4, 'open', false, $5, $6)`,
    [conversa, ORG, contato, SESSION, opcoes.atendente ?? null, opcoes.atendente ? "user" : null],
  );
  const fronteira = {
    organization_id: ORG,
    contact_id: contato,
    conversation_id: conversa,
    service_revision: 1,
    demanda_id: null,
    demanda_revision: null,
  };
  return { contato, conversa, fronteira };
}

async function chega(c: { contato: string; conversa: string }, body: string) {
  const mid = id("3333");
  await pool.query(
    `insert into messages (id, organization_id, conversation_id, channel_session_id, contact_id,
                           type, direction, status, body, sent_via, sent_at)
     values ($1, $2, $3, $4, $5, 'text', 'inbound', 'delivered', $6, 'external_device', now())`,
    [mid, ORG, c.conversa, SESSION, c.contato, body],
  );
  return atenderPeloChatbot(
    pool,
    admin,
    { organizationId: ORG, conversationId: c.conversa, contactId: c.contato, channelSessionId: SESSION, inboundMessageId: mid },
    log,
  );
}

beforeAll(async () => {
  await pool.query(
    `insert into organizations (id, slug, legal_name, display_name, timezone)
     values ($1, 'menu-pelo-agente', 'menu-pelo-agente', 'menu-pelo-agente', 'America/Sao_Paulo') on conflict (id) do nothing`,
    [ORG],
  );
  await pool.query(
    `insert into channel_sessions (id, organization_id, waha_session_name, status, webhook_secret_encrypted)
     values ($1, $2, 'menu-pelo-agente', 'WORKING', '\\x00'::bytea) on conflict (id) do nothing`,
    [SESSION, ORG],
  );
  await pool.query(
    `insert into auth.users (id, email) values ($1, 'atendente-menu@exemplo.com') on conflict (id) do nothing`,
    [ATENDENTE],
  );
  for (const [fid, ligado] of [
    [FLUXO, true],
    [DESLIGADO, false],
  ] as const) {
    await pool.query(
      `insert into chatbot_flows (id, organization_id, name, status, is_active, grafo)
       values ($1, $2, $3, 'active', $4, $5::jsonb)
       on conflict (id) do update set grafo = excluded.grafo, is_active = excluded.is_active`,
      [fid, ORG, ligado ? "Agendar corte" : "Desligado", ligado, JSON.stringify(desenho)],
    );
  }
});
beforeEach(() => {
  enviadas.length = 0;
});
afterAll(() => pool.end());

describe("o agente abre o menu do chatbot", () => {
  it("o agente só enxerga o fluxo ligado, com o 'quando abrir' do dono", async () => {
    expect(await menusQueOAgentePodeAbrir(pool, ORG)).toEqual([
      { id: FLUXO, nome: "Agendar corte", quandoUsar: "quando o cliente quiser marcar um horário" },
    ]);
  });

  it("cadeia inteira: abrir → drain → menu como enquete → toque em 'Pedro' → caminho do Pedro", async () => {
    const c = await conversaNova();
    const menus = await menusQueOAgentePodeAbrir(pool, ORG);
    const r = await abrirMenuPeloAgente(pool, {
      organizationId: ORG,
      conversationId: c.conversa,
      agentId: null,
      menuId: FLUXO,
      boundary: c.fronteira,
      menusDoTurno: menus,
    });
    expect(r).toEqual({ ok: true });

    expect(await drenarComandosDoChatbot(pool, log as never)).toBeGreaterThanOrEqual(1);
    expect(enviadas).toEqual([
      {
        body: "Com quem você quer cortar?\n\n1. Vinícius\n2. Pedro",
        metadata: {
          escolhas: { pergunta: "Com quem você quer cortar?", opcoes: ["Vinícius", "Pedro"], enquete: true },
        },
      },
    ]);
    const { rows: evento } = await pool.query<{ status: string; metadata: { source?: string } }>(
      `select status, metadata from event_log where organization_id = $1 and event_type = 'chatbot.inicio_requested'
        and entity_id = $2`,
      [ORG, c.contato],
    );
    expect(evento.map((e) => [e.status, e.metadata.source])).toEqual([["done", "agent"]]);

    // O voto da enquete chega como o texto da opção: o chatbot responde, a IA não.
    expect(await chega(c, "Pedro")).toBe("atendeu");
    expect(enviadas.at(-1)?.body).toBe("Ótimo, com o Pedro!");
  });

  it("fluxo desligado não abre, mesmo que o id venha forjado na lista", async () => {
    const c = await conversaNova();
    const r = await abrirMenuPeloAgente(pool, {
      organizationId: ORG,
      conversationId: c.conversa,
      agentId: null,
      menuId: DESLIGADO,
      boundary: c.fronteira,
      menusDoTurno: [{ id: DESLIGADO, nome: "x", quandoUsar: "y" }],
    });
    expect(r).toEqual({ ok: false, codigo: "menu_desconhecido" });
  });

  it("conversa com atendente: não abre", async () => {
    const c = await conversaNova({ atendente: ATENDENTE });
    const r = await abrirMenuPeloAgente(pool, {
      organizationId: ORG,
      conversationId: c.conversa,
      agentId: null,
      menuId: FLUXO,
      boundary: c.fronteira,
      menusDoTurno: await menusQueOAgentePodeAbrir(pool, ORG),
    });
    expect(r).toEqual({ ok: false, codigo: "conversa_com_atendente" });
  });

  it("outra organização não enxerga o menu", async () => {
    expect(await menusQueOAgentePodeAbrir(pool, "abababab-0000-4000-8000-0000000000ee")).toEqual([]);
  });
});
