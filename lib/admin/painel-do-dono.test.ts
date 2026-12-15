import { describe, expect, it } from "vitest";

import {
  crescimentoPorMes,
  mascararDocumento,
  mesesParaTras,
  somarPorMes,
  termoValido,
  tipoDoTermo,
} from "./painel-do-dono";

describe("painel do dono — regras puras", () => {
  it("meses para trás, do mais velho ao atual, atravessando o ano", () => {
    expect(mesesParaTras(3, new Date("2026-02-10T12:00:00Z"))).toEqual(["2025-12", "2026-01", "2026-02"]);
  });

  it("soma por mês pela data do pagamento, com zero nos meses vazios e sem contar fora da janela", () => {
    const meses = ["2026-10", "2026-11", "2026-12"];
    const r = somarPorMes(
      [
        { valor: 89.9, pago_em: "2026-11-03" },
        { valor: 89.9, pago_em: "2026-11-28" },
        { valor: 197, pago_em: "2026-12-01" },
        { valor: 50, pago_em: "2026-01-01" }, // fora da janela
        { valor: null, pago_em: "2026-12-02" }, // sem valor
        { valor: 10, pago_em: null }, // sem data
      ],
      meses,
    );
    expect(r).toEqual([
      { mes: "2026-10", recebido: 0, quantidade: 0 },
      { mes: "2026-11", recebido: 179.8, quantidade: 2 },
      { mes: "2026-12", recebido: 197, quantidade: 1 },
    ]);
  });

  it("junta os dias de crescimento em meses", () => {
    const r = crescimentoPorMes(
      [
        { dia: "2026-11-01", novas_empresas: 2, novas_assinaturas: 1, cancelamentos: 0 },
        { dia: "2026-11-15", novas_empresas: 1, novas_assinaturas: 1, cancelamentos: 1 },
        { dia: "2026-12-01", novas_empresas: 3, novas_assinaturas: 0, cancelamentos: 0 },
      ],
      ["2026-11", "2026-12"],
    );
    expect(r).toEqual([
      { mes: "2026-11", novas_empresas: 3, novas_assinaturas: 2, cancelamentos: 1 },
      { mes: "2026-12", novas_empresas: 3, novas_assinaturas: 0, cancelamentos: 0 },
    ]);
  });

  it("termo da busca: curto não vale, comprido é cortado", () => {
    expect(termoValido("ab")).toBeNull();
    expect(termoValido("   abc  ")).toBe("abc");
    expect(termoValido("x".repeat(500))?.length).toBe(120);
  });

  it("o tipo do termo vai para a auditoria no lugar do termo", () => {
    expect(tipoDoTermo("ana@exemplo.com")).toBe("email");
    expect(tipoDoTermo("123.456.789-09")).toBe("documento");
    expect(tipoDoTermo("12.345.678/0001-90")).toBe("documento");
    expect(tipoDoTermo("(62) 98877-1234")).toBe("telefone");
    expect(tipoDoTermo("Clínica Sorriso")).toBe("texto");
  });

  it("documento mascarado para o que sai do painel", () => {
    expect(mascararDocumento("123.456.789-09")).toBe("***.456.789-**");
    expect(mascararDocumento("12.345.678/0001-90")).toBe("**.345.678/****-**");
    expect(mascararDocumento(null)).toBeNull();
    expect(mascararDocumento("12")).toBe("****");
  });
});
