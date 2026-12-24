import { describe, expect, it } from "vitest";

import { codigoDoBotao, numeroParaLink } from "./botao-whatsapp";

describe("botão de WhatsApp para a loja", () => {
  it("completa o 55 quando vem só DDD e número", () => {
    expect(numeroParaLink("(11) 98888-7777")).toBe("5511988887777");
    expect(numeroParaLink("+55 11 98888-7777")).toBe("5511988887777");
    expect(numeroParaLink("123")).toBeNull();
  });

  it("monta o link com a mensagem e não deixa o texto virar HTML", () => {
    const codigo = codigoDoBotao({
      numero: "11988887777",
      texto: '<script>"x"',
      mensagem: "Oi, tudo bem?",
    });
    expect(codigo).toContain("https://wa.me/5511988887777?text=Oi%2C%20tudo%20bem%3F");
    expect(codigo).not.toContain("<script>");
  });

  it("sem número válido não há código", () => {
    expect(codigoDoBotao({ numero: "", texto: "", mensagem: "" })).toBeNull();
  });
});
