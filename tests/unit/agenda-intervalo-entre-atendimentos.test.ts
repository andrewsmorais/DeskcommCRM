import { describe, expect, it } from "vitest";

import { horariosLivres } from "@/lib/agenda/horarios-livres";

/** O que o campo "Intervalo até o próximo" grava: passo = duração + intervalo, folga antes. */
describe("intervalo entre um atendimento e outro", () => {
  it("60 min de corte e 10 de intervalo: marcado às 9h, o próximo é 10h10", () => {
    const slots = horariosLivres({
      jornada: { timezone: "UTC", windows: [{ dow: 1, start: "09:00", end: "12:30" }] },
      excecoes: [],
      ocupados: [{ inicio: new Date("2027-01-04T09:00:00Z"), fim: new Date("2027-01-04T10:00:00Z") }],
      tipo: { duracaoMin: 60, bufferAntesMin: 10, bufferDepoisMin: 0, intervaloMin: 70, avisoMinimoMin: 0, janelaDias: 30 },
      de: new Date("2027-01-04T00:00:00Z"),
      ate: new Date("2027-01-04T23:00:00Z"),
      agora: new Date("2027-01-03T00:00:00Z"),
    });
    expect(slots.map((s) => s.inicio.toISOString().slice(11, 16))).toEqual(["10:10", "11:20"]);
  });
});
