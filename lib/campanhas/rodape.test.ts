import { describe, expect, it } from "vitest";

import { ehPedidoDeOptOut } from "@/lib/opt-out/deteccao";

import { configuracaoDeCampanhasSchema, lerConfiguracao } from "./configuracao";
import { comRodape, PALAVRAS_SUGERIDAS, RODAPE_PADRAO, rodapeTemPalavraDeSaida } from "./rodape";

const LIGADO = { rodape_ligado: true, rodape_texto: RODAPE_PADRAO };

describe("o rodapé de saída das campanhas", () => {
  it("vai no fim, depois de uma linha em branco", () => {
    expect(comRodape("Oi, Ana! Temos novidade.", LIGADO)).toBe(`Oi, Ana! Temos novidade.\n\n${RODAPE_PADRAO}`);
  });

  it("não acumula espaço do fim do texto antes da linha em branco", () => {
    expect(comRodape("Oi!\n\n  ", LIGADO)).toBe(`Oi!\n\n${RODAPE_PADRAO}`);
  });

  it("desligado, o texto sai como foi escrito", () => {
    expect(comRodape("Oi!", { ...LIGADO, rodape_ligado: false })).toBe("Oi!");
  });

  it("não sai duas vezes quando quem escreveu já pôs a frase no texto", () => {
    const corpo = `Oi!\n\npara nao receber mais mensagens, responda sair`;
    expect(comRodape(corpo, LIGADO)).toBe(corpo);
  });

  it("campanha só de arquivo leva o rodapé como legenda", () => {
    expect(comRodape("", LIGADO)).toBe(RODAPE_PADRAO);
  });

  it("a palavra que o rodapé manda responder BLOQUEIA de verdade — a promessa é cumprida", () => {
    // O que importa é o ponta a ponta: a pessoa responde exatamente o que o
    // rodapé pede, e a ingestão grava o bloqueio. Testado contra a regra viva.
    for (const palavra of PALAVRAS_SUGERIDAS) expect(ehPedidoDeOptOut(palavra)).toBe(true);
    expect(ehPedidoDeOptOut("SAIR")).toBe(true);
  });

  it("aceita só texto que pede uma palavra reconhecida", () => {
    expect(rodapeTemPalavraDeSaida(RODAPE_PADRAO)).toBe(true);
    expect(rodapeTemPalavraDeSaida("Não quer mais? Responda Pare.")).toBe(true);
    expect(rodapeTemPalavraDeSaida("Responda TCHAU para não receber")).toBe(false);
    expect(rodapeTemPalavraDeSaida("Responda SAIRR")).toBe(false);
  });
});

describe("o rodapé nos padrões da organização", () => {
  it("nasce ligado com o texto padrão, mesmo para quem já tinha padrões gravados", () => {
    expect(lerConfiguracao({})).toMatchObject({ rodape_ligado: true, rodape_texto: RODAPE_PADRAO });
    expect(lerConfiguracao({ campanhas: { atribuicao_horas: 48 } })).toMatchObject({
      atribuicao_horas: 48,
      rodape_ligado: true,
      rodape_texto: RODAPE_PADRAO,
    });
  });

  it("recusa gravar um rodapé que manda responder palavra que não bloqueia", () => {
    expect(configuracaoDeCampanhasSchema.safeParse({ rodape_texto: "Responda STOP" }).success).toBe(true);
    const ruim = configuracaoDeCampanhasSchema.safeParse({ rodape_texto: "Responda TCHAU para não receber" });
    expect(ruim.success).toBe(false);
  });

  it("recusa rodapé vazio e rodapé longo demais", () => {
    expect(configuracaoDeCampanhasSchema.safeParse({ rodape_texto: "   " }).success).toBe(false);
    expect(configuracaoDeCampanhasSchema.safeParse({ rodape_texto: `SAIR ${"x".repeat(200)}` }).success).toBe(false);
  });
});
