/**
 * Captação de venda, pela ROTA (auditoria run-11):
 *  - F5: "pedido criado" e "pagamento" chegam juntos; quem perde a corrida da
 *    criação ainda aplica o seu evento, ou pede reenvio;
 *  - F1: compra direta que nasce ganha emite `lead.won`;
 *  - F3: compra aprovada encerra o lembrete de Pix de outro pedido.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/types";
import { bancoEmMemoria } from "@/tests/helpers/banco-em-memoria";

const e = vi.hoisted(() => ({
  banco: null as unknown as ReturnType<typeof import("@/tests/helpers/banco-em-memoria").bancoEmMemoria>,
  criar: null as unknown as () => Promise<Record<string, unknown>>,
  movidos: [] as Array<{ lead: string; etapa: string }>,
  falhaAoMover: null as unknown,
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => e.banco.client }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/billing/acesso", () => ({ verificarRecursoDoPlano: async () => ({ ok: true }) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/dev/kick-local-pipeline", () => ({ kickLocalPipeline: vi.fn(async () => undefined) }));
vi.mock("@/lib/channels/contato-por-telefone", () => ({
  encontrarContatoPorTelefoneComNome: async () => ({ id: "ana", name: "Ana" }),
}));
vi.mock("@/app/api/v1/leads/_handler", () => ({
  createLeadHandler: () => e.criar(),
  updateLeadHandler: vi.fn(async () => ({})),
  moveLeadHandler: vi.fn(async (_a: unknown, _c: unknown, lead: string, x: { to_stage_id: string }) => {
    if (e.falhaAoMover) throw e.falhaAoMover;
    e.movidos.push({ lead, etapa: x.to_stage_id });
  }),
}));

import { POST } from "@/app/api/v1/webhooks/in/[token]/route";

const ORG = "org-1";
const pedido = (evento: string, id = "P1") => ({
  nome: "Ana",
  telefone: "11999990000",
  produto: "Mochila",
  evento_da_venda: evento,
  id_do_pedido: id,
});
const bater = (corpo: unknown) =>
  POST(
    new NextRequest("http://localhost/api/v1/webhooks/in/token-da-loja", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    }),
    { params: Promise.resolve({ token: "token-da-loja" }) },
  );

beforeEach(() => {
  e.movidos = [];
  e.falhaAoMover = null;
  e.criar = async () => ({ id: "novo", status: "open" });
  e.banco = bancoEmMemoria({
    webhook_sources: [
      { id: "fonte", name: "Loja", organization_id: ORG, path_token: "token-da-loja", secret_encrypted: null,
        default_pipeline_id: "funil", default_stage_id: "novo", field_map: {}, redirect_to: null, is_active: true },
    ],
    crm_stages: [
      { id: "ag", organization_id: ORG, pipeline_id: "funil", name: "Aguardando pagamento", is_won: false },
      { id: "pg", organization_id: ORG, pipeline_id: "funil", name: "Pedido pago", is_won: true },
    ],
    crm_leads: [],
  });
});

/** O outro aviso cria o negócio no instante em que este tenta criar. */
function perderACorrida() {
  e.criar = async () => {
    e.banco.tabelas.crm_leads!.push({
      id: "vencedor", organization_id: ORG, contact_id: "ana", source: "webhook", external_id: "loja:P1",
      source_metadata: { webhook_source_id: "fonte" }, stage_id: "ag", status: "open",
      custom_fields: { evento_da_venda: "aguardando_pagamento" },
    });
    throw new ApiError(500, "internal_error", undefined, "r", 'duplicate key "uniq_crm_leads_org_source_external"');
  };
}

describe("a compra aprovada que chega junto com o pedido criado", () => {
  it("perdeu a corrida da criação: aplica no negócio vencedor", async () => {
    perderACorrida();
    const res = await bater(pedido("compra_aprovada"));
    expect(res.status).toBe(200);
    expect(e.movidos).toEqual([{ lead: "vencedor", etapa: "pg" }]);
  });

  it("e não conseguiu aplicar: 503, para a loja reenviar", async () => {
    perderACorrida();
    e.falhaAoMover = new ApiError(500, "internal_error", undefined, "r", "banco fora");
    const res = await bater(pedido("compra_aprovada"));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("30");
  });
});

describe("compra direta", () => {
  const ganhos = () => e.banco.rpcs.filter((r) => r.args.p_event_type === "lead.won");
  it("nasce ganha: emite lead.won na forma do gatilho do banco", async () => {
    e.criar = async () => ({ id: "novo", status: "won", value_cents: 9900 });
    await bater(pedido("compra_aprovada"));
    expect(ganhos()).toEqual([
      { nome: "emit_event", args: expect.objectContaining({ p_entity_kind: "lead", p_entity_id: "novo", p_organization_id: ORG }) },
    ]);
  });
  it("controle: Pix gerado não emite", async () => {
    await bater(pedido("aguardando_pagamento"));
    expect(ganhos()).toEqual([]);
  });
});

it("pagou pelo pedido P2: o lembrete do Pix do pedido P1 é encerrado antes de o negócio nascer", async () => {
  Object.assign(e.banco.tabelas, {
    followup_flow_pointers: [{ id: "fluxo", organization_id: ORG, trigger_config: { kind: "stage_change", params: { stage_id: "ag" } } }],
    followup_enrollments: [{ id: "insc", organization_id: ORG, contact_id: "ana", pointer_id: "fluxo", status: "active" }],
    followup_enrollment_events: [{ organization_id: ORG, enrollment_id: "insc", event_type: "enrolled_by_stage_change", payload: { lead_id: "A" } }],
  });
  e.banco.tabelas.crm_leads!.push({
    id: "A", organization_id: ORG, contact_id: "ana", status: "open",
    custom_fields: { plataforma: "loja", produto: "Mochila", evento_da_venda: "aguardando_pagamento" },
  });
  let naCriacao: unknown;
  e.criar = async () => {
    naCriacao = e.banco.tabelas.followup_enrollments![0]!.status;
    return { id: "B", status: "won" };
  };
  await bater(pedido("compra_aprovada", "P2"));
  expect(naCriacao).toBe("cancelled");
});
