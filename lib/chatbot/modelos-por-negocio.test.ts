import { describe, expect, it } from "vitest";

import { IDEIAS_DE_BOT, MODELOS_POR_NEGOCIO, montarIdeia, passosDaIdeia } from "./ideias";
import {
  continuarFluxo,
  inicioPeloAgente,
  inicioQueAtende,
  iniciarFluxo,
  type ContextoDoTurno,
} from "./motor";
import type { Grafo } from "./passos";
import { PASSOS_AVANCADOS } from "./passos-avancados";
import { problemasDoGrafo } from "./validar";

/**
 * MODELOS POR TIPO DE NEGÓCIO (passo 3, 21/12/2026): barbearia, manicure,
 * clínica, farmácia e imobiliária. Cada um tem os DOIS inícios no mesmo desenho
 * e usa só passos de todos os planos.
 */

const IDS = [
  "barbearia",
  "manicure",
  "clinica",
  "cabeleireira",
  "dentista",
  "petshop",
  "estetica",
  "tatuagem",
  "farmacia",
  "imobiliaria",
] as const;

let n = 0;
const montar = (id: string): Grafo =>
  montarIdeia(
    IDEIAS_DE_BOT.find((i) => i.id === id)!,
    () => `id-${++n}`,
  );
const ctx = (mensagem: string | null): ContextoDoTurno => ({
  mensagem,
  agora: new Date("2026-12-21T13:30:00Z"),
  fuso: "America/Sao_Paulo",
});
const textos = (efeitos: Array<{ tipo: string; texto?: string }>) =>
  efeitos.filter((e) => e.tipo === "enviar").map((e) => e.texto ?? "");

/** Entra pelo início indicado e responde em ordem; devolve o que o contato viu e o último turno. */
function conversar(g: Grafo, inicio: "canal" | "agente", respostas: string[]) {
  const id =
    inicio === "canal"
      ? inicioQueAtende(g, { channelSessionId: null, mensagem: "oi" })!.id
      : inicioPeloAgente(g)!;
  let r = iniciarFluxo(g, id, ctx(inicio === "canal" ? "oi" : null));
  const vistas = [...textos(r.efeitos)];
  const efeitos = [...r.efeitos];
  for (const resposta of respostas) {
    r = continuarFluxo(g, r.sessao, ctx(resposta));
    vistas.push(...textos(r.efeitos));
    efeitos.push(...r.efeitos);
  }
  return { vistas, efeitos, sessao: r.sessao };
}

describe("modelos por tipo de negócio", () => {
  it("a lista de modelos e a dos testes são a mesma (modelo novo sem teste reprova aqui)", () => {
    expect(MODELOS_POR_NEGOCIO.map((m) => m.id).sort()).toEqual([...IDS].sort());
  });

  it("os dez existem na lista de ideias", () => {
    const ids = IDEIAS_DE_BOT.map((i) => i.id);
    for (const id of IDS) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(IDS)("%s: tem os dois inícios, passa na validação e é de todos os planos", (id) => {
    const g = montar(id);
    expect(problemasDoGrafo(g)).toEqual([]);
    expect(g.nodes.some((x) => x.type === "inicio_canal")).toBe(true);
    expect(g.nodes.some((x) => x.type === "inicio_agente")).toBe(true);
    const ideia = IDEIAS_DE_BOT.find((i) => i.id === id)!;
    expect(passosDaIdeia(ideia).filter((p) => PASSOS_AVANCADOS.has(p))).toEqual([]);
  });

  it.each(IDS)("%s: cliente que chega vê boas-vindas e menu; o agente abre só o menu", (id) => {
    const g = montar(id);
    const chegada = conversar(g, "canal", []);
    const aberto = conversar(g, "agente", []);
    expect(chegada.vistas.length).toBe(2);
    expect(aberto.vistas).toEqual([chegada.vistas[1]]);
    const menu = chegada.efeitos.find(
      (e) => e.tipo === "enviar" && "escolhas" in e && e.escolhas?.enquete,
    );
    expect(menu).toBeTruthy();
  });

  it.each([
    ["barbearia", ["Profissional 1", "Corte", "sábado às 10h"]],
    ["manicure", ["Profissional 2", "Mão e pé", "sexta à tarde"]],
    ["clinica", ["Especialidade 1", "Retorno", "terça de manhã"]],
    ["cabeleireira", ["Profissional 1", "Coloração", "sexta às 15h"]],
    ["dentista", ["Urgência (dor)", "Primeira consulta", "hoje à tarde"]],
    ["estetica", ["Profissional 2", "Massagem", "sábado de manhã"]],
  ] as const)("%s: do menu até passar para a equipe, pelos dois inícios", (id, respostas) => {
    for (const inicio of ["canal", "agente"] as const) {
      const r = conversar(montar(id), inicio, [...respostas]);
      expect(r.vistas.at(-1)).toBe("Anotado! Já vou confirmar o seu horário com a equipe.");
      expect(r.efeitos.some((e) => e.tipo === "transferir_equipe")).toBe(true);
      expect(r.sessao.dados).toMatchObject({ dia_horario: respostas[2] });
    }
  });

  it.each([
    ["petshop", ["Banho e tosa", "Pequeno", "Thor, golden", "sábado às 9h"], "pet", "Thor, golden"],
    [
      "tatuagem",
      ["Tatuador 1", "Tatuagem nova", "Leão no braço, médio", "domingo"],
      "ideia_da_arte",
      "Leão no braço, médio",
    ],
  ] as const)(
    "%s: pergunta o dado extra antes do horário, pelos dois inícios",
    (id, respostas, variavel, valor) => {
      for (const inicio of ["canal", "agente"] as const) {
        const r = conversar(montar(id), inicio, [...respostas]);
        expect(r.sessao.dados).toMatchObject({ [variavel]: valor, dia_horario: respostas[3] });
        expect(r.efeitos.some((e) => e.tipo === "transferir_equipe")).toBe(true);
      }
    },
  );

  it("farmácia: entrega pede o pedido e o endereço; o farmacêutico vai direto à equipe", () => {
    for (const inicio of ["canal", "agente"] as const) {
      const entrega = conversar(montar("farmacia"), inicio, [
        "Pedir entrega",
        "2 caixas de soro",
        "Rua A, 10, Centro",
      ]);
      expect(entrega.sessao.dados).toMatchObject({
        pedido: "2 caixas de soro",
        endereco: "Rua A, 10, Centro",
      });
      expect(entrega.efeitos.some((e) => e.tipo === "transferir_equipe")).toBe(true);
      const farmaceutico = conversar(montar("farmacia"), inicio, ["Falar com o farmacêutico"]);
      expect(farmaceutico.efeitos.some((e) => e.tipo === "transferir_equipe")).toBe(true);
    }
  });

  it("imobiliária: comprar e alugar perguntam região e valor; anunciar pergunta o imóvel", () => {
    for (const inicio of ["canal", "agente"] as const) {
      for (const opcao of ["Comprar um imóvel", "Alugar um imóvel"]) {
        const r = conversar(montar("imobiliaria"), inicio, [opcao, "Centro", "R$ 2.500 por mês"]);
        expect(r.sessao.dados).toMatchObject({
          regiao: "Centro",
          valor_desejado: "R$ 2.500 por mês",
        });
        expect(r.efeitos.some((e) => e.tipo === "transferir_equipe")).toBe(true);
      }
      const anuncio = conversar(montar("imobiliaria"), inicio, [
        "Anunciar o meu imóvel",
        "Casa, Jardim, 3 quartos",
      ]);
      expect(anuncio.sessao.dados).toMatchObject({ imovel: "Casa, Jardim, 3 quartos" });
      expect(anuncio.efeitos.some((e) => e.tipo === "transferir_equipe")).toBe(true);
    }
  });
});
