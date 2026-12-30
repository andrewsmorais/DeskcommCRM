/** Desligar a loja joga fora o acesso guardado (auditoria de 30/12/2026). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ cifra: "cifrado" as string | null, gravado: null as unknown, filtros: [] as unknown[] }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ supportWriteError: () => null }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: async () => ({ id: "u", is_platform_admin: false, support: null }),
  resolveActiveOrg: async () => ({ orgId: "org-1", role: "admin" }),
  mfaEmDivida: async () => false,
}));
vi.mock("@/lib/webhooks/secrets", () => ({ encryptWebhookSecret: async () => f.cifra }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const leitura = { eq: () => leitura, maybeSingle: async () => ({ data: { id: "int-1" }, error: null }) };
      const escrita = {
        eq: (...a: unknown[]) => (f.filtros.push(a), escrita),
        then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r),
      };
      return { select: () => leitura, update: (v: unknown) => ((f.gravado = v), escrita) };
    },
  }),
}));

import { disconnectNuvemshop } from "@/app/actions/integrations/disconnectNuvemshop";

beforeEach(() => Object.assign(f, { cifra: "cifrado", gravado: null, filtros: [] }));

describe("desconectar a Nuvemshop", () => {
  it("troca o acesso guardado por um valor sem uso, só nesta empresa", async () => {
    expect(await disconnectNuvemshop()).toEqual({ ok: true });
    expect(f.gravado).toMatchObject({ status: "disconnected", oauth_access_token_encrypted: "cifrado" });
    expect(f.filtros).toContainEqual(["organization_id", "org-1"]);
  });

  it("sem chave de cifra, desliga do mesmo jeito", async () => {
    f.cifra = null;
    expect(await disconnectNuvemshop()).toEqual({ ok: true });
    expect(f.gravado).toEqual({ status: "disconnected", status_reason: "user_disconnected" });
  });
});
