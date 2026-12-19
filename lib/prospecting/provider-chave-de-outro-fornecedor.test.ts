/**
 * Auditoria run-6, C2: a chave da Scavio (`sk_`) nunca sai para a Apify — a
 * guarda irmã de `conferirFormato` (Scavio recusa a chave da Apify).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProspectingError, providerRequest } from "./provider";

afterEach(() => vi.unstubAllGlobals());

describe("providerRequest e a chave de outro fornecedor", () => {
  it("recusa a chave da Scavio ANTES da rede", async () => {
    const rede = vi.fn();
    vi.stubGlobal("fetch", rede);
    await expect(providerRequest("sk_CHAVE_DA_SCAVIO_ficticia", "users/me")).rejects.toBeInstanceOf(ProspectingError);
    expect(rede).not.toHaveBeenCalled();
  });

  it("controle: a chave da Apify vai à Apify", async () => {
    const rede = vi.fn(async () => new Response(JSON.stringify({ data: { id: "u" } }), { status: 200 }));
    vi.stubGlobal("fetch", rede);
    await providerRequest("apify_api_CHAVE_ficticia", "users/me").catch(() => undefined);
    expect(rede).toHaveBeenCalledTimes(1);
    expect(String((rede.mock.calls[0] as unknown[])[0])).toContain("api.apify.com");
  });
});
