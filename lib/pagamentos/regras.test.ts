import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { transicaoPermitida } from "./cobrancas";
import { horaDaRecuperacao } from "@/app/api/v1/cron/conferir-pagamentos/route";

describe("transições da cobrança", () => {
  it("pendente vai para qualquer desfecho; pago só volta como estorno", () => {
    expect(transicaoPermitida("pending", "paid")).toBe(true);
    expect(transicaoPermitida("pending", "expired")).toBe(true);
    expect(transicaoPermitida("paid", "refunded")).toBe(true);
    expect(transicaoPermitida("paid", "pending")).toBe(false);
    expect(transicaoPermitida("paid", "expired")).toBe(false);
    expect(transicaoPermitida("refunded", "paid")).toBe(false);
  });

  it("aviso fora de ordem: pago depois de vencido vale", () => {
    expect(transicaoPermitida("expired", "paid")).toBe(true);
    expect(transicaoPermitida("expired", "pending")).toBe(false);
  });

  it("o mesmo estado não é transição (aviso repetido não faz nada)", () => {
    expect(transicaoPermitida("paid", "paid")).toBe(false);
    expect(transicaoPermitida("pending", "pending")).toBe(false);
  });
});

describe("hora de passar ao agente de recuperação", () => {
  const agora = Date.parse("2026-12-15T20:00:00Z");
  const base = {
    status: "pending" as const,
    created_at: "2026-12-15T14:00:00Z",
    recovery_started_at: null,
    conversation_id: "c1",
  };
  const conexao = { agenteDeRecuperacaoId: "a1", esperaMinutos: 300 };

  it("passada a espera, sem pagamento, passa", () => {
    expect(horaDaRecuperacao(base, conexao, agora)).toBe(true);
    expect(horaDaRecuperacao({ ...base, status: "expired" }, conexao, agora)).toBe(true);
  });

  it("antes da espera, paga, já passada ou sem agente escolhido, não passa", () => {
    expect(horaDaRecuperacao(base, { ...conexao, esperaMinutos: 600 }, agora)).toBe(false);
    expect(horaDaRecuperacao({ ...base, status: "paid" }, conexao, agora)).toBe(false);
    expect(horaDaRecuperacao({ ...base, recovery_started_at: "2026-12-15T19:00:00Z" }, conexao, agora)).toBe(false);
    expect(horaDaRecuperacao(base, { ...conexao, agenteDeRecuperacaoId: null }, agora)).toBe(false);
    expect(horaDaRecuperacao({ ...base, conversation_id: null }, conexao, agora)).toBe(false);
  });
});
