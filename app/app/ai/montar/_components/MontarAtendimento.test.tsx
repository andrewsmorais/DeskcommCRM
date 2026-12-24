import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MontarAtendimento } from "./MontarAtendimento";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

type Chamada = { url: string; metodo: string; corpo: Record<string, unknown> | null };
let chamadas: Chamada[] = [];

let ia = { disponivel: false, restantes: 5, limite: 5 };
let respostaIa: { status: number; corpo: unknown } = { status: 200, corpo: {} };

function simularRede(o: {
  agente?: "ok" | "cota" | "queda";
  fluxo?: "ok" | "falha";
  patch?: boolean;
}) {
  chamadas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const metodo = init?.method ?? "GET";
      if (url === "/api/v1/atendimento/texto-com-ia") {
        if (metodo === "GET") return new Response(JSON.stringify({ data: ia }), { status: 200 });
        chamadas.push({ url, metodo, corpo: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify(respostaIa.corpo), { status: respostaIa.status });
      }
      chamadas.push({ url, metodo, corpo: init?.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/v1/ai/agents") {
        if (o.agente === "queda") throw new Error("rede");
        if (o.agente === "cota") {
          return new Response(
            JSON.stringify({
              error: { code: "agent_quota_exceeded", message: "Seu plano permite 1 agente." },
            }),
            { status: 402 },
          );
        }
        return new Response(
          JSON.stringify({ data: { agent: { id: "ag-1" }, version: { id: "v-1" } } }),
          {
            status: 201,
          },
        );
      }
      if (metodo === "POST") {
        if (o.fluxo === "falha") {
          return new Response(
            JSON.stringify({ error: { message: "Seu plano permite 1 chatbot." } }),
            { status: 402 },
          );
        }
        return new Response(JSON.stringify({ data: { id: "fl-1" } }), { status: 201 });
      }
      return new Response("{}", { status: o.patch === false ? 422 : 200 });
    }),
  );
}

beforeEach(() => {
  chamadas = [];
  ia = { disponivel: false, restantes: 5, limite: 5 };
  respostaIa = { status: 200, corpo: {} };
});

describe("Montar meu atendimento", () => {
  it("mostra os 10 ramos e só pede o nome depois de escolher um", () => {
    simularRede({});
    render(<MontarAtendimento />);
    expect(screen.getAllByRole("radio")).toHaveLength(10);
    expect(screen.queryByLabelText("Nome do agente")).toBeNull();
    fireEvent.click(screen.getAllByRole("radio")[0]!);
    expect(screen.getByLabelText("Nome do agente")).toBeTruthy();
  });

  it("cria o agente como rascunho (sem número, sem campo técnico) e o chatbot com os dois inícios", async () => {
    simularRede({});
    render(<MontarAtendimento />);
    fireEvent.click(screen.getByRole("radio", { name: /Clínica|clínica/ }));
    fireEvent.click(screen.getByRole("button", { name: "Montar agente e chatbot" }));
    await waitFor(() =>
      expect(screen.getByText("Pronto! Seu atendimento foi montado")).toBeTruthy(),
    );

    expect(chamadas.map((c) => `${c.metodo} ${c.url}`)).toEqual([
      "POST /api/v1/ai/agents",
      "POST /api/v1/chatbot-flows",
      "PATCH /api/v1/chatbot-flows/fl-1",
    ]);
    const versao = chamadas[0]?.corpo?.version as Record<string, unknown>;
    expect(versao.channel_session_id).toBeNull();
    expect(String(versao.system_prompt)).toContain("NÃO dá orientação de saúde");
    for (const campoTecnico of [
      "provider",
      "model",
      "credential_id",
      "max_steps",
      "token_budget",
    ]) {
      expect(versao).not.toHaveProperty(campoTecnico);
    }
    const tipos = (chamadas[2]?.corpo?.grafo as { nodes: Array<{ type: string }> }).nodes.map(
      (n) => n.type,
    );
    expect(tipos).toContain("inicio_canal");
    expect(tipos).toContain("inicio_agente");

    expect(screen.getByRole("link", { name: "Revisar o agente" }).getAttribute("href")).toBe(
      "/app/ai/agents/ag-1",
    );
    expect(screen.getByRole("link", { name: "Revisar o chatbot" }).getAttribute("href")).toBe(
      "/app/ai/chatbots/fl-1",
    );
  });

  it("limite do plano: mostra a mensagem do servidor e NÃO cria o chatbot", async () => {
    simularRede({ agente: "cota" });
    render(<MontarAtendimento />);
    fireEvent.click(screen.getAllByRole("radio")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Montar agente e chatbot" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Seu plano permite 1 agente."),
    );
    expect(chamadas).toHaveLength(1);
  });

  it("queda de rede ao criar o agente: avisa que nada foi criado", async () => {
    simularRede({ agente: "queda" });
    render(<MontarAtendimento />);
    fireEvent.click(screen.getAllByRole("radio")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Montar agente e chatbot" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Nada foi criado"));
    expect(chamadas).toHaveLength(1);
  });

  it("agente criado e chatbot falhou: entrega o agente e avisa do chatbot", async () => {
    simularRede({ fluxo: "falha" });
    render(<MontarAtendimento />);
    fireEvent.click(screen.getAllByRole("radio")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Montar agente e chatbot" }));
    await waitFor(() =>
      expect(screen.getByText("Pronto! Seu atendimento foi montado")).toBeTruthy(),
    );
    expect(screen.getByRole("alert").textContent).toContain("não deu para criar o chatbot");
    expect(screen.getByRole("alert").textContent).toContain("Seu plano permite 1 chatbot.");
    expect(screen.getByRole("link", { name: "Revisar o agente" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Revisar o chatbot" })).toBeNull();
  });

  it("sem IA disponível, a parte de adaptar não aparece", async () => {
    simularRede({});
    render(<MontarAtendimento />);
    fireEvent.click(screen.getAllByRole("radio")[0]!);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByLabelText("Adaptar ao seu negócio com IA (opcional)")).toBeNull();
  });

  it("adaptar com IA mostra o texto para revisar, e o agente é criado com o texto EDITADO", async () => {
    ia = { disponivel: true, restantes: 5, limite: 5 };
    respostaIa = {
      status: 200,
      corpo: {
        data: { instrucoes: "REGRAS\n\nSobre a empresa:\n- Zé", sobre: "- Zé", restantes: 4 },
      },
    };
    simularRede({});
    render(<MontarAtendimento />);
    fireEvent.click(screen.getByRole("radio", { name: /Barbearia/ }));
    const caixa = await screen.findByLabelText("Adaptar ao seu negócio com IA (opcional)");
    expect(screen.getByRole("button", { name: "Adaptar com IA" })).toBeDisabled();
    fireEvent.change(caixa, { target: { value: "Barbearia do Zé, Centro, terça a sábado." } });
    fireEvent.click(screen.getByRole("button", { name: "Adaptar com IA" }));

    const texto = await screen.findByLabelText("Instruções do agente (revise antes de criar)");
    expect(texto).toHaveValue("REGRAS\n\nSobre a empresa:\n- Zé");
    expect(screen.getByText(/Restam 4 de 5 hoje/)).toBeTruthy();
    expect(chamadas[0]?.corpo).toEqual({
      pacote_id: "barbearia",
      descricao: "Barbearia do Zé, Centro, terça a sábado.",
    });

    fireEvent.change(texto, { target: { value: "REGRAS\n\nSobre a empresa:\n- Zé, desde 1990" } });
    fireEvent.click(screen.getByRole("button", { name: "Montar agente e chatbot" }));
    await waitFor(() =>
      expect(screen.getByText("Pronto! Seu atendimento foi montado")).toBeTruthy(),
    );
    const agente = chamadas.find((c) => c.url === "/api/v1/ai/agents");
    expect((agente?.corpo?.version as { system_prompt: string }).system_prompt).toBe(
      "REGRAS\n\nSobre a empresa:\n- Zé, desde 1990",
    );
  });

  it("limite do dia: mostra o aviso, zera as restantes e o texto pronto continua", async () => {
    ia = { disponivel: true, restantes: 1, limite: 5 };
    respostaIa = {
      status: 429,
      corpo: {
        error: { code: "limite_diario", message: "Você já usou as criações com IA de hoje." },
      },
    };
    simularRede({});
    render(<MontarAtendimento />);
    fireEvent.click(screen.getAllByRole("radio")[0]!);
    const caixa = await screen.findByLabelText("Adaptar ao seu negócio com IA (opcional)");
    fireEvent.change(caixa, { target: { value: "Uma descrição com mais de vinte letras." } });
    fireEvent.click(screen.getByRole("button", { name: "Adaptar com IA" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("criações com IA de hoje"),
    );
    expect(screen.getByText(/Restam 0 de 5 hoje/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Adaptar com IA" })).toBeDisabled();
    expect(screen.queryByLabelText("Instruções do agente (revise antes de criar)")).toBeNull();
  });

  it("os nomes escritos vão para o menu do chatbot e para o texto do agente", async () => {
    simularRede({});
    render(<MontarAtendimento />);
    fireEvent.click(screen.getByRole("radio", { name: /Barbearia/ }));
    fireEvent.change(screen.getByLabelText(/^Profissionais/), { target: { value: "João, Pedro" } });
    fireEvent.click(screen.getByRole("button", { name: "Montar agente e chatbot" }));
    await waitFor(() =>
      expect(screen.getByText("Pronto! Seu atendimento foi montado")).toBeTruthy(),
    );
    const agente = chamadas.find((c) => c.url === "/api/v1/ai/agents");
    expect((agente?.corpo?.version as { system_prompt: string }).system_prompt).toContain(
      "- Profissionais: João, Pedro.",
    );
    const patch = chamadas.find((c) => c.metodo === "PATCH");
    const grafo = JSON.stringify(patch?.corpo?.grafo);
    expect(grafo).toContain("João");
    expect(grafo).not.toContain("Profissional 1");
  });
});
