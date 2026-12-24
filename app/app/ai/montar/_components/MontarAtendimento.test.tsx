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
        if (o.fluxo === "falha") return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ data: { id: "fl-1" } }), { status: 201 });
      }
      return new Response("{}", { status: o.patch === false ? 422 : 200 });
    }),
  );
}

beforeEach(() => {
  chamadas = [];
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
    expect(screen.getByRole("link", { name: "Revisar o agente" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Revisar o chatbot" })).toBeNull();
  });
});
