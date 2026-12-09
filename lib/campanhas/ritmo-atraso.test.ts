import { describe, expect, it } from "vitest";

import { esperaExigida, podeMandarAgora, sorteioEstavel, type RitmoDaCampanha } from "./ritmo";
import { ritmoCoerente } from "./schemas";

const FUSO = "America/Sao_Paulo";
const DEZ_DA_MANHA = new Date("2026-09-18T13:00:00.000Z");

const BASE: RitmoDaCampanha = {
  intervaloSegundos: null,
  janelaInicioHora: null,
  janelaFimHora: null,
  tetoDiario: null,
  tetoHorario: null,
};

describe("sorteioEstavel", () => {
  it("fica sempre dentro do intervalo e repete para a mesma semente", () => {
    for (let semente = 0; semente < 2000; semente += 7) {
      const v = sorteioEstavel(17, 35, semente);
      expect(v).toBeGreaterThanOrEqual(17);
      expect(v).toBeLessThanOrEqual(35);
      expect(sorteioEstavel(17, 35, semente)).toBe(v);
    }
  });

  it("espalha: sementes diferentes não dão sempre o mesmo número", () => {
    const vistos = new Set<number>();
    for (let s = 1_765_000_000; s < 1_765_000_000 + 200; s++) vistos.add(sorteioEstavel(17, 35, s));
    expect(vistos.size).toBeGreaterThan(10);
  });

  it("máximo igual ou menor que o mínimo devolve o mínimo", () => {
    expect(sorteioEstavel(20, 20, 123)).toBe(20);
    expect(sorteioEstavel(20, 5, 123)).toBe(20);
  });
});

describe("esperaExigida", () => {
  const ultimo = new Date(DEZ_DA_MANHA.getTime() - 60_000);

  it("sem intervalo nem pausa, não exige espera", () => {
    expect(esperaExigida(BASE, { ultimoEnvio: ultimo, enviadasHoje: 3, enviadasNaUltimaHora: 3 })).toBeNull();
  });

  it("intervalo fixo continua fixo quando não há máximo", () => {
    expect(
      esperaExigida(
        { ...BASE, intervaloSegundos: 30 },
        { ultimoEnvio: ultimo, enviadasHoje: 3, enviadasNaUltimaHora: 3 },
      ),
    ).toBe(30);
  });

  it("com máximo, a espera cai entre 17 e 35", () => {
    const e = esperaExigida(
      { ...BASE, intervaloSegundos: 17, intervaloMaxSegundos: 35 },
      { ultimoEnvio: ultimo, enviadasHoje: 3, enviadasNaUltimaHora: 3 },
    );
    expect(e).not.toBeNull();
    expect(e!).toBeGreaterThanOrEqual(17);
    expect(e!).toBeLessThanOrEqual(35);
  });

  it("a cada 10 mensagens, a próxima espera a pausa de 120 a 140", () => {
    const ritmo = {
      ...BASE,
      intervaloSegundos: 17,
      intervaloMaxSegundos: 35,
      pausaACada: 10,
      pausaMinSegundos: 120,
      pausaMaxSegundos: 140,
    };
    const naPausa = esperaExigida(ritmo, { ultimoEnvio: ultimo, enviadasHoje: 10, enviadasNaUltimaHora: 10 });
    expect(naPausa!).toBeGreaterThanOrEqual(120);
    expect(naPausa!).toBeLessThanOrEqual(140);

    const foraDaPausa = esperaExigida(ritmo, { ultimoEnvio: ultimo, enviadasHoje: 11, enviadasNaUltimaHora: 11 });
    expect(foraDaPausa!).toBeLessThanOrEqual(35);
  });

  it("a pausa vale mesmo sem intervalo configurado", () => {
    const e = esperaExigida(
      { ...BASE, pausaACada: 5, pausaMinSegundos: 60, pausaMaxSegundos: 60 },
      { ultimoEnvio: ultimo, enviadasHoje: 5, enviadasNaUltimaHora: 5 },
    );
    expect(e).toBe(60);
  });
});

describe("podeMandarAgora com pausa", () => {
  it("segura a 11ª mensagem até a pausa terminar", () => {
    const ritmo = { ...BASE, pausaACada: 10, pausaMinSegundos: 120, pausaMaxSegundos: 120 };
    const ha60s = new Date(DEZ_DA_MANHA.getTime() - 60_000);
    const r = podeMandarAgora(
      ritmo,
      { ultimoEnvio: ha60s, enviadasHoje: 10, enviadasNaUltimaHora: 10 },
      DEZ_DA_MANHA,
      FUSO,
    );
    expect(r.pode).toBe(false);
    if (!r.pode) expect(r.motivo).toBe("intervalo");

    const ha130s = new Date(DEZ_DA_MANHA.getTime() - 130_000);
    expect(
      podeMandarAgora(ritmo, { ultimoEnvio: ha130s, enviadasHoje: 10, enviadasNaUltimaHora: 10 }, DEZ_DA_MANHA, FUSO),
    ).toEqual({ pode: true });
  });
});

describe("ritmoCoerente", () => {
  it("aceita o exemplo da tela", () => {
    expect(
      ritmoCoerente({
        intervalo_segundos: 17,
        intervalo_max_segundos: 35,
        pausa_a_cada: 10,
        pausa_min_segundos: 120,
        pausa_max_segundos: 140,
      }),
    ).toBeNull();
  });

  it("recusa máximo sem mínimo, máximo menor e pausa pela metade", () => {
    expect(ritmoCoerente({ intervalo_max_segundos: 35 })).not.toBeNull();
    expect(ritmoCoerente({ intervalo_segundos: 40, intervalo_max_segundos: 35 })).not.toBeNull();
    expect(ritmoCoerente({ pausa_a_cada: 10, pausa_min_segundos: 120 })).not.toBeNull();
    expect(
      ritmoCoerente({ pausa_a_cada: 10, pausa_min_segundos: 140, pausa_max_segundos: 120 }),
    ).not.toBeNull();
  });
});

describe("horário por dia da semana (0583)", () => {
  // 18/09/2026 é sexta-feira; 10h em São Paulo.
  const SEXTA_10H = DEZ_DA_MANHA;
  const SABADO_10H = new Date("2026-09-19T13:00:00.000Z");
  const PARADO = { ultimoEnvio: null, enviadasHoje: 0, enviadasNaUltimaHora: 0 };

  it("dia marcado como 'não envia' fica de fora, mesmo dentro da janela geral", () => {
    const r = podeMandarAgora(
      { ...BASE, janelaInicioHora: 8, janelaFimHora: 18, janelaPorDia: { "6": null } },
      PARADO,
      SABADO_10H,
      FUSO,
    );
    expect(r.pode).toBe(false);
    if (!r.pode) expect(r.motivo).toBe("fora_da_janela");
    // A sexta não tem chave: segue a janela geral.
    expect(
      podeMandarAgora({ ...BASE, janelaInicioHora: 8, janelaFimHora: 18, janelaPorDia: { "6": null } }, PARADO, SEXTA_10H, FUSO),
    ).toEqual({ pode: true });
  });

  it("horário próprio do dia vence o geral", () => {
    const ritmo = { ...BASE, janelaInicioHora: 8, janelaFimHora: 18, janelaPorDia: { "5": { inicio: 11, fim: 12 } } };
    expect(podeMandarAgora(ritmo, PARADO, SEXTA_10H, FUSO).pode).toBe(false);
    const sexta11h = new Date("2026-09-18T14:30:00.000Z");
    expect(podeMandarAgora(ritmo, PARADO, sexta11h, FUSO)).toEqual({ pode: true });
  });

  it("o dia é o do FUSO do número, não o do servidor", () => {
    // 01h UTC de sábado ainda é sexta 22h em São Paulo.
    const sextaNoiteSP = new Date("2026-09-19T01:00:00.000Z");
    const ritmo = { ...BASE, janelaPorDia: { "6": null, "5": { inicio: 20, fim: 23 } } };
    expect(podeMandarAgora(ritmo, PARADO, sextaNoiteSP, FUSO)).toEqual({ pode: true });
  });
});
