import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AG-1 (auditoria run-11): conversando com um cliente, o agente só lê e só mexe no que é
 * DELE. Aqui as ferramentas são as de verdade, montadas pela ponte de verdade
 * (`pickToolsFromMcp`), sobre um banco em memória com dois clientes da mesma empresa.
 */
vi.mock("@/lib/mcp/audit", () => ({ auditMcpToolCall: vi.fn(async () => {}) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));
vi.mock("@/lib/ai/runtime/mcp_token", () => ({
  mintEphemeralToken: async () => ({ id: "t" }),
  revokeEphemeralToken: async () => {},
}));
vi.mock("@/lib/billing/ferramentas-do-plano", () => ({
  ferramentasDoPlano: async (_org: string, toolIds: string[]) => ({ toolIds, retiradas: [] }),
}));
vi.mock("@/lib/instalacao/modulos", () => ({ modulosLigados: async () => [] }));
vi.mock("@/lib/organizacao/capacidades", () => ({ capacidadesDaOrganizacao: async () => [] }));

import { pickToolsFromMcp } from "@/lib/ai/runtime/tools";
import { buildMcpTurnTools } from "@/lib/agent-engine/edge/crm/mcp-tools";
import { createLogger } from "@/lib/agent-engine/obs/logger";
import { allTools } from "@/lib/mcp/tools";
import { existeNoTurnoComCliente, REGRA_DO_TURNO_COM_CLIENTE } from "@/lib/mcp/turno-com-cliente";

const uuid = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const ORG = uuid(1);
const ANA = uuid(2);
const MARIA = uuid(3);
const CONVERSA_DA_ANA = uuid(4);
const CONVERSA_DA_MARIA = uuid(5);
const NEGOCIO_DA_ANA = uuid(6);
const NEGOCIO_DA_MARIA = uuid(7);
const FUNIL = uuid(8);
const AGORA = "2026-12-30T12:00:00.000Z";

type Linha = Record<string, unknown>;
let banco: Record<string, Linha[]>;
let quebrado = false;

beforeEach(() => {
  quebrado = false;
  const negocio = (id: string, contact_id: string) => ({
    id, organization_id: ORG, contact_id, pipeline_id: FUNIL, stage_id: null, status: "open",
    title: "Curso", value_cents: 50_000, owner_user_id: null, tags: [], custom_fields: {},
    created_at: AGORA, updated_at: AGORA, last_activity_at: AGORA,
  });
  const contato = (id: string, name: string, phone_number: string) => ({
    id, organization_id: ORG, kind: "person", is_merged_into: null, name, phone_number, tags: [], created_at: AGORA,
  });
  const conversa = (id: string, contact_id: string, previa: string) => ({
    id, organization_id: ORG, contact_id, status: "ai_handling", tags: [], last_message_preview: previa, last_message_at: AGORA,
  });
  banco = {
    contacts: [contato(ANA, "Ana", "+5512911110000"), contato(MARIA, "Maria Souza", "+5512999990000")],
    conversations: [conversa(CONVERSA_DA_ANA, ANA, "oi"), conversa(CONVERSA_DA_MARIA, MARIA, "meu exame deu positivo")],
    messages: [
      { id: "m1", organization_id: ORG, conversation_id: CONVERSA_DA_ANA, direction: "inbound", type: "text", body: "oi", sent_at: AGORA, created_at: AGORA },
      { id: "m2", organization_id: ORG, conversation_id: CONVERSA_DA_MARIA, direction: "inbound", type: "text", body: "meu exame deu positivo", sent_at: AGORA, created_at: AGORA },
    ],
    crm_leads: [negocio(NEGOCIO_DA_ANA, ANA), negocio(NEGOCIO_DA_MARIA, MARIA)],
    orders: [
      { id: "p1", organization_id: ORG, contact_id: ANA, total_cents: 1000 },
      { id: "p2", organization_id: ORG, contact_id: MARIA, total_cents: 9000 },
    ],
  };
});

/** Banco em memória: `eq` filtra de verdade, `update` grava de verdade. */
const supabase = {
  from(tabela: string) {
    let linhas = [...(banco[tabela] ?? [])];
    let mudanca: Linha | null = null;
    const fecha = (dado: unknown) => {
      if (mudanca) for (const l of linhas) Object.assign(l, mudanca);
      return quebrado ? { data: null, error: { message: "fora do ar" } } : { data: dado, error: null };
    };
    const q: Linha = new Proxy({}, {
      get(_alvo, metodo: string) {
        if (metodo === "then") return (ok: (r: unknown) => unknown) => ok(fecha(linhas));
        if (metodo === "maybeSingle" || metodo === "single") return async () => fecha(linhas[0] ?? null);
        if (metodo === "eq")
          return (coluna: string, valor: unknown) => {
            linhas = linhas.filter((l) => !(coluna in l) || l[coluna] === valor);
            return q;
          };
        if (metodo === "update") return (v: Linha) => { mudanca = v; return q; };
        return () => q;
      },
    });
    return q;
  },
  rpc: async () => ({ data: null, error: null }),
  auth: { admin: { getUserById: async () => ({ data: null }) } },
};

function montar(opts: { cliente?: string | null; interno?: boolean } = {}) {
  const ator = { type: "ai_agent", id: "ag", agent_id: "ag", role: "ai_operator" };
  return pickToolsFromMcp({
    supabase,
    ctx: { organizationId: ORG, role: "ai_operator", actor: ator, apiTokenId: "t", requestId: "r", supabase, turnContactId: ANA },
    auth: { organizationId: ORG, role: "ai_operator", actor: ator, apiTokenId: "t", scopes: ["mcp:read", "mcp:write"] },
    toolIds: allTools.map((t) => t.name),
    pipelineIds: [FUNIL],
    handoffToolEnabled: false,
    handoffSignal: { triggered: false },
    contatoDoTurno: ANA,
    ...(opts.interno ? {} : { turnoComCliente: { contactId: opts.cliente === undefined ? ANA : opts.cliente } }),
  } as never);
}

async function chamar(nome: string, args: Linha, opts?: Parameters<typeof montar>[0]) {
  const ferramenta = montar(opts)[nome];
  if (!ferramenta) throw new Error(`${nome} não foi montada`);
  return (await ferramenta.execute!(args as never, { toolCallId: "c", messages: [] } as never)) as Linha;
}

const RECUSADO = { permitido: false, motivo: "outro_cliente" };

describe("o que é de OUTRO cliente não sai nem muda", () => {
  it.each([
    ["crm_get_contact", { contact_id: MARIA }],
    ["crm_get_conversation", { conversation_id: CONVERSA_DA_MARIA }],
    ["crm_get_conversation_history", { conversation_id: CONVERSA_DA_MARIA, limit: 20 }],
    ["crm_get_lead", { lead_id: NEGOCIO_DA_MARIA }],
    ["crm_list_contact_orders", { contact_id: MARIA, limite: 10 }],
    ["crm_list_followups", { lead_id: NEGOCIO_DA_MARIA, limit: 20 }],
    ["crm_update_lead", { lead_id: NEGOCIO_DA_MARIA, title: "Trocado" }],
    ["crm_update_lead", { lead_id: NEGOCIO_DA_ANA, contact_id: MARIA }],
    ["crm_move_lead_stage", { lead_id: NEGOCIO_DA_MARIA, to_stage_id: FUNIL }],
    ["crm_close_demand", { lead_id: NEGOCIO_DA_MARIA, outcome: "lost", reason: "x" }],
    ["crm_book_appointment", { contact_id: MARIA, event_type_slug: "corte", starts_at: AGORA }],
    ["crm_assign_conversation", { conversation_id: CONVERSA_DA_MARIA, to_user_id: null, reason: "release" }],
    ["crm_manage_tags", { target_kind: "contact", target_id: MARIA, add: ["vip"] }],
    ["crm_manage_tags", { target_kind: "conversation", target_id: CONVERSA_DA_MARIA, add: ["vip"] }],
    ["crm_manage_tags", { target_kind: "lead", target_id: NEGOCIO_DA_MARIA, add: ["vip"] }],
  ])("%s é recusada com texto, sem exceção", async (nome, args) => {
    const antes = JSON.stringify(banco);
    const r = await chamar(nome, args);
    expect(r).toMatchObject(RECUSADO);
    expect(String(r.mensagem)).toMatch(/do cliente que está falando com você/);
    expect(JSON.stringify(r)).not.toMatch(/Maria|99999|exame/);
    expect(JSON.stringify(banco)).toBe(antes);
  });

  it("id que não existe recebe a mesma recusa que o de outro cliente", async () => {
    expect(await chamar("crm_get_lead", { lead_id: uuid(9) })).toMatchObject(RECUSADO);
  });

  it("sem conseguir conferir, não age — e diz isso ao modelo", async () => {
    quebrado = true;
    expect(await chamar("crm_get_lead", { lead_id: NEGOCIO_DA_ANA })).toMatchObject({ permitido: false, motivo: "indisponivel" });
  });

  it("busca ampla, listas de outros e pedidos de privacidade nem existem no turno", () => {
    const montadas = montar();
    for (const nome of ["crm_search_contacts", "crm_list_privacy_requests", "crm_list_at_risk_leads", "crm_list_human_cases", "crm_list_webhook_source_events"])
      expect(montadas, nome).not.toHaveProperty(nome);
  });

  it("as listagens que ficam só trazem o que é do cliente", async () => {
    const negocios = (await chamar("crm_list_leads", { limit: 20 })).leads as Linha[];
    expect(negocios.map((l) => l.id)).toEqual([NEGOCIO_DA_ANA]);
    const conversas = (await chamar("crm_list_conversations", { limit: 10 })).conversations as Linha[];
    expect(conversas.map((c) => c.id)).toEqual([CONVERSA_DA_ANA]);
  });

  it("a recusa de contato ensina o id certo e o caminho para marcar por um familiar", async () => {
    const r = await chamar("crm_book_appointment", { contact_id: MARIA, event_type_slug: "corte", starts_at: AGORA });
    expect(String(r.mensagem)).toContain(ANA);
    expect(String(r.mensagem)).toMatch(/nome dela no título/);
  });
});

describe("o que é DELE continua funcionando", () => {
  it("lê os próprios pedidos, o próprio histórico e o próprio negócio", async () => {
    expect(((await chamar("crm_list_contact_orders", { contact_id: ANA, limite: 10 })).pedidos as Linha[]).map((p) => p.id)).toEqual(["p1"]);
    expect(((await chamar("crm_get_conversation_history", { conversation_id: CONVERSA_DA_ANA, limit: 20 })).messages as Linha[])).toHaveLength(1);
    expect(((await chamar("crm_get_lead", { lead_id: NEGOCIO_DA_ANA })).lead as Linha).id).toBe(NEGOCIO_DA_ANA);
  });

  it("sem contact_id, o servidor preenche com o do turno", async () => {
    expect(((await chamar("crm_list_contact_orders", { limite: 10 })).pedidos as Linha[]).map((p) => p.id)).toEqual(["p1"]);
  });

  it("muda o próprio negócio — inclusive pelo id do contato, que o modelo confunde", async () => {
    await chamar("crm_update_lead", { lead_id: ANA, value_cents: 60_000 });
    expect(banco.crm_leads!.find((l) => l.id === NEGOCIO_DA_ANA)!.value_cents).toBe(60_000);
  });

  it("etiqueta o próprio contato", async () => {
    await chamar("crm_manage_tags", { target_kind: "contact", target_id: ANA, add: ["vip"] });
    expect(banco.contacts!.find((c) => c.id === ANA)!.tags).toEqual(["vip"]);
  });
});

describe("quem não conversa com o cliente segue como estava", () => {
  it("o operador interno busca e lê qualquer cliente da empresa", async () => {
    expect(montar({ interno: true })).toHaveProperty("crm_search_contacts");
    expect(((await chamar("crm_get_lead", { lead_id: NEGOCIO_DA_MARIA }, { interno: true })).lead as Linha).id).toBe(NEGOCIO_DA_MARIA);
    expect(((await chamar("crm_list_contact_orders", { contact_id: MARIA, limite: 10 }, { interno: true })).pedidos as Linha[]).map((p) => p.id)).toEqual(["p2"]);
  });

  it("o turno de verdade nasce preso ao cliente; só quem se declara interno sai disso", async () => {
    const agente = { agentId: "ag", toolIds: ["crm_search_contacts", "crm_list_contact_orders"], pipelineIds: [FUNIL], followup: null };
    const turno = async (opcoes?: { interno: boolean }) =>
      (await buildMcpTurnTools({ supabase } as never, { organizationId: ORG, jobId: "j", contactId: ANA }, agente as never, createLogger(), opcoes))!;
    const pedidosDaMaria = async (t: Awaited<ReturnType<typeof turno>>) =>
      (await t.tools.crm_list_contact_orders!.execute!({ contact_id: MARIA, limite: 10 } as never, { toolCallId: "c", messages: [] } as never)) as Linha;

    const atendimento = await turno();
    expect(atendimento.toolIds).toEqual(["crm_list_contact_orders"]);
    expect(await pedidosDaMaria(atendimento)).toMatchObject(RECUSADO);

    const operador = await turno({ interno: true });
    expect(operador.toolIds).toContain("crm_search_contacts");
    expect((await pedidosDaMaria(operador)).pedidos).toHaveLength(1);
  });

  it("só o Operador se declara interno; o turno de resposta é preso por omissão", async () => {
    const { readFileSync } = await import("node:fs");
    const operador = readFileSync("lib/agent-engine/agent/operator-turn.ts", "utf8");
    const conversa = readFileSync("lib/agent-engine/agent/inbound-turn.ts", "utf8");
    const legado = readFileSync("lib/ai/runtime/agent.ts", "utf8");
    expect(operador).toMatch(/interno: true/);
    expect(conversa).not.toMatch(/interno: true/);
    expect(legado).toMatch(/turnoComCliente: \{ contactId/);
  });
});

describe("AG-6: a IA não baixa o valor de um negócio para depois cobrar menos", () => {
  it("menor é recusado e nada muda; igual ou maior passa", async () => {
    const valor = () => banco.crm_leads!.find((l) => l.id === NEGOCIO_DA_ANA)!.value_cents;
    expect(await chamar("crm_update_lead", { lead_id: NEGOCIO_DA_ANA, value_cents: 500 })).toMatchObject({ motivo: "valor_menor_que_o_registrado" });
    expect(valor()).toBe(50_000);
    await chamar("crm_update_lead", { lead_id: NEGOCIO_DA_ANA, value_cents: 70_000 });
    expect(valor()).toBe(70_000);
  });
});

it("toda ferramenta do catálogo está classificada, e a desconhecida nasce de fora", () => {
  const nomes = allTools.map((t) => t.name).sort();
  expect(Object.keys(REGRA_DO_TURNO_COM_CLIENTE).sort()).toEqual(nomes);
  expect(existeNoTurnoComCliente("crm_ferramenta_nova")).toBe(false);
});
