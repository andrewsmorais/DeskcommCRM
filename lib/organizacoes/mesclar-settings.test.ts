import { describe, expect, it, vi } from "vitest";

import { mesclarSettingsDaOrganizacao } from "./mesclar-settings";

/** O helper só repassa à função do banco (0598) e traduz "nada gravado" em null. */
describe("mesclarSettingsDaOrganizacao", () => {
  it("chama a função do banco com organização, parcial e bloco", async () => {
    const rpc = vi.fn(async () => ({ data: { security: { mfa_required: true } }, error: null }));
    const r = await mesclarSettingsDaOrganizacao({ rpc } as never, "org-1", { mfa_required: true }, "security");
    expect(rpc).toHaveBeenCalledWith("fn_mesclar_settings_da_organizacao", {
      p_org: "org-1",
      p_parcial: { mfa_required: true },
      p_bloco: "security",
    });
    expect(r).toEqual({ security: { mfa_required: true } });
  });

  it("sem bloco manda null; organização inexistente ou erro viram null", async () => {
    const vazio = vi.fn(async () => ({ data: null, error: null }));
    expect(await mesclarSettingsDaOrganizacao({ rpc: vazio } as never, "org-x", { a: 1 })).toBeNull();
    expect(vazio).toHaveBeenCalledWith("fn_mesclar_settings_da_organizacao", { p_org: "org-x", p_parcial: { a: 1 }, p_bloco: null });
    const erro = vi.fn(async () => ({ data: null, error: { message: "x" } }));
    expect(await mesclarSettingsDaOrganizacao({ rpc: erro } as never, "org-1", { a: 1 })).toBeNull();
  });
});
