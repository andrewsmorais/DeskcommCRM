import { describe, expect, it } from "vitest";

import { organizacaoTem, recursosDesligadosLidos, RECURSOS_ESCOLHIVEIS } from "./catalogo";
import { documentoValido } from "./documento";

describe("recursos escolhidos no plano sob medida", () => {
  it("o que o dono desmarcou não vale; o resto do Escala continua", () => {
    const b = { plan_slug: "escala", recursos_desligados: recursosDesligadosLidos(["skills"]) };
    expect(organizacaoTem(b, "skills")).toBe(false);
    expect(organizacaoTem(b, "follow_up")).toBe(true);
    expect(organizacaoTem({ plan_slug: "escala" }, "skills")).toBe(true);
  });
  it("ligar um recurso não dá a um plano menor o que ele não tem", () => {
    expect(organizacaoTem({ plan_slug: "essencial", recursos_desligados: [] }, "skills")).toBe(false);
  });
  it("lixo na coluna some, e campanhas não é escolhível (é extra)", () => {
    expect(recursosDesligadosLidos(["x", 3, "campanhas"])).toEqual([]);
    expect(recursosDesligadosLidos(null)).toEqual([]);
    expect(RECURSOS_ESCOLHIVEIS).not.toContain("campanhas");
  });
  it("confere os dígitos do CPF e do CNPJ", () => {
    expect(documentoValido("52998224725")).toBe(true);
    expect(documentoValido("52998224726")).toBe(false);
    expect(documentoValido("11222333000181")).toBe(true);
    expect(documentoValido("11222333000182")).toBe(false);
    expect(documentoValido("11111111111")).toBe(false);
  });
});
