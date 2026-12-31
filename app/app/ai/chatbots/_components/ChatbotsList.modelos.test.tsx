import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ChatbotsList } from "./ChatbotsList";

const push = vi.fn();
const erro = vi.fn();

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useTagDeIdioma: () => "pt-BR" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: (m: string) => erro(m), success: vi.fn() } }));

type Chamada = { url: string; metodo: string; corpo: Record<string, unknown> | null };
let chamadas: Chamada[] = [];

function simularRede(patchOk: boolean) {
  chamadas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const metodo = init?.method ?? "GET";
      chamadas.push({ url, metodo, corpo: init?.body ? JSON.parse(String(init.body)) : null });
      if (metodo === "POST") {
        return new Response(JSON.stringify({ data: { id: "novo-1" } }), { status: 201 });
      }
      return new Response("{}", { status: patchOk ? 200 : 422 });
    }),
  );
}

function abrirDialogo() {
  render(<ChatbotsList flows={[]} orgId="org" />);
  fireEvent.click(screen.getByRole("button", { name: /Criar primeiro chatbot/ }));
}

beforeEach(() => {
  push.mockClear();
  erro.mockClear();
});

describe("criar chatbot a partir de um modelo", () => {
  it("lista os modelos por tipo de negócio e o 'Em branco'", () => {
    simularRede(true);
    abrirDialogo();
    const opcoes = screen.getAllByRole("radio").map((r) => r.textContent);
    expect(opcoes[0]).toBe("Em branco");
    for (const nome of [
      "Barbearia: marcar horário",
      "Cabeleireira: marcar horário",
      "Dentista: marcar consulta",
      "Pet shop: banho, tosa e veterinário",
      "Tatuagem e piercing: marcar horário",
      "Farmácia: pedido e entrega",
      "Imobiliária: comprar, alugar ou anunciar",
    ]) {
      expect(opcoes).toContain(nome);
    }
  });

  it("escolher o modelo preenche o nome e, ao criar, grava o desenho com os dois inícios", async () => {
    simularRede(true);
    abrirDialogo();
    fireEvent.click(screen.getByRole("radio", { name: "Pet shop: banho, tosa e veterinário" }));
    expect(screen.getByLabelText("Nome")).toHaveValue("Pet shop: banho, tosa e veterinário");

    fireEvent.click(screen.getByRole("button", { name: /Criar e editar/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/ai/chatbots/novo-1"));

    expect(chamadas.map((c) => `${c.metodo} ${c.url}`)).toEqual([
      "POST /api/v1/chatbot-flows",
      "PATCH /api/v1/chatbot-flows/novo-1",
    ]);
    const grafo = chamadas[1]?.corpo?.grafo as { nodes: Array<{ type: string }> };
    const tipos = grafo.nodes.map((n) => n.type);
    expect(tipos).toContain("inicio_canal");
    expect(tipos).toContain("inicio_agente");
    expect(erro).not.toHaveBeenCalled();
  });

  it("'Em branco' cria o chatbot sem gravar desenho nenhum", async () => {
    simularRede(true);
    abrirDialogo();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Meu bot" } });
    fireEvent.click(screen.getByRole("button", { name: /Criar e editar/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/ai/chatbots/novo-1"));
    expect(chamadas.map((c) => c.metodo)).toEqual(["POST"]);
  });

  it("o nome que a pessoa escreveu não é trocado ao escolher o modelo", () => {
    simularRede(true);
    abrirDialogo();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Bot da minha loja" } });
    fireEvent.click(screen.getByRole("radio", { name: "Barbearia: marcar horário" }));
    expect(screen.getByLabelText("Nome")).toHaveValue("Bot da minha loja");
  });

  it("se o modelo não puder ser gravado, avisa e abre o chatbot mesmo assim", async () => {
    simularRede(false);
    abrirDialogo();
    fireEvent.click(screen.getByRole("radio", { name: "Barbearia: marcar horário" }));
    fireEvent.click(screen.getByRole("button", { name: /Criar e editar/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/ai/chatbots/novo-1"));
    expect(erro).toHaveBeenCalledTimes(1);
    expect(erro.mock.calls[0]?.[0]).toContain("não deu para aplicar o modelo");
  });

  it("se o chatbot não puder ser criado, diz o motivo e não sai da tela", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 403,
        json: async () => ({ error: { message: "O seu papel não permite criar chatbots." } }),
      })),
    );
    abrirDialogo();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Meu bot" } });
    fireEvent.click(screen.getByRole("button", { name: /Criar e editar/ }));
    await waitFor(() => expect(erro).toHaveBeenCalledWith("O seu papel não permite criar chatbots."));
    expect(push).not.toHaveBeenCalled();
  });
});
