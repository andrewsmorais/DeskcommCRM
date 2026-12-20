import { describe, expect, it } from "vitest";

import { continuarFluxo, inicioParaAcionar, inicioPeloAgente, iniciarFluxo, type ContextoDoTurno } from "./motor";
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
