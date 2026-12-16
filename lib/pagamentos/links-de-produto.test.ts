import { describe, expect, it } from "vitest";

import { linkDaPlataforma } from "./links-de-produto";

describe("linkDaPlataforma — o agente só manda link do checkout da plataforma", () => {
  it("aceita o checkout de cada plataforma", () => {
    expect(linkDaPlataforma("kiwify", "https://pay.kiwify.com.br/abc")).toBe("https://pay.kiwify.com.br/abc");
    expect(linkDaPlataforma("cakto", "https://pay.cakto.com.br/B8BcHrY")).toBe("https://pay.cakto.com.br/B8BcHrY");
    expect(linkDaPlataforma("hotmart", "https://pay.hotmart.com/X123?off=a")).toBe("https://pay.hotmart.com/X123?off=a");
    expect(linkDaPlataforma("kirvano", "https://pay.kirvano.com/abc")).toBe("https://pay.kirvano.com/abc");
  });

  it("recusa link de outro domínio, de outra plataforma, sem https ou com usuário embutido", () => {
    expect(linkDaPlataforma("kiwify", "https://golpe.exemplo.com/abc")).toBeNull();
    expect(linkDaPlataforma("kiwify", "https://pay.cakto.com.br/abc")).toBeNull();
    expect(linkDaPlataforma("hotmart", "http://pay.hotmart.com/X")).toBeNull();
    expect(linkDaPlataforma("hotmart", "https://hotmart.com.golpe.io/X")).toBeNull();
    expect(linkDaPlataforma("cakto", "https://pay.cakto.com.br@golpe.io/x")).toBeNull();
    expect(linkDaPlataforma("cakto", "não é link")).toBeNull();
  });
});
