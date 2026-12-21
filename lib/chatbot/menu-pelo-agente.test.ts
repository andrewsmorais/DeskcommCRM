import { describe, expect, it } from "vitest";

import {
  continuarFluxo,
  inicioParaAcionar,
  inicioPeloAgente,
  inicioQueAtende,
  iniciarFluxo,
  respondeMensagens,
  type ContextoDoTurno,
} from "./motor";
import { PASSOS, saidasDoPasso, type Grafo } from "./passos";
import { problemasDoGrafo } from "./validar";
import { AJUDA_DOS_PASSOS } from "./ajuda-dos-passos";
import { PASSOS_AVANCADOS } from "./passos-avancados";

/**
 * O MENU QUE O AGENTE ABRE (decisão do dono em 20/12/2026), do lado do motor
 * do chatbot: o passo "Iniciar pelo agente de IA" e o "Mostrar como enquete".
 * O exemplo é o da barbearia: profissional → horário.
 */

const no = (id: string, type: string, data: Record<string, unknown> = {}) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data,
});
const liga = (source: string, target: string, sourceHandle: string | null = "proximo") => ({
  id: `${source}-${sourceHandle}-${target}`,
  source,
  target,
  sourceHandle,
});
const ctx = (mensagem: string | null): ContextoDoTurno => ({
  mensagem,
  agora: new Date("2026-12-20T13:30:00Z"),
  fuso: "America/Sao_Paulo",
});

const barbearia: Grafo = {
  nodes: [
    no("ini", "inicio_agente", { quando_usar: "quando o cliente quiser marcar um horário" }),
    no("quem", "pedir_escolher", {
      pergunta: "Com quem você quer cortar?",
      opcoes: ["Vinícius", "Pedro"],
      enquete: true,
    }),
    no("vini", "enviar_mensagem", { texto: "Ótimo, com o Vinícius!" }),
    no("pedro", "enviar_mensagem", { texto: "Ótimo, com o Pedro!" }),
  ],
  edges: [liga("ini", "quem"), liga("quem", "vini", "opcao-0"), liga("quem", "pedro", "opcao-1")],
};

describe("o passo 'Iniciar pelo agente de IA'", () => {
  it("está no catálogo, no grupo Início, sem entrada, com ajuda, e é de todos os planos", () => {
    const meta = PASSOS.find((p) => p.tipo === "inicio_agente");
    expect(meta).toMatchObject({ grupo: "inicio", temEntrada: false, nome: "Iniciar pelo agente de IA" });
    expect(AJUDA_DOS_PASSOS.inicio_agente).toContain("Quando o agente deve abrir");
    expect(PASSOS_AVANCADOS.has("inicio_agente")).toBe(false);
    expect(saidasDoPasso("inicio_agente", {})).toEqual([{ id: "proximo", rotulo: "" }]);
  });

  it("o motor acha o início, e 'Acionar outro fluxo' também consegue começar por ele", () => {
    expect(inicioPeloAgente(barbearia)).toBe("ini");
    expect(inicioParaAcionar(barbearia)).toBe("ini");
  });

  it("começa pelo menu e, com a enquete pedida, as opções vão marcadas para enquete", () => {
    const r = iniciarFluxo(barbearia, "ini", ctx(null));
    expect(r.efeitos).toEqual([
      {
        tipo: "enviar",
        texto: "Com quem você quer cortar?\n\n1. Vinícius\n2. Pedro",
        escolhas: { pergunta: "Com quem você quer cortar?", opcoes: ["Vinícius", "Pedro"], enquete: true },
      },
    ]);
    expect(r.sessao.status).toBe("waiting_input");
  });

  it("o voto chega como o texto da opção e segue pelo caminho dela", () => {
    const parado = iniciarFluxo(barbearia, "ini", ctx(null)).sessao;
    const r = continuarFluxo(barbearia, parado, ctx("Pedro"));
    expect(r.efeitos).toEqual([{ tipo: "enviar", texto: "Ótimo, com o Pedro!" }]);
  });

  it("a validação cobra o 'quando abrir' e a ligação ao primeiro passo", () => {
    expect(problemasDoGrafo(barbearia)).toEqual([]);
    const semTexto: Grafo = {
      ...barbearia,
      nodes: barbearia.nodes.map((n) => (n.id === "ini" ? { ...n, data: { quando_usar: "" } } : n)),
    };
    expect(problemasDoGrafo(semTexto)).toContain(
      'no "Iniciar pelo agente de IA", escreva quando o agente deve abrir este fluxo.',
    );
    const solto: Grafo = { ...barbearia, edges: barbearia.edges.filter((e) => e.source !== "ini") };
    expect(problemasDoGrafo(solto)).toContain('ligue o "Iniciar pelo agente de IA" ao primeiro passo do fluxo.');
  });

  it("dois inícios do agente no mesmo fluxo são recusados (o agente não saberia qual)", () => {
    const dobrado: Grafo = {
      ...barbearia,
      nodes: [...barbearia.nodes, no("ini2", "inicio_agente", { quando_usar: "outra coisa" })],
      edges: [...barbearia.edges, liga("ini2", "quem")],
    };
    expect(problemasDoGrafo(dobrado)).toContain('use um só "Iniciar pelo agente de IA" por fluxo.');
  });
});

describe("'Mostrar como enquete' desligado não muda nada", () => {
  it("o menu de sempre sai sem a marca de enquete", () => {
    const g: Grafo = {
      ...barbearia,
      nodes: barbearia.nodes.map((n) =>
        n.id === "quem" ? { ...n, data: { pergunta: "Com quem?", opcoes: ["Vinícius", "Pedro"] } } : n,
      ),
    };
    const efeito = iniciarFluxo(g, "ini", ctx(null)).efeitos[0];
    expect(efeito).toEqual({
      tipo: "enviar",
      texto: "Com quem?\n\n1. Vinícius\n2. Pedro",
      escolhas: { pergunta: "Com quem?", opcoes: ["Vinícius", "Pedro"] },
    });
  });
});

/**
 * UM CHATBOT SÓ COM OS DOIS INÍCIOS (teste de 21/12/2026): o dono quer que o
 * mesmo desenho sirva ao cliente que chega e ao agente que abre o menu no meio
 * da conversa — assim o plano com 1 chatbot ativo (Essencial) não precisa de 2.
 * A boas-vindas só roda na chegada; quando o agente abre, vai direto ao menu.
 */
describe("um chatbot só com 'Iniciar por um canal' e 'Iniciar pelo agente de IA'", () => {
  const comOsDoisInicios: Grafo = {
    nodes: [
      no("canal", "inicio_canal", {}),
      no("agente", "inicio_agente", { quando_usar: "quando o cliente quiser marcar um horário" }),
      no("oi", "enviar_mensagem", { texto: "Oi! Bem-vindo à barbearia." }),
      no("quem", "pedir_escolher", {
        pergunta: "Com quem você quer cortar?",
        opcoes: ["Vinícius", "Pedro"],
        enquete: true,
      }),
      no("vini", "enviar_mensagem", { texto: "Ótimo, com o Vinícius!" }),
      no("pedro", "enviar_mensagem", { texto: "Ótimo, com o Pedro!" }),
    ],
    edges: [
      liga("canal", "oi"),
      liga("oi", "quem"),
      liga("agente", "quem"),
      liga("quem", "vini", "opcao-0"),
      liga("quem", "pedro", "opcao-1"),
    ],
  };
  const entrada = { channelSessionId: null, mensagem: "oi" };

  it("a validação aceita os dois inícios no mesmo desenho", () => {
    expect(problemasDoGrafo(comOsDoisInicios)).toEqual([]);
    expect(respondeMensagens(comOsDoisInicios)).toBe(true);
    expect(inicioPeloAgente(comOsDoisInicios)).toBe("agente");
  });

  it("quando o cliente chega, vem a boas-vindas e depois o menu", () => {
    const atende = inicioQueAtende(comOsDoisInicios, entrada);
    expect(atende?.id).toBe("canal");
    const r = iniciarFluxo(comOsDoisInicios, atende!.id, ctx("oi"));
    expect(r.efeitos.map((e) => (e.tipo === "enviar" ? e.texto : e.tipo))).toEqual([
      "Oi! Bem-vindo à barbearia.",
      "Com quem você quer cortar?\n\n1. Vinícius\n2. Pedro",
    ]);
    expect(r.sessao.status).toBe("waiting_input");
  });

  it("quando o agente abre, vai direto ao menu, sem repetir a boas-vindas", () => {
    const r = iniciarFluxo(comOsDoisInicios, inicioPeloAgente(comOsDoisInicios)!, ctx(null));
    expect(r.efeitos.map((e) => (e.tipo === "enviar" ? e.texto : e.tipo))).toEqual([
      "Com quem você quer cortar?\n\n1. Vinícius\n2. Pedro",
    ]);
  });

  it("o voto em 'Vinícius' segue pelo mesmo caminho, tenha o menu vindo de um início ou do outro", () => {
    for (const inicio of ["canal", "agente"]) {
      const parado = iniciarFluxo(comOsDoisInicios, inicio, ctx(inicio === "canal" ? "oi" : null)).sessao;
      const r = continuarFluxo(comOsDoisInicios, parado, ctx("Vinícius"));
      expect(r.efeitos).toEqual([{ tipo: "enviar", texto: "Ótimo, com o Vinícius!" }]);
    }
  });

  it("um início por palavra-chave convive com o início do agente", () => {
    const comPalavra: Grafo = {
      ...comOsDoisInicios,
      nodes: comOsDoisInicios.nodes.map((n) =>
        n.id === "canal" ? { ...n, data: { gatilho: "palavra_chave", palavras: ["agendar"] } } : n,
      ),
    };
    expect(problemasDoGrafo(comPalavra)).toEqual([]);
    expect(inicioQueAtende(comPalavra, { channelSessionId: null, mensagem: "quero agendar" })?.id).toBe("canal");
    expect(inicioQueAtende(comPalavra, entrada)).toBeNull();
    expect(inicioPeloAgente(comPalavra)).toBe("agente");
  });
});
