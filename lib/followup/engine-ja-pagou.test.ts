/** O motor confere, antes de cada passo, se a compra do lembrete já foi paga (auditoria run-11, F3). */
import { describe, expect, it, vi } from "vitest";

import { GATILHO_DE_RECUPERACAO } from "@/lib/billing/followup-pelo-chatbot";
import { MOTIVO_JA_PAGOU } from "@/lib/vendas/compra-paga";
import { FLUXOS_PRONTOS, grafoDoFluxo } from "@/lib/vendas/recuperacao-pronta";

vi.mock("@/lib/billing/grafo", () => ({ verificarGrafoDoPlano: async () => ({ ok: true }) }));

import { avancarEnrollmentAtivo, type AdminClient } from "./engine";
import type { EnrollmentRow } from "./node-handlers";

const PIX = FLUXOS_PRONTOS.find((f) => f.papel === "aguardando")!;

async function passo(opts: { gatilho: string; paga: boolean }) {
  const patches: Record<string, unknown>[] = [];
  const enqueueJob = vi.fn(async () => {});
  const recuperacaoJaPaga = vi.fn(async () => opts.paga);
  const db = {
    loadFlowGraph: async () => grafoDoFluxo(PIX),
    gatilhoDoFluxo: async () => opts.gatilho,
    recuperacaoJaPaga,
    loadLeadFacts: async () => ({ lead_stage: null, tags: [], contact_name: "Ana", custom_fields: { produto: "Curso" } }),
    loadEnrollmentEvents: async () => [],
    insertEnrollmentEvent: async () => ({ inserted: true }),
    updateEnrollment: async (_id: string, _org: string, patch: Record<string, unknown>) => void patches.push(patch),
  } as unknown as AdminClient;
  await avancarEnrollmentAtivo(
    { db, clock: () => new Date("2026-12-30T15:00:00Z"), enqueueJob },
    {
      id: "insc", organization_id: "org", pointer_id: "p", version_id: "v", contact_id: "ana", conversation_id: null,
      current_node_id: "msg-1", status: "active", steps_taken: 2, attempts: 0, max_attempts: 5,
      next_eval_at: null, updated_at: "2026-12-30T14:00:00Z", started_at: "2026-12-30T14:00:00Z",
    } as unknown as EnrollmentRow,
  );
  return { patches, enqueueJob, recuperacaoJaPaga };
}

describe("lembrete de compra já paga", () => {
  it("cancela com o motivo e não enfileira mensagem", async () => {
    const r = await passo({ gatilho: GATILHO_DE_RECUPERACAO, paga: true });
    expect(r.patches).toEqual([expect.objectContaining({ status: "cancelled", cancel_reason: MOTIVO_JA_PAGOU, next_eval_at: null })]);
    expect(r.enqueueJob).not.toHaveBeenCalled();
  });

  it("controle: ninguém pagou, a mensagem sai", async () => {
    expect((await passo({ gatilho: GATILHO_DE_RECUPERACAO, paga: false })).enqueueJob).toHaveBeenCalledOnce();
  });

  it("fluxo que não é de venda nem pergunta", async () => {
    expect((await passo({ gatilho: "silence", paga: true })).recuperacaoJaPaga).not.toHaveBeenCalled();
  });
});
