import { beforeEach, describe, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({
  role: "admin",
  mfa: false,
  dona: { tipo: "nenhuma" } as Record<string, unknown>,
  getStore: vi.fn(),
  list: vi.fn(),
  upsert: vi.fn(),
  audit: vi.fn(),
  livre: true,
  guardado: null as Record<string, unknown> | null,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: f.livre }),
}));
vi.mock("@/lib/audit", () => ({ audit: f.audit }));
vi.mock("@/lib/impersonate/support", () => ({ supportWriteError: () => null }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: async () => ({ id: "u", is_platform_admin: false, support: null }),
  resolveActiveOrg: async () => ({ orgId: "org-1", role: f.role }),
  mfaEmDivida: async () => f.mfa,
}));
vi.mock("@/lib/nuvemshop/integracao-da-loja", () => ({ integracaoDaLoja: async () => f.dona }));
vi.mock("@/lib/webhooks/secrets", () => ({
  encryptWebhookSecret: async (_a: unknown, t: string) => `cifrado(${t.length})`,
}));
vi.mock("@/lib/nuvemshop/api-client", async (original) => ({
  ...(await original<object>()),
  NuvemshopApiClient: class {
    getStore = f.getStore;
    list = f.list;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => {
        const c = {
          eq: () => c,
          maybeSingle: async () => ({ data: f.guardado && { store_metadata: f.guardado }, error: null }),
        };
        return c;
      },
      upsert: (linha: unknown) => {
        f.upsert(linha);
        return { select: () => ({ single: async () => ({ data: { id: "int-1" }, error: null }) }) };
      },
    }),
  }),
}));

import { conectarNuvemshopPorCodigo } from "@/app/actions/integrations/conectarNuvemshopPorCodigo";
import { NuvemshopApiError } from "@/lib/nuvemshop/api-client";

const CODIGO = "codigo-secreto-da-loja";
const conectar = () => conectarNuvemshopPorCodigo({ loja: "123", codigo: CODIGO });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(f, { role: "admin", mfa: false, livre: true, dona: { tipo: "nenhuma" }, guardado: null });
  f.getStore.mockResolvedValue({ id: 123, name: "Loja" });
  f.list.mockResolvedValue([]);
});

describe("ligar a Nuvemshop pelo código", () => {
  it("confere a loja, guarda o código cifrado e não o deixa na auditoria", async () => {
    f.guardado = { store_id: "123", fonte_id: "fonte-antiga", ultimo_carrinho_id: 9 };
    expect(await conectar()).toEqual({ ok: true });
    const linha = f.upsert.mock.calls[0]![0] as Record<string, Record<string, unknown>>;
    expect(linha.organization_id).toBe("org-1");
    expect(linha.store_metadata).toMatchObject({
      store_id: "123",
      modo: "codigo",
      fonte_id: "fonte-antiga",
      ultimo_carrinho_id: 9,
    });
    expect(JSON.stringify([f.upsert.mock.calls, f.audit.mock.calls])).not.toContain(CODIGO);
  });

  it("tentativas demais param antes de abrir qualquer endereço", async () => {
    f.livre = false;
    expect(await conectar()).toEqual({ ok: false, error: "muitas_tentativas" });
    expect(f.getStore).not.toHaveBeenCalled();
  });

  it("loja trocada começa do zero, sem a fonte da outra", async () => {
    f.guardado = { store_id: "999", fonte_id: "da-outra" };
    await conectar();
    const linha = f.upsert.mock.calls[0]![0] as { store_metadata: Record<string, unknown> };
    expect(linha.store_metadata.fonte_id).toBeUndefined();
  });

  it("recusa sem gravar: código errado, sem permissão, loja de outra empresa, quem não é admin", async () => {
    f.getStore.mockRejectedValueOnce(new NuvemshopApiError(401, "unauthorized", ""));
    expect(await conectar()).toEqual({ ok: false, error: "codigo_recusado" });
    f.getStore.mockResolvedValueOnce({ id: 555 });
    expect(await conectar()).toEqual({ ok: false, error: "codigo_recusado" });
    f.list.mockRejectedValueOnce(new NuvemshopApiError(403, "forbidden", ""));
    expect(await conectar()).toEqual({ ok: false, error: "sem_permissao_de_pedidos" });
    f.dona = { tipo: "achada", integracao: { id: "x", organization_id: "org-2" } };
    expect(await conectar()).toEqual({ ok: false, error: "store_already_linked" });
    f.dona = { tipo: "nenhuma" };
    f.role = "manager";
    expect(await conectar()).toEqual({ ok: false, error: "forbidden" });
    f.role = "admin";
    f.mfa = true;
    expect(await conectar()).toEqual({ ok: false, error: "mfa_required" });
    expect(f.upsert).not.toHaveBeenCalled();
  });
});
