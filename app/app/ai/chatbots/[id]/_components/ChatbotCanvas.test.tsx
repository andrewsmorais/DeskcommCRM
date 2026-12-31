/**
 * O editor de chatbot pela tela (auditoria run-11): apagar uma opção não troca o
 * destino das outras (CB-4), o salvar automático não perde o que foi editado
 * enquanto ele enviava (CB-8) e ligar mostra o que a pessoa precisa saber
 * (CB-3, CB-9 e CB-12). Só a rede é simulada.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("./EstatisticaDoBloco", () => ({ EstatisticaDoBloco: () => null }));
vi.mock("@/hooks/inbox/useVariaveisDaEmpresa", () => ({ useVariaveisDaEmpresaPrefixadas: () => ({}) }));

import type { Grafo } from "@/lib/chatbot/passos";
import { ChatbotCanvas } from "./ChatbotCanvas";

const no = (id: string, type: string, data: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, data });
const liga = (s: string, t: string, h = "proximo") => ({ id: `${s}-${h}-${t}`, source: s, target: t, sourceHandle: h });
const opcoes = {
  canais: [], atendentes: [], followups: [], fluxoAtual: "f", fluxos: [], tiposDeAtendimento: [], funis: [],
  setores: [], modelos: [], agentes: [], produtos: [], midias: [],
} as unknown as Parameters<typeof ChatbotCanvas>[0]["opcoes"];

const destinos = (g: Grafo, passo: string) =>
  Object.fromEntries(g.edges.filter((e) => e.source === passo).map((e) => [e.sourceHandle, e.target]));
const menu: Grafo = {
  nodes: [
    no("i", "inicio_canal"),
    no("m", "pedir_escolher", { pergunta: "Setor?", opcoes: ["Vendas", "Suporte", "Financeiro"] }),
    no("d", "distribuir_fluxo", { saidas: [{ rotulo: "A", peso: 1 }, { rotulo: "B", peso: 1 }, { rotulo: "C", peso: 1 }] }),
    no("v", "enviar_mensagem", { texto: "v" }),
    no("s", "enviar_mensagem", { texto: "s" }),
    no("fi", "enviar_mensagem", { texto: "f" }),
  ],
  edges: [
    liga("i", "m"), liga("m", "v", "opcao-0"), liga("m", "s", "opcao-1"), liga("m", "fi", "opcao-2"), liga("m", "d", "invalida"),
    liga("d", "v", "saida-0"), liga("d", "s", "saida-1"), liga("d", "fi", "saida-2"),
  ],
};
const abrir = (grafo: Grafo = menu) =>
  render(<ChatbotCanvas flow={{ id: "f", name: "F", is_active: false, grafo, revisao: 0 }} opcoes={opcoes} />);

type Corpo = { grafo?: Grafo; is_active?: boolean };
let pedidos: Corpo[] = [];

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("DOMMatrixReadOnly", class { m22 = 1; });
});
beforeEach(() => {
  pedidos = [];
  Object.values(avisos).forEach((f) => f.mockClear());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const redeQueResponde = (meta?: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: string, i: { body: string }) => {
      const corpo = JSON.parse(i.body) as Corpo;
      pedidos.push(corpo);
      return { ok: true, status: 200, json: async () => ({ data: { revisao: pedidos.length, grafo: corpo.grafo, rascunho: null }, meta }) };
    }),
  );
const gravado = async () => {
  fireEvent.click(screen.getByTestId("chatbot-salvar"));
  await waitFor(() => expect(pedidos.length).toBeGreaterThan(0));
  return pedidos.at(-1)!.grafo!;
};

describe("CB-4 — apagar um item da lista leva só a ligação dele", () => {
  it("Pedir para escolher: sem 'Vendas', Suporte e Financeiro continuam nos lugares certos", async () => {
    redeQueResponde();
    const { container } = abrir();
    fireEvent.click(container.querySelector('[data-id="m"]')!);
    fireEvent.click((await screen.findAllByLabelText("Remover opção"))[0]!);
    const g = await gravado();
    expect(g.nodes.find((n) => n.id === "m")!.data.opcoes).toEqual(["Suporte", "Financeiro"]);
    expect(destinos(g, "m")).toEqual({ "opcao-0": "s", "opcao-1": "fi", invalida: "d" });
  });

  it("Distribuir fluxo: o mesmo com os caminhos", async () => {
    redeQueResponde();
    const { container } = abrir();
    fireEvent.click(container.querySelector('[data-id="d"]')!);
    fireEvent.click((await screen.findAllByLabelText("Remover caminho"))[1]!);
    expect(destinos(await gravado(), "d")).toEqual({ "saida-0": "v", "saida-1": "fi" });
  });

  it("opção apagada até ficar vazia volta ao texto que tinha, sem mexer nas ligações", async () => {
    redeQueResponde();
    const { container } = abrir();
    fireEvent.click(container.querySelector('[data-id="m"]')!);
    const campo = (await screen.findByLabelText("Opção 1")) as HTMLInputElement;
    fireEvent.change(campo, { target: { value: "" } });
    fireEvent.blur(campo);
    const g = await gravado();
    expect(g.nodes.find((n) => n.id === "m")!.data.opcoes).toEqual(["Vendas", "Suporte", "Financeiro"]);
    expect(destinos(g, "m")).toMatchObject({ "opcao-0": "v", "opcao-1": "s", "opcao-2": "fi" });
  });
});

describe("CB-8 — editar enquanto o salvar automático envia", () => {
  it("a última edição continua 'não salva' e vai no próximo envio", async () => {
    vi.useFakeTimers();
    const soltar: (() => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_u: string, i: { body: string }) => {
        const corpo = JSON.parse(i.body) as Corpo;
        pedidos.push(corpo);
        const n = pedidos.length;
        return new Promise((res) =>
          soltar.push(() => res({ ok: true, status: 200, json: async () => ({ data: { revisao: n, grafo: corpo.grafo, rascunho: null } }) })),
        );
      }),
    );
    const { container } = abrir();
    fireEvent.click(container.querySelector('[data-id="m"]')!);
    const escreve = (v: string) => {
      const campo = container.querySelector("#escolher-pergunta") as HTMLTextAreaElement;
      fireEvent.change(campo, { target: { value: v } });
      fireEvent.blur(campo);
    };
    const passa = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    escreve("PRIMEIRA");
    await passa(2100);
    expect(pedidos).toHaveLength(1);
    escreve("SEGUNDA");
    soltar[0]!();
    await passa(10);
    await passa(2100);
    expect(pedidos.map((p) => p.grafo!.nodes.find((n) => n.id === "m")!.data.pergunta)).toEqual(["PRIMEIRA", "SEGUNDA"]);
    soltar[1]!();
    await passa(5000);
    expect(pedidos).toHaveLength(2);
    expect(screen.getByTestId("chatbot-estado").textContent).toBe("Salvo automaticamente");
  });
});

describe("CB-12 — ligar conta o que mais aconteceu", () => {
  it("diz qual chatbot do mesmo número foi desligado e o que conferir no desenho", async () => {
    redeQueResponde({ desligados: ["Menu antigo"], avisos: ["o passo X volta para ele mesmo"] });
    abrir();
    fireEvent.click(screen.getByTestId("chatbot-ligar"));
    await waitFor(() => expect(avisos.warning).toHaveBeenCalledTimes(2));
    expect(avisos.warning.mock.calls[0]![0]).toContain("Menu antigo");
    expect(avisos.warning.mock.calls[1]![0]).toContain("volta para ele mesmo");
  });
});
