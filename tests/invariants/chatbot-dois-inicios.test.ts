/**
 * UM CHATBOT SÓ COM OS DOIS INÍCIOS — contra o Postgres real (teste de 21/12/2026).
 *
 * O dono quer que o MESMO desenho sirva a quem chega e ao agente que abre o menu
 * no meio da conversa, para que o plano com 1 chatbot ativo (Essencial) não
 * precise de dois:
 *
 *   "Iniciar por um canal"  → boas-vindas → menu (enquete)
 *   "Iniciar pelo agente"   →               menu (enquete)   ← sem repetir a boas-vindas
 *
 * O que se prova aqui, com o código de verdade (`atenderPeloChatbot`,
 * `abrirMenuPeloAgente`, drain do worker):
 *   1. é UM fluxo ativo e o agente o enxerga como menu que pode abrir;
 *   2. cliente que chega: boas-vindas + menu, e o toque fecha o caminho;
 *   3. agente que abre: só o menu, e o toque fecha o caminho — a mensagem do
 *      voto NÃO reinicia o fluxo pelo início de canal (cairia na boas-vindas);
 *   4. outra organização não enxerga o menu.
 *
 * Fora: envio ao WhatsApp (espião), plano, janela e auditoria — têm teste próprio.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";

const enviadas: Array<{ body: string; metadata?: Record<string, unknown> }> = [];
vi.mock("@/app/api/v1/messages/_handler", () => ({
  sendMessageHandler: vi.fn(
    async (
      _admin: unknown,
      _ctx: unknown,
      input: { body?: string; metadata?: Record<string, unknown> },
    ) => {
      enviadas.push({
        body: input.body ?? "",
        ...(input.metadata ? { metadata: input.metadata } : {}),
      });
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
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({ rpc: async () => ({ error: null }) })),
}));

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

const ORG = "acacacac-0000-4000-8000-000000000001";
const SESSION = "acacacac-0000-4000-8000-000000000003";
const FLUXO = "acacacac-0000-4000-8000-0000000000f1";
let seq = 0;
const id = (p: string) => `acacacac-${p}-4000-8000-${String(++seq).padStart(12, "0")}`;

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

const MENU = "Com quem você quer cortar?\n\n1. Vinícius\n2. Pedro";
const BOAS_VINDAS = "Oi! Bem-vindo à barbearia.";

const desenho = {
  nodes: [
    no("canal", "inicio_canal", {}),
    no("agente", "inicio_agente", { quando_usar: "quando o cliente quiser marcar um horário" }),
    no("oi", "enviar_mensagem", { texto: BOAS_VINDAS }),
    no("quem", "pedir_escolher", {
      pergunta: "Com quem você quer cortar?",
      opcoes: ["Vinícius", "Pedro"],
      enquete: true,
    }),
    no("vini", "enviar_mensagem", { texto: "Ótimo, com o Vinícius!" }),
    no("pedro", "enviar_mensagem", { texto: "Ótimo, com o Pedro!" }),
  ],
  edges: [
    liga("canal", "oi"),
    liga("oi", "quem"),
    liga("agente", "quem"),
    liga("quem", "vini", "opcao-0"),
    liga("quem", "pedro", "opcao-1"),
  ],
};

async function conversaNova() {
  const contato = id("1111");
  const conversa = id("2222");
  await pool.query(
    `insert into contacts (id, organization_id, name, phone_number) values ($1, $2, 'Cliente', $3)`,
    [contato, ORG, `+55119${String(seq).padStart(8, "0")}`],
  );
  await pool.query(
    `insert into conversations (id, organization_id, contact_id, channel_session_id, status, is_group)
     values ($1, $2, $3, $4, 'open', false)`,
    [conversa, ORG, contato, SESSION],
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
    {
      organizationId: ORG,
      conversationId: c.conversa,
      contactId: c.contato,
      channelSessionId: SESSION,
      inboundMessageId: mid,
    },
    log,
  );
}

const corpos = () => enviadas.map((e) => e.body);

beforeAll(async () => {
  await pool.query(
    `insert into organizations (id, slug, legal_name, display_name, timezone)
     values ($1, 'menu-dois-inicios', 'menu-dois-inicios', 'menu-dois-inicios', 'America/Sao_Paulo') on conflict (id) do nothing`,
    [ORG],
  );
  await pool.query(
    `insert into channel_sessions (id, organization_id, waha_session_name, status, webhook_secret_encrypted)
     values ($1, $2, 'menu-dois-inicios', 'WORKING', '\\x00'::bytea) on conflict (id) do nothing`,
    [SESSION, ORG],
  );
  await pool.query(
    `insert into chatbot_flows (id, organization_id, name, status, is_active, grafo)
     values ($1, $2, 'Barbearia', 'active', true, $3::jsonb)
     on conflict (id) do update set grafo = excluded.grafo, is_active = excluded.is_active`,
    [FLUXO, ORG, JSON.stringify(desenho)],
  );
});
beforeEach(() => {
  enviadas.length = 0;
});
afterAll(() => pool.end());

describe("um chatbot só com 'Iniciar por um canal' e 'Iniciar pelo agente de IA'", () => {
  it("é UM fluxo ativo, e o agente o enxerga como um menu que pode abrir", async () => {
    const { rows } = await pool.query(
      `select count(*)::int as n from chatbot_flows where organization_id = $1 and is_active`,
      [ORG],
    );
    expect(rows[0].n).toBe(1);
    expect(await menusQueOAgentePodeAbrir(pool, ORG)).toEqual([
      { id: FLUXO, nome: "Barbearia", quandoUsar: "quando o cliente quiser marcar um horário" },
    ]);
  });

  it("cliente que chega: boas-vindas e menu (enquete); o toque em 'Vinícius' fecha o caminho", async () => {
    const c = await conversaNova();
    expect(await chega(c, "oi")).toBe("atendeu");
    expect(corpos()).toEqual([BOAS_VINDAS, MENU]);
    expect(enviadas[1]?.metadata).toEqual({
      escolhas: {
        pergunta: "Com quem você quer cortar?",
        opcoes: ["Vinícius", "Pedro"],
        enquete: true,
      },
    });

    expect(await chega(c, "Vinícius")).toBe("atendeu");
    expect(corpos().slice(2)).toEqual(["Ótimo, com o Vinícius!"]);
  });

  it("agente que abre: só o menu, sem repetir a boas-vindas; o toque em 'Pedro' fecha o caminho", async () => {
    const c = await conversaNova();
    const r = await abrirMenuPeloAgente(pool, {
      organizationId: ORG,
      conversationId: c.conversa,
      agentId: null,
      menuId: FLUXO,
      boundary: c.fronteira,
      menusDoTurno: await menusQueOAgentePodeAbrir(pool, ORG),
    });
    expect(r).toEqual({ ok: true });
    expect(await drenarComandosDoChatbot(pool, log as never)).toBeGreaterThanOrEqual(1);
    expect(corpos()).toEqual([MENU]);

    expect(await chega(c, "Pedro")).toBe("atendeu");
    expect(corpos().slice(1)).toEqual(["Ótimo, com o Pedro!"]);
  });

  it("o voto depois do menu aberto pelo agente NÃO reinicia pelo início de canal (nada de boas-vindas no meio)", async () => {
    const c = await conversaNova();
    await abrirMenuPeloAgente(pool, {
      organizationId: ORG,
      conversationId: c.conversa,
      agentId: null,
      menuId: FLUXO,
      boundary: c.fronteira,
      menusDoTurno: await menusQueOAgentePodeAbrir(pool, ORG),
    });
    await drenarComandosDoChatbot(pool, log as never);
    await chega(c, "Vinícius");
    expect(corpos().filter((b) => b === BOAS_VINDAS)).toEqual([]);
  });

  it("outra organização não enxerga o menu", async () => {
    expect(await menusQueOAgentePodeAbrir(pool, "acacacac-0000-4000-8000-0000000000ee")).toEqual(
      [],
    );
  });
});
