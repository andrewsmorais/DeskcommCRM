import { describe, expect, it } from "vitest";
import {
  aplicarNasInstrucoes,
  ESCOLHAS_PADRAO,
  lerTrecho,
  linkValido,
  MARCA_DE_FIM,
  MARCA_DE_INICIO,
  montarTrecho,
} from "./jeito-de-conversar";

const comLink = {
  ...ESCOLHAS_PADRAO,
  tom: "persuasivo" as const,
  emoji: "nenhum" as const,
  tamanho: "medias" as const,
  link: "https://pay.exemplo.com/plano-mensal",
  oQueELink: "pagamento do plano",
  momento: "preco" as const,
};

describe("o quadro escreve nas instruções", () => {
  it("o trecho tem as marcas, as regras escolhidas e o link", () => {
    const t = montarTrecho(comLink);
    expect(t.startsWith(MARCA_DE_INICIO)).toBe(true);
    expect(t.endsWith(MARCA_DE_FIM)).toBe(true);
    expect(t).toContain("Venda com confiança");
    expect(t).toContain("Não use emojis.");
    expect(t).toContain("- Link (pagamento do plano): https://pay.exemplo.com/plano-mensal");
    expect(t).toContain("informe o valor e envie o link na mesma resposta");
  });

  it("sem link, proíbe inventar link", () => {
    const t = montarTrecho(ESCOLHAS_PADRAO);
    expect(t).toContain("Não invente links");
    expect(t).not.toContain("- Link");
  });

  it("link que não é endereço web não entra", () => {
    expect(linkValido("javascript:alert(1)")).toBe(false);
    expect(linkValido("pague aqui")).toBe(false);
    expect(linkValido("https://ok.com/a b")).toBe(false);
    expect(montarTrecho({ ...comLink, link: "javascript:alert(1)" })).not.toContain("javascript:");
  });
});

describe("lê de volta e troca só o trecho", () => {
  it("o que foi escrito volta igual", () => {
    expect(lerTrecho(aplicarNasInstrucoes("Você atende a Loja X.", comLink))).toEqual(comLink);
  });

  it("instruções sem o trecho: nada a ler, e o trecho entra no fim", () => {
    expect(lerTrecho("Você atende a Loja X.")).toBeNull();
    const nova = aplicarNasInstrucoes("Você atende a Loja X.\n", ESCOLHAS_PADRAO);
    expect(nova.startsWith("Você atende a Loja X.\n\n" + MARCA_DE_INICIO)).toBe(true);
  });

  it("reaplicar troca o trecho e preserva o que está antes e depois", () => {
    const uma = aplicarNasInstrucoes("Antes.", ESCOLHAS_PADRAO) + "\n\nDepois.";
    const duas = aplicarNasInstrucoes(uma, comLink);
    expect(duas.startsWith("Antes.\n\n")).toBe(true);
    expect(duas.endsWith("\n\nDepois.")).toBe(true);
    expect(duas.split(MARCA_DE_INICIO)).toHaveLength(2);
    expect(lerTrecho(duas)).toEqual(comLink);
  });

  it("resumo editado à mão volta ao padrão no que não reconhece", () => {
    const mexido = montarTrecho(ESCOLHAS_PADRAO).replace("tom=amigavel", "tom=bravo");
    expect(lerTrecho(mexido)?.tom).toBe("amigavel");
  });
});
