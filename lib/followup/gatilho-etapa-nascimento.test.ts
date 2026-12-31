/**
 * O negócio que NASCE na etapa por aviso de loja arma o fluxo da etapa
 * (auditoria run-11, F1) — e só ele: planilha, equipe e formulário não.
 */
import { describe, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";
import { bancoEmMemoria, type Linha } from "@/tests/helpers/banco-em-memoria";

import { followupGatilhoEtapaHandler } from "./gatilho-etapa.handler";
import { aplicaGatilhoDeEtapa, createSupabaseGatilhoEtapaDb, EVENTO_DE_NASCIMENTO } from "./gatilho-etapa";

vi.mock("@/lib/atendimento/origem", () => ({ serviceForEvent: async () => ({ conversation_id: "conv" }) }));

const ETAPA = "11111111-1111-4111-8111-111111111111";
const ORG = "org-1";

async function nascer(opts: { lead?: Linha; etapa?: Linha; payload?: Linha } = {}) {
  const b = bancoEmMemoria({
    followup_flow_pointers: [
      {
        id: "fluxo",
        organization_id: ORG,
        status: "active",
        active_version_id: "v",
        surface: null,
        trigger_config: { kind: "stage_change", params: { stage_id: ETAPA }, cancel_on_reply: true },
      },
    ],
    crm_stages: [{ id: ETAPA, organization_id: ORG, name: "Carrinho abandonado", is_won: false, ...opts.etapa }],
    crm_leads: [
      {
        id: "lead",
        organization_id: ORG,
        contact_id: "ana",
        source: "webhook",
        stage_id: ETAPA,
        custom_fields: { evento_da_venda: "carrinho_abandonado", plataforma: "kiwify" },
        ...opts.lead,
      },
    ],
  });
  const db = {
    ...createSupabaseGatilhoEtapaDb(b.client),
    carregaNoDeGatilho: async () => ({ id: "inicio", pedeAgente: false }),
  };
  const row: EventRow = {
    id: "ev",
    organization_id: ORG,
    event_type: EVENTO_DE_NASCIMENTO,
    entity_kind: "crm_lead",
    entity_id: "lead",
    payload: { stage_id: ETAPA, ...opts.payload },
    metadata: {},
    consumed_by: [],
    attempts: 0,
  };
  const resumo = await aplicaGatilhoDeEtapa(
    {
      db: db as never,
      gateDb: { loadEnabledPublishedFollowupAgents: async () => [] },
      clock: () => new Date(),
    },
    row,
  );
  return { resumo, inscricoes: b.tabelas.followup_enrollments ?? [], eventos: b.tabelas.followup_enrollment_events ?? [] };
}

describe("negócio que nasce na etapa", () => {
  it("o consumidor escuta o nascimento", () => {
    expect(followupGatilhoEtapaHandler.events).toContain("lead.created");
  });

  it("carrinho abandonado da loja: o lembrete começa, com o negócio na proveniência", async () => {
    const r = await nascer();
    expect(r.resumo.enrolled).toBe(1);
    expect(r.inscricoes).toHaveLength(1);
    expect(r.eventos[0]).toMatchObject({ event_type: "enrolled_by_stage_change", payload: { lead_id: "lead" } });
  });

  it.each([
    ["planilha importada", { source: "import", custom_fields: { evento_da_venda: "carrinho_abandonado" } }],
    ["criado à mão pela equipe", { source: "manual", custom_fields: {} }],
    ["formulário comum", { custom_fields: { cidade: "Santos" } }],
    ["já saiu da etapa (pagou antes do dreno)", { stage_id: "outra" }],
  ])("%s: não começa", async (_nome, lead) => {
    const r = await nascer({ lead });
    expect(r.resumo).toMatchObject({ enrolled: 0, fora_da_etapa: 1 });
    expect(r.inscricoes).toHaveLength(0);
  });

  it("a etapa é só a PADRÃO da fonte, não a do evento: não começa", async () => {
    expect((await nascer({ etapa: { name: "Novo contato" } })).resumo.enrolled).toBe(0);
  });

  it("compra direta que nasce na etapa de ganho: a confirmação começa", async () => {
    const r = await nascer({
      etapa: { name: "Fechou", is_won: true },
      lead: { custom_fields: { evento_da_venda: "compra_aprovada" } },
    });
    expect(r.resumo.enrolled).toBe(1);
  });
});
