import { describe, expect, it } from "vitest";

import { lerData, lerIcal, lerJson } from "./ler";
import { leituraSchema } from "./schema";

const SP = "America/Sao_Paulo";
const de = new Date("2027-01-01T00:00:00Z");
const ate = new Date("2027-02-01T00:00:00Z");
const ics = (...linhas: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...linhas, "END:VCALENDAR"].join("\r\n");

describe("datas como os sistemas escrevem", () => {
  it.each([
    ["2027-01-04T09:00:00-03:00", "2027-01-04T12:00:00.000Z"],
    ["2027-01-04T12:00:00.000Z", "2027-01-04T12:00:00.000Z"],
    ["2027-01-04 09:00", "2027-01-04T12:00:00.000Z"],
    ["04/01/2027 09:00", "2027-01-04T12:00:00.000Z"],
    ["1799064000", "2027-01-04T12:00:00.000Z"],
  ])("%s", (texto, esperado) => expect(lerData(texto, SP)?.toISOString()).toBe(esperado));
  it("o que não é data não vira data", () => {
    for (const t of ["", "amanhã", "2027-13-01 09:00", "99"]) expect(lerData(t, SP)).toBeNull();
  });
});

describe("resposta em JSON", () => {
  const l = leituraSchema.parse({ lista: "data.itens", id: "id", inicio: "dia+hora", situacao: "status", duracao_min: 30 });
  it("junta dia e hora, usa a duração e separa quem cancelou", () => {
    const r = lerJson(
      { data: { itens: [
        { id: 7, dia: "2027-01-04", hora: "09:00", status: "ok", cliente: "Maria" },
        { id: 8, dia: "2027-01-04", hora: "10:00", status: "Cancelado" },
      ] } },
      l,
      SP,
    );
    expect(r).toEqual({
      ocupacoes: [{ id: "7", inicio: "2027-01-04T12:00:00.000Z", fim: "2027-01-04T12:30:00.000Z" }],
      canceladas: ["8"],
    });
  });
  it("lista no lugar errado ou data ilegível é erro, nunca agenda vazia", () => {
    expect(() => lerJson({ itens: [] }, l, SP)).toThrow("Não achei a lista");
    expect(() => lerJson({ data: { itens: [{ id: 1, dia: "x", hora: "y" }] } }, l, SP)).toThrow("entender a data");
  });
});

describe("link do calendário", () => {
  it("lê fuso, duração, repetição com exceção, e ignora livre e cancelado", () => {
    const r = lerIcal(
      ics(
        "BEGIN:VEVENT", "UID:a", "DTSTART;TZID=America/Sao_Paulo:20270104T090000", "DURATION:PT1H", "RRULE:FREQ=WEEKLY;COUNT=3", "EXDATE;TZID=America/Sao_Paulo:20270111T090000", "END:VEVENT",
        "BEGIN:VEVENT", "UID:b", "DTSTART:20270105T150000Z", "DTEND:20270105T160000Z", "END:VEVENT",
        "BEGIN:VEVENT", "UID:c", "DTSTART:20270106T150000Z", "DTEND:20270106T160000Z", "STATUS:CANCELLED", "END:VEVENT",
        "BEGIN:VEVENT", "UID:d", "DTSTART:20270106T150000Z", "DTEND:20270106T160000Z", "TRANSP:TRANSPARENT", "END:VEVENT",
        "BEGIN:VEVENT", "UID:e", "DTSTART;VALUE=DATE:20270107", "DTEND;VALUE=DATE:20270108", "END:VEVENT",
      ),
      SP, de, ate,
    );
    expect(r.ocupacoes.map((o) => [o.inicio, o.fim])).toEqual([
      ["2027-01-04T12:00:00.000Z", "2027-01-04T13:00:00.000Z"],
      ["2027-01-18T12:00:00.000Z", "2027-01-18T13:00:00.000Z"],
      ["2027-01-05T15:00:00.000Z", "2027-01-05T16:00:00.000Z"],
      ["2027-01-07T03:00:00.000Z", "2027-01-08T03:00:00.000Z"],
    ]);
  });
  it("a ocorrência mudada de lugar não ocupa o horário antigo", () => {
    const r = lerIcal(
      ics(
        "BEGIN:VEVENT", "UID:a", "DTSTART:20270104T120000Z", "DTEND:20270104T130000Z", "RRULE:FREQ=DAILY;COUNT=2", "END:VEVENT",
        "BEGIN:VEVENT", "UID:a", "RECURRENCE-ID:20270105T120000Z", "DTSTART:20270105T180000Z", "DTEND:20270105T190000Z", "END:VEVENT",
      ),
      SP, de, ate,
    );
    expect(r.ocupacoes.map((o) => o.inicio)).toEqual(["2027-01-04T12:00:00.000Z", "2027-01-05T18:00:00.000Z"]);
  });
  it("página de erro não vira agenda vazia", () => {
    expect(() => lerIcal("<html>login</html>", SP, de, ate)).toThrow("calendário");
  });
});
