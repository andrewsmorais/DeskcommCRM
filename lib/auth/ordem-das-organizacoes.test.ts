import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserOrgMembership } from "@/lib/auth/types";

/** LOGIN-3 (auditoria run-11): sem o cookie, entrar na empresa que dá para usar. */

const planos = vi.hoisted(() => ({
  ler: vi.fn(async (_org: string): Promise<unknown> => ({ ok: true, billing: null })),
}));
vi.mock("@/lib/billing", () => ({ getOrganizationBilling: planos.ler }));

import { utilizaveisPrimeiro } from "./ordem-das-organizacoes";

const org = (id: string, status = "active") =>
  ({ organization_id: id, organization_name: id, role: "admin", organization_status: status }) as UserOrgMembership;
const ids = (l: UserOrgMembership[]) => l.map((o) => o.organization_id);

describe("utilizaveisPrimeiro", () => {
  beforeEach(() => {
    vi.stubEnv("EXIGIR_ASSINATURA", "true");
    planos.ler.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("a empresa sem plano, mesmo mais antiga, vai para o fim", async () => {
    planos.ler.mockImplementation(async (id) => ({
      ok: true,
      billing: id === "paga" ? { is_active: true } : null,
    }));
    const r = await utilizaveisPrimeiro([org("abandonada"), org("paga")], { isento: false });
    expect(ids(r)).toEqual(["paga", "abandonada"]);
  });

  it("falha ao ler o plano não rebaixa a empresa: a ordem fica como estava", async () => {
    planos.ler.mockResolvedValue({ ok: false, reason: "indisponivel" });
    const r = await utilizaveisPrimeiro([org("a"), org("b")], { isento: false });
    expect(ids(r)).toEqual(["a", "b"]);
  });

  it("suspensa vai para o fim, e sem cobrança de planos nada é consultado", async () => {
    vi.stubEnv("EXIGIR_ASSINATURA", "false");
    const r = await utilizaveisPrimeiro([org("a", "suspended"), org("b")], { isento: false });
    expect(ids(r)).toEqual(["b", "a"]);
    expect(planos.ler).not.toHaveBeenCalled();
  });

  it("isento (dono da plataforma) não é reordenado por plano", async () => {
    const r = await utilizaveisPrimeiro([org("a"), org("b")], { isento: true });
    expect(ids(r)).toEqual(["a", "b"]);
    expect(planos.ler).not.toHaveBeenCalled();
  });
});
