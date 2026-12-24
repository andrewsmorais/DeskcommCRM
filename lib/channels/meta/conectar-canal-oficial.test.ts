import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A API oficial é extra cobrado à parte (decisão do dono, 24/12/2026): sem o
 * extra, a conexão é recusada ANTES de consultar a Meta ou gravar qualquer coisa
 * — pela conexão manual e pelo botão "Conectar com a Meta", que passam por aqui.
 */
const verificarExtra = vi.fn();
const validar = vi.fn();
vi.mock("@/lib/billing/extras", () => ({
  verificarExtra: (...a: unknown[]) => verificarExtra(...a),
}));
vi.mock("./validate-credentials", () => ({
  validateMetaCredentials: (...a: unknown[]) => validar(...a),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { conectarCanalOficial } from "./conectar-canal-oficial";

const entrada = {
  organizationId: "00000000-0000-4000-8000-000000000001",
  userId: "00000000-0000-4000-8000-000000000002",
  requestId: "r",
  idioma: "pt-BR" as const,
  basePublica: "https://crm.exemplo.test",
  phoneNumberId: "333333333",
  wabaId: "444444444",
  token: "EAA-token-de-teste-com-tamanho",
};

beforeEach(() => {
  verificarExtra.mockReset();
  validar.mockReset();
});

describe("conectar o canal oficial exige o extra api_oficial", () => {
  it("sem o extra: recusa com billing_extra e nem fala com a Meta", async () => {
    verificarExtra.mockResolvedValue({
      ok: false,
      code: "billing_extra",
      status: 403,
      message: "x",
    });
    const r = await conectarCanalOficial(entrada);
    expect(r).toMatchObject({ ok: false, code: "billing_extra", status: 403 });
    expect(verificarExtra).toHaveBeenCalledWith(entrada.organizationId, "api_oficial");
    expect(validar).not.toHaveBeenCalled();
  });

  it("com o extra: segue para a validação na Meta", async () => {
    verificarExtra.mockResolvedValue({ ok: true });
    validar.mockResolvedValue({ ok: false, motivo: "credencial ruim" });
    const r = await conectarCanalOficial(entrada);
    expect(validar).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: false, code: "invalid_request", message: "credencial ruim" });
  });
});
