import { describe, expect, it } from "vitest";
import { inicioDoMes, rotuloDoMes, variacao } from "./periodo";

describe("inicioDoMes", () => {
  it("vira o mês à meia-noite de São Paulo, não à do servidor", () => {
    // 01/12 01:00 UTC ainda é 30/11 22:00 em São Paulo: o mês corrente é novembro.
    const agora = new Date("2026-12-01T01:00:00Z");
    expect(inicioDoMes(agora, "America/Sao_Paulo").toISOString()).toBe("2026-11-01T03:00:00.000Z");
  });

  it("anda para trás atravessando o ano", () => {
    const agora = new Date("2026-01-15T12:00:00Z");
    expect(inicioDoMes(agora, "America/Sao_Paulo", 1).toISOString()).toBe("2025-12-01T03:00:00.000Z");
    expect(inicioDoMes(agora, "America/Sao_Paulo", 13).toISOString()).toBe("2024-12-01T03:00:00.000Z");
  });

  it("fuso inválido ou ausente cai em São Paulo em vez de quebrar a tela", () => {
    const agora = new Date("2026-12-09T15:00:00Z");
    expect(inicioDoMes(agora, "Lugar/Inexistente").toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(inicioDoMes(agora, null).toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("respeita outro fuso", () => {
    const agora = new Date("2026-12-09T15:00:00Z");
    expect(inicioDoMes(agora, "Europe/Madrid").toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });
});

describe("variacao", () => {
  it("dá a porcentagem inteira sobre o mês anterior", () => {
    expect(variacao(112, 100)).toBe(12);
    expect(variacao(95, 100)).toBe(-5);
  });
  it("sem base não inventa número", () => {
    expect(variacao(10, 0)).toBeNull();
  });
});

describe("rotuloDoMes", () => {
  it("abrevia sem ponto e com maiúscula", () => {
    expect(rotuloDoMes(new Date("2026-08-15T12:00:00Z"), "America/Sao_Paulo")).toBe("Ago");
  });
});
