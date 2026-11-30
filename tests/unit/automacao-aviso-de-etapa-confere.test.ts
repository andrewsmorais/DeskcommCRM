/**
 * Regra de automação "mudou de etapa" só roda quando o negócio gravado
 * sustenta o aviso (reforço da auditoria de segurança de 21/11/2026,
 * `lib/leads/etapa-confere.ts`).
 *
 * Uma regra dessas manda mensagem ao cliente, chama webhook de fora e move o
 * card. O motor já lê o negócio do banco para montar o contexto; agora confere
 * a etapa antes de executar. Mesmo molde de `automacao-sem-assinatura-nao-roda`:
 * a ação de verdade é trocada por uma espiã registrada pela porta pública.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { EventRow } from "@/lib/event-log/dispatcher";

const dubles = vi.hoisted(() => ({
  leituraDoPlano: vi.fn(),
  executar: vi.fn(),
  auditar: vi.fn(async () => undefined),
}));

vi.mock("@/lib/billing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing")>()),
  getOrganizationBilling: (...args: unknown[]) => dubles.leituraDoPlano(...args),
}));
vi.mock("@/lib/audit", () => ({ audit: dubles.auditar }));

import { registerAction } from "@/lib/automation/actions";
import { runAutomationForEvent } from "@/lib/automation/engine";

const ORG = "aaaaaaaa-0000-4000-8000-00000000000b";
const REGRA = "11111111-0000-4000-8000-000000000002";
const NEGOCIO = "22222222-0000-4000-8000-000000000002";
const ETAPA_A = "33333333-0000-4000-8000-000000000002";
const ETAPA_B = "44444444-0000-4000-8000-000000000002";
const AVISO_EM = "2026-11-30T12:00:00.000Z";

registerAction({ type: "acao_espia_da_etapa", execute: dubles.executar });

function bancoFalso(negocio: { stage_id: string; stage_changed_at: string }) {
  const from = (tabela: string) => {
    let acao = "select";
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "in", "gte", "limit"]) q[m] = () => q;
    q.insert = () => {
      acao = "insert";
      return q;
    };
    q.update = () => {
      acao = "update";
      return q;
    };
    q.maybeSingle = async () => ({
      data:
        tabela === "crm_leads"
          ? { id: NEGOCIO, organization_id: ORG, contact_id: null, ...negocio }
          : tabela === "automation_rules"
            ? { run_count: 0 }
            : { id: "run-1" },
      error: null,
    });
    q.then = (resolve: (v: unknown) => unknown) => {
      if (tabela === "automation_rules" && acao === "select") {
        return Promise.resolve({
          data: [
            {
              id: REGRA,
              name: "Mudou de etapa",
              trigger_event: "lead.stage_changed",
              conditions: [],
              actions: [{ type: "acao_espia_da_etapa", config: {} }],
            },
          ],
          error: null,
        }).then(resolve);
      }
      return Promise.resolve({ data: null, error: null }).then(resolve);
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const evento = (to: string): EventRow =>
  ({
    id: "evento-etapa",
    organization_id: ORG,
    event_type: "lead.stage_changed",
    entity_kind: "crm_lead",
    entity_id: NEGOCIO,
    payload: { from_stage_id: ETAPA_A, to_stage_id: to },
    metadata: {},
    consumed_by: [],
    attempts: 0,
    created_at: AVISO_EM,
  }) as unknown as EventRow;

beforeEach(() => {
  vi.clearAllMocks();
  dubles.leituraDoPlano.mockResolvedValue({
    ok: true,
    billing: { is_active: true, plan_slug: "escala", status: "active" },
  });
  dubles.executar.mockResolvedValue({ type: "acao_espia_da_etapa", status: "success" });
});

describe("motor de automação — o aviso de etapa confere com o negócio", () => {
  it("negócio noutra etapa, parado desde antes do aviso: a regra não roda", async () => {
    const r = await runAutomationForEvent(
      bancoFalso({ stage_id: ETAPA_A, stage_changed_at: "2026-11-30T11:00:00.000Z" }),
      evento(ETAPA_B),
    );
    expect(r).toMatchObject({ status: "skipped", detail: "negocio_fora_da_etapa" });
    expect(dubles.executar).not.toHaveBeenCalled();
  });

  it("anti-vacuidade: negócio na etapa do aviso → a regra roda", async () => {
    const r = await runAutomationForEvent(
      bancoFalso({ stage_id: ETAPA_B, stage_changed_at: "2026-11-30T11:59:00.000Z" }),
      evento(ETAPA_B),
    );
    expect(r.status).toBe("ok");
    expect(dubles.executar).toHaveBeenCalledTimes(1);
  });

  it("negócio que seguiu para outra etapa DEPOIS do aviso → a regra roda (movimento rápido)", async () => {
    const r = await runAutomationForEvent(
      bancoFalso({ stage_id: ETAPA_A, stage_changed_at: "2026-11-30T12:03:00.000Z" }),
      evento(ETAPA_B),
    );
    expect(r.status).toBe("ok");
    expect(dubles.executar).toHaveBeenCalledTimes(1);
  });
});
