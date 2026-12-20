import { describe, expect, it } from "vitest";

import { lerDataDoDono, periodoDoPedido, periodoLegivel } from "./metricas";

const AGORA = new Date("2026-12-19T21:00:00.000Z");

describe("data como o dono escreve (horário de Brasília)", () => {
  it("só a data é meia-noite em Brasília; como fim, vale o dia inteiro", () => {
    expect(lerDataDoDono("2026-12-01")?.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(lerDataDoDono("2026-12-01", true)?.toISOString()).toBe("2026-12-02T03:00:00.000Z");
  });
  it("data com hora é hora de Brasília; com fuso explícito, respeita o fuso", () => {
    expect(lerDataDoDono("2026-12-01T08:30")?.toISOString()).toBe("2026-12-01T11:30:00.000Z");
    expect(lerDataDoDono("2026-12-01 08:30:15")?.toISOString()).toBe("2026-12-01T11:30:15.000Z");
    expect(lerDataDoDono("2026-12-01T08:30:00Z")?.toISOString()).toBe("2026-12-01T08:30:00.000Z");
    // com hora, o fim NÃO vira o dia seguinte
    expect(lerDataDoDono("2026-12-01T18:00", true)?.toISOString()).toBe("2026-12-01T21:00:00.000Z");
  });
  it("o que não é data é recusado", () => {
    expect(lerDataDoDono("ontem")).toBeNull();
    expect(lerDataDoDono("01/12/2026")).toBeNull();
    expect(lerDataDoDono("2026-13-40")).toBeNull();
  });
});

describe("período do pedido", () => {
  it("sem nada: últimos 30 dias até agora", () => {
    const r = periodoDoPedido({}, AGORA);
    expect(r.ok && r.periodo.ate.getTime() - r.periodo.desde.getTime()).toBe(30 * 86_400_000);
  });
  it("dias: os últimos N dias", () => {
    const r = periodoDoPedido({ dias: 7 }, AGORA);
    expect(r.ok && r.periodo.desde.toISOString()).toBe("2026-12-12T21:00:00.000Z");
  });
  it("desde e ate de um dia só cobrem o dia inteiro de Brasília", () => {
    const r = periodoDoPedido({ desde: "2026-12-01", ate: "2026-12-01" }, AGORA);
    expect(r.ok && [r.periodo.desde.toISOString(), r.periodo.ate.toISOString()]).toEqual([
      "2026-12-01T03:00:00.000Z",
      "2026-12-02T03:00:00.000Z",
    ]);
  });
  it("recusa fim antes do início, data ilegível e período grande demais", () => {
    expect(periodoDoPedido({ desde: "2026-12-10", ate: "2026-12-01T00:00" }, AGORA).ok).toBe(false);
    expect(periodoDoPedido({ desde: "semana passada" }, AGORA).ok).toBe(false);
    expect(periodoDoPedido({ desde: "2020-01-01", ate: "2026-01-01" }, AGORA).ok).toBe(false);
    expect(periodoDoPedido({ dias: 0 }, AGORA).ok).toBe(false);
  });
  it("devolve o período legível no horário de Brasília", () => {
    const r = periodoDoPedido({ desde: "2026-12-01T08:00", ate: "2026-12-01T18:00" }, AGORA);
    if (!r.ok) throw new Error(r.motivo);
    expect(periodoLegivel(r.periodo)).toMatchObject({ desde: "01/12/2026, 08:00", ate: "01/12/2026, 18:00" });
  });
});
