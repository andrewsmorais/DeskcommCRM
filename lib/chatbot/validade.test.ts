import { describe, expect, it } from "vitest";

import {
  destinoDaMensagem,
  VALIDADE_DA_PERGUNTA_HORAS,
  VALIDADE_ESTENDIDA_HORAS,
  type FatosDaEspera,
} from "./validade";

const agora = new Date("2026-12-30T15:00:00Z");
const ha = (min: number) => new Date(agora.getTime() - min * 60_000);
const espera = (p: Partial<FatosDaEspera> = {}): FatosDaEspera => ({
  status: "waiting_input",
  passo: "pedir_digitar",
  manual: false,
  atendimentoNovo: false,
  horas: 0.1,
  temPrazo: false,
  responde: false,
  pessoaFalouEm: null,
  antesDaPergunta: false,
  agora,
  ...p,
});
const destino = (p: Partial<FatosDaEspera> = {}) => destinoDaMensagem(espera(p));

describe("a mensagem que chegou ainda é para a sessão que espera?", () => {
  it("o caso comum segue: pergunta recente, ninguém no meio", () => {
    expect(destino()).toBe("seguir");
  });

  it("pessoa da equipe falou depois da pergunta: o chatbot sai, mesmo passada a hora", () => {
    expect(destino({ pessoaFalouEm: ha(2) })).toBe("sair");
    expect(destino({ pessoaFalouEm: ha(180) })).toBe("sair");
  });

  it("fluxo que o ATENDENTE iniciou continua, mesmo ele escrevendo na conversa", () => {
    expect(destino({ manual: true, pessoaFalouEm: ha(2) })).toBe("seguir");
  });

  it("'Aguardar' não vence nem cai: só dá a vez enquanto a pessoa conversa", () => {
    const aguardar = { status: "waiting_timer", passo: "aguardar_ate" } as const;
    expect(destino({ ...aguardar, horas: 24 * 90, atendimentoNovo: true })).toBe("seguir");
    expect(destino({ ...aguardar, pessoaFalouEm: ha(5) })).toBe("dar_a_vez");
    expect(destino({ ...aguardar, pessoaFalouEm: ha(61) })).toBe("seguir");
  });

  it("pergunta sem prazo vence em um dia; com prazo, quem decide é o relógio", () => {
    expect(destino({ horas: VALIDADE_DA_PERGUNTA_HORAS - 1 })).toBe("seguir");
    expect(destino({ horas: VALIDADE_DA_PERGUNTA_HORAS + 1 })).toBe("recomecar");
    expect(destino({ horas: VALIDADE_DA_PERGUNTA_HORAS + 1, temPrazo: true })).toBe("seguir");
  });

  it("conversa encerrada e reaberta: recomeça — a não ser que a mensagem responda", () => {
    expect(destino({ atendimentoNovo: true })).toBe("recomecar");
    expect(destino({ atendimentoNovo: true, passo: "pedir_escolher", responde: true })).toBe("seguir");
  });

  it("pesquisa de satisfação vale depois de a conversa fechar, e por dias", () => {
    for (const passo of ["pedir_avaliacao", "pedir_feedback"]) {
      expect(destino({ passo, atendimentoNovo: true, horas: 72 })).toBe("seguir");
      expect(destino({ passo, horas: VALIDADE_ESTENDIDA_HORAS + 1 })).toBe("recomecar");
    }
  });

  it("mensagem mandada antes de a pergunta sair não é resposta dela", () => {
    expect(destino({ antesDaPergunta: true })).toBe("ignorar");
  });

  it("passo apagado do desenho: a mensagem não fica presa num fluxo que não existe mais", () => {
    expect(destino({ passo: null })).toBe("sair");
  });
});
