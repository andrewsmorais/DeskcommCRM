import { describe, expect, it } from "vitest";

import { PERGUNTA_PADRAO_DA_ENQUETE, planoDaEnquete } from "./enquete";

/**
 * Quando as escolhas do chatbot saem como ENQUETE no número por QR Code, e
 * quando caem no texto numerado (plano B). A regra que mais importa: as opções
 * vão INTEIRAS, porque o voto volta com o texto da opção e o chatbot reconhece
 * opção pelo texto.
 */
describe("planoDaEnquete", () => {
  const base = { pergunta: "Com quem você quer cortar?", opcoes: ["Vinícius", "Pedro", "Léo"] };

  it("sem o pedido de enquete, vai o texto numerado de sempre", () => {
    expect(planoDaEnquete(base)).toBeNull();
    expect(planoDaEnquete({ ...base, enquete: false })).toBeNull();
    expect(planoDaEnquete(null)).toBeNull();
  });

  it("com o pedido, vira enquete com a pergunta e as opções inteiras", () => {
    expect(planoDaEnquete({ ...base, enquete: true })).toEqual({
      pergunta: "Com quem você quer cortar?",
      opcoes: ["Vinícius", "Pedro", "Léo"],
    });
  });

  it("pergunta vazia ganha a pergunta padrão (a enquete exige uma)", () => {
    expect(planoDaEnquete({ ...base, pergunta: "  ", enquete: true })?.pergunta).toBe(PERGUNTA_PADRAO_DA_ENQUETE);
  });

  it("uma opção só não forma enquete", () => {
    expect(planoDaEnquete({ pergunta: "Confirma?", opcoes: ["Sim"], enquete: true })).toBeNull();
  });

  it("opção repetida (sem olhar maiúsculas) cai no texto: o voto não diria qual foi", () => {
    expect(planoDaEnquete({ pergunta: "?", opcoes: ["Corte", "corte"], enquete: true })).toBeNull();
  });

  it("pergunta longa não é cortada: vai em texto", () => {
    expect(planoDaEnquete({ pergunta: "x".repeat(256), opcoes: ["A", "B"], enquete: true })).toBeNull();
    expect(planoDaEnquete({ pergunta: "x".repeat(255), opcoes: ["A", "B"], enquete: true })).not.toBeNull();
  });
});
