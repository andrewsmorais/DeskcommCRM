/** Os defeitos da auditoria run-11 (30/12/2026) que moram no motor, no validador, no "Testar" e no WebHook. */
import { describe, expect, it } from "vitest";

import { IDEIAS_DE_BOT, MODELOS_POR_NEGOCIO, montarIdeia } from "./ideias";
import {
  continuarAposAcao,
  continuarAposMarcar,
  continuarAposWebhook,
  continuarComHorarios,
  continuarFluxo,
  iniciarFluxo,
  opcaoEscolhida,
  RETOMADAS_SEM_RESPOSTA_MAX,
  respondeAPergunta,
  retomarFluxo,
  type ResultadoDoTurno,
} from "./motor";
import type { Grafo } from "./passos";
import { comecarPorAutomacao, comecarTeste, enviarNoTeste } from "./simulador";
import { avisosDoGrafo, problemasDoGrafo } from "./validar";
import { chamarWebhookDoChatbot, mudaOCaminho } from "./webhook";
import { lerConfig } from "./passos";

const no = (id: string, type: string, data: Record<string, unknown> = {}) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data,
});
const liga = (s: string, t: string, h = "proximo") => ({ id: `${s}-${h}-${t}`, source: s, target: t, sourceHandle: h });
const ctx = (mensagem: string | null, agora = new Date("2026-12-29T13:30:00Z")) => ({
  mensagem,
  agora,
  fuso: "America/Sao_Paulo",
});
const enviados = (r: ResultadoDoTurno) => r.efeitos.filter((e) => e.tipo === "enviar").length;

describe("CB-7 — a resposta do menu", () => {
  const servicos = ["Corte", "Barba", "Corte e barba"];

  it.each(["1", "1.", "1)", "(1)", "*1*", "1,", "01", "1️⃣", "opção 1", "opcao1", "número 1", "nº 1", "1 - Corte", "1. Corte", "1 corte", "corte", "CORTE!", "Corte 💈"])(
    "%s escolhe a primeira",
    (r) => expect(opcaoEscolhida(r, servicos)).toBe(0),
  );

  it.each(["", "💈", "0", "4", "não", "1 e 2", "1 barba", "quero 2 cortes", "quanto custa o corte?", "tenho 1 filho", "às 14:00", "não quero corte"])(
    "%j não vira opção por engano",
    (r) => expect(opcaoEscolhida(r, servicos)).toBeNull(),
  );

  it("o texto exato vence a posição: opção que é número (e o toque na enquete)", () => {
    expect(opcaoEscolhida("2", ["2", "3", "4"])).toBe(0);
    expect(opcaoEscolhida("10", ["10", "20", "30"])).toBe(0);
    expect(opcaoEscolhida("1", ["10", "20", "30"])).toBe(0);
  });

  it("duas opções iguais sem a pontuação: não chuta", () => {
    expect(opcaoEscolhida("5 anos", ["+5 anos", "-5 anos"])).toBeNull();
    expect(opcaoEscolhida("+5 anos", ["-5 anos", "+5 anos"])).toBe(1);
  });
});

describe("CB-3 — lembrete a quem não responde tem fim", () => {
  const grafo = {
    nodes: [
      no("i", "inicio_canal"),
      no("m", "pedir_escolher", { pergunta: "O que precisa?", opcoes: ["A", "B"], prazo_minutos: 5 }),
      no("l", "enviar_mensagem", { texto: "Ainda está aí?" }),
      no("t", "transferir_equipe"),
    ],
    edges: [
      liga("i", "m"),
      liga("m", "l", "sem_resposta"),
      liga("l", "m"),
      liga("m", "t", "opcao-0"),
      liga("m", "t", "opcao-1"),
      liga("m", "t", "invalida"),
    ],
  } as Grafo;

  function ateParar(r: ResultadoDoTurno, g: Grafo) {
    let retomadas = 0;
    let mandou = 0;
    while (r.sessao.retomar_em && retomadas < 50) {
      r = retomarFluxo(g, r.sessao, ctx(null, new Date(r.sessao.retomar_em)));
      if (enviados(r) > 0) mandou += 1;
      retomadas += 1;
    }
    return { r, mandou };
  }

  it(`escreve ${RETOMADAS_SEM_RESPOSTA_MAX} vezes, avisa a equipe e a pergunta segue valendo, calada`, () => {
    const { r, mandou } = ateParar(iniciarFluxo(grafo, "i", ctx("oi")), grafo);
    expect(mandou).toBe(RETOMADAS_SEM_RESPOSTA_MAX);
    expect(r.efeitos).toEqual([{ tipo: "nota", texto: expect.stringContaining("parou de escrever") }]);
    expect(r.sessao).toMatchObject({ status: "waiting_input", no_atual: "m", retomar_em: null });
    // O cliente voltou horas depois e escolheu: o fluxo continua.
    expect(continuarFluxo(grafo, r.sessao, ctx("1")).sessao.status).toBe("transferred");
  });

  it("qualquer resposta do contato recomeça a conta", () => {
    let r = iniciarFluxo(grafo, "i", ctx("oi"));
    for (let i = 0; i < RETOMADAS_SEM_RESPOSTA_MAX; i++) r = retomarFluxo(grafo, r.sessao, ctx(null));
    r = continuarFluxo(grafo, r.sessao, ctx("oi?")); // inválida: pergunta de novo
    expect(ateParar(r, grafo).mandou).toBe(RETOMADAS_SEM_RESPOSTA_MAX);
  });

  it("mensagem → Aguardar → a mesma mensagem também para", () => {
    const g = {
      nodes: [no("i", "inicio_canal"), no("d", "enviar_mensagem", { texto: "Promoção!" }), no("a", "aguardar_intervalo", { quantidade: 1, unidade: "dias" })],
      edges: [liga("i", "d"), liga("d", "a"), liga("a", "d")],
    } as Grafo;
    const { r, mandou } = ateParar(iniciarFluxo(g, "i", ctx("oi")), g);
    expect(mandou).toBe(RETOMADAS_SEM_RESPOSTA_MAX);
    expect(r.sessao.status).toBe("completed");
  });

  it("consultar um sistema a cada hora, sem escrever ao contato, não tem teto", () => {
    const g = {
      nodes: [no("i", "inicio_canal"), no("oi", "enviar_mensagem", { texto: "Vou acompanhar." }), no("a", "aguardar_intervalo", { quantidade: 1, unidade: "horas" }), no("w", "webhook", { url: "https://a.b/c" })],
      edges: [liga("i", "oi"), liga("oi", "a"), liga("a", "w"), liga("w", "a", "falha")],
    } as Grafo;
    let r = iniciarFluxo(g, "i", ctx("oi"));
    for (let i = 0; i < 20; i++) {
      r = retomarFluxo(g, r.sessao, ctx(null));
      expect(r.pendente?.tipo).toBe("webhook");
      r = continuarAposWebhook(g, r.sessao, { ok: false, status: 500, corpo: null }, ctx(null));
      expect(r.sessao.status).toBe("waiting_timer");
    }
  });

  it("lembretes diferentes em sequência, sem voltar, saem todos", () => {
    const passos = ["p1", "p2", "p3", "p4", "p5"];
    const g = {
      nodes: [no("i", "inicio_canal"), ...passos.map((p) => no(p, "pedir_digitar", { pergunta: p, prazo_minutos: 5 }))],
      edges: [liga("i", "p1"), ...passos.slice(1).map((p, i) => liga(passos[i]!, p, "sem_resposta"))],
    } as Grafo;
    expect(ateParar(iniciarFluxo(g, "i", ctx("oi")), g).mandou).toBe(4);
  });
});

describe("CB-2 — a resposta atrasada que se reconhece", () => {
  const g = {
    nodes: [
      no("m", "pedir_escolher", { pergunta: "?", opcoes: ["Sim", "Não"] }),
      no("e", "pedir_digitar", { pergunta: "?", formato: "email" }),
      no("q", "pedir_digitar", { pergunta: "?" }),
    ],
    edges: [],
  } as Grafo;
  const responde = (n: string, m: string) => respondeAPergunta(g, { no_atual: n, dados: {} }, m);

  it("opção e formato provam; texto livre não prova nada", () => {
    expect(responde("m", "1")).toBe(true);
    expect(responde("m", "Oi, bom dia!")).toBe(false);
    expect(responde("e", "ana@email.com")).toBe(true);
    expect(responde("e", "Oi, bom dia!")).toBe(false);
    expect(responde("q", "Oi, bom dia!")).toBe(false);
  });
});

describe("CB-3 e CB-9 — avisos ao ligar (não impedem)", () => {
  it("lembrete que volta à pergunta, círculo sem pausa e opção sem ligação", () => {
    const lembrete = {
      nodes: [no("i", "inicio_canal"), no("m", "pedir_escolher", { pergunta: "?", opcoes: ["Vendas", "Suporte"], prazo_minutos: 5 }), no("l", "enviar_mensagem", { texto: "Oi?" })],
      edges: [liga("i", "m"), liga("m", "l", "sem_resposta"), liga("l", "m"), liga("m", "l", "opcao-0"), liga("m", "l", "invalida")],
    } as Grafo;
    expect(problemasDoGrafo(lembrete)).toEqual([]);
    const avisos = avisosDoGrafo(lembrete);
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toContain("no máximo 3 vezes");
    expect(avisos[1]).toContain('"2. Suporte"');

    const circulo = {
      nodes: [no("i", "inicio_canal"), no("a", "enviar_mensagem", { texto: "x" }), no("b", "enviar_mensagem", { texto: "y" })],
      edges: [liga("i", "a"), liga("a", "b"), liga("b", "a")],
    } as Grafo;
    // Este impede ligar: o motor só o cortaria dezenas de mensagens depois.
    expect(problemasDoGrafo(circulo).join()).toContain("muitas mensagens de uma vez");
  });

  it("os modelos por negócio ligam sem aviso nenhum", () => {
    let n = 0;
    for (const m of MODELOS_POR_NEGOCIO)
      expect(avisosDoGrafo(montarIdeia(IDEIAS_DE_BOT.find((i) => i.id === m.id)!, () => `n${++n}`)), m.id).toEqual([]);
  });
});

describe("CB-10 — o Testar escolhe o mesmo começo do WhatsApp", () => {
  const o = { fluxoAtual: "f", fuso: "America/Sao_Paulo" };
  const falas = (e: { bolhas: { de: string; texto?: string }[] }) => e.bolhas.filter((b) => b.de === "bot").map((b) => b.texto);

  it("a palavra-chave vence o 'toda conversa nova', em qualquer ordem e com número escolhido", () => {
    const g = {
      nodes: [
        no("geral", "inicio_canal"),
        no("pal", "inicio_canal", { gatilho: "palavra_chave", palavras: ["boleto"], channel_session_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7" }),
        no("a", "enviar_mensagem", { texto: "GERAL" }),
        no("b", "enviar_mensagem", { texto: "BOLETO" }),
      ],
      edges: [liga("geral", "a"), liga("pal", "b")],
    } as Grafo;
    expect(falas(enviarNoTeste(g, comecarTeste(g), "quero o boleto", o))).toEqual(["BOLETO"]);
    expect(falas(enviarNoTeste(g, comecarTeste(g), "oi", o))).toEqual(["GERAL"]);
  });

  it("fluxo só com 'Iniciar pelo agente de IA' roda no botão Começar", () => {
    const g = {
      nodes: [no("i", "inicio_agente", { quando_usar: "quiser marcar" }), no("a", "enviar_mensagem", { texto: "MENU" })],
      edges: [liga("i", "a")],
    } as Grafo;
    expect(falas(comecarPorAutomacao(g, comecarTeste(g), o))).toEqual(["MENU"]);
  });
});

describe("CB-11 — a estatística conta também quem espera", () => {
  const soma = (...rs: ResultadoDoTurno[]) => rs.flatMap((r) => r.caminho ?? []).map((c) => `${c.no}:${c.saida}`);

  it("WebHook, Aguardar, prazo vencido, transferir para a IA e Agendar", () => {
    const w = { nodes: [no("i", "inicio_canal"), no("w", "webhook"), no("f", "enviar_mensagem", { texto: "x" })], edges: [liga("i", "w"), liga("w", "f", "falha")] } as Grafo;
    const w1 = iniciarFluxo(w, "i", ctx("oi"));
    expect(soma(w1, continuarAposWebhook(w, w1.sessao, { ok: false, status: 500, corpo: null }, ctx("oi")))).toEqual(["i:proximo", "w:falha", "f:proximo"]);

    const a = { nodes: [no("i", "inicio_canal"), no("a", "aguardar_intervalo"), no("p", "pedir_digitar", { pergunta: "?", prazo_minutos: 5 })], edges: [liga("i", "a"), liga("a", "p")] } as Grafo;
    const a1 = iniciarFluxo(a, "i", ctx("oi"));
    const a2 = retomarFluxo(a, a1.sessao, ctx(null));
    expect(soma(a1, a2, retomarFluxo(a, a2.sessao, ctx(null)))).toEqual(["i:proximo", "a:proximo", "p:sem_resposta"]);

    const ia = { nodes: [no("i", "inicio_canal"), no("e", "enviar_mensagem", { texto: "x" }), no("ia", "transferir_ia")], edges: [liga("i", "e"), liga("e", "ia")] } as Grafo;
    const ia1 = iniciarFluxo(ia, "i", ctx("oi"));
    expect(soma(ia1, continuarAposAcao(ia, ia1.sessao, true, ctx("oi")))).toEqual(["i:proximo", "e:proximo", "ia:fim"]);

    const g = { nodes: [no("i", "inicio_canal"), no("ag", "agendar_horario")], edges: [liga("i", "ag")] } as Grafo;
    const g1 = iniciarFluxo(g, "i", ctx("oi"));
    const g2 = continuarComHorarios(g, g1.sessao, [{ inicio: "2027-01-05T13:00:00.000Z", quando: "ter., 05/01 às 10:00" }], ctx("oi"));
    const g3 = continuarFluxo(g, g2.sessao, ctx("1"));
    expect(soma(g1, g2, g3, continuarAposMarcar(g, g3.sessao, { ok: true, aguardaConfirmacao: false }, ctx("1")))).toEqual(["i:proximo", "ag:proximo"]);
  });
});

describe("CB-13 — a resposta do contato não muda o caminho do WebHook", () => {
  it.each(["..", "."])("%s é recusado sem chamar ninguém", async (n) => {
    expect(mudaOCaminho("https://api.loja.com/v1/pedidos/{{n}}", { n })).toBe(true);
    let chamou = false;
    const r = await chamarWebhookDoChatbot(
      lerConfig("webhook", { url: "https://api.loja.com/v1/pedidos/{{n}}", metodo: "GET" }),
      { fluxoId: "f", passoId: "p", conversationId: "c", contato: { id: "k", nome: null, telefone: null, email: null }, mensagem: n, respostas: { n } },
      { segredo: null, autorizacao: null },
      { pularChecagemDeRede: true, fetch: (async () => ((chamou = true), new Response("{}"))) as typeof fetch },
    );
    expect(r).toMatchObject({ ok: false, erro: "variavel_muda_o_caminho" });
    expect(chamou).toBe(false);
  });

  it("valores comuns passam, inclusive com barra, ponto no meio e vazio", () => {
    for (const n of ["123", "a/b", "1.5", "v..2", "", "ana@email.com"])
      expect(mudaOCaminho("https://api.loja.com/v1/pedidos/{{n}}/itens?q={{n}}", { n }), n).toBe(false);
  });
});
