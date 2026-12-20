/**
 * Auditoria run-6 (reforço): o código de recuperação tem teto de tentativas por
 * e-mail (e por IP). Passado o teto, a resposta é a mesma da recusa comum e o
 * Auth nem é consultado — cada tentativa varria a lista de usuários.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ listUsers: vi.fn(async () => ({ data: { users: [] }, error: null })) }));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => ({ get: () => "203.0.113.9" })) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined), isServiceRoleConfigured: () => true }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ auth: { admin: { listUsers: estado.listUsers } } }),
}));

import { useRecoveryCode as usarCodigoDeRecuperacao } from "@/app/actions/auth/useRecoveryCode";

beforeEach(() => estado.listUsers.mockClear());

describe("teto de tentativas do código de recuperação", () => {
  it("depois de 5 tentativas com o mesmo e-mail, recusa sem consultar o Auth", async () => {
    const email = `teto-${Date.now()}@exemplo.com`;
    for (let i = 0; i < 5; i++) {
      expect(await usarCodigoDeRecuperacao({ email, code: "ABCD2345" })).toEqual({ ok: false, error: "invalid_or_used" });
    }
    const chamadasAntes = estado.listUsers.mock.calls.length;
    expect(chamadasAntes).toBeGreaterThan(0);
    expect(await usarCodigoDeRecuperacao({ email, code: "ABCD2345" })).toEqual({ ok: false, error: "invalid_or_used" });
    expect(estado.listUsers.mock.calls.length).toBe(chamadasAntes);
  });
});
