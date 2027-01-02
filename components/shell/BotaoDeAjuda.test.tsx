import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BotaoDeAjuda } from "./BotaoDeAjuda";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/inbox" }));

const pedidos: Array<Record<string, unknown>> = [];
beforeEach(() => {
  pedidos.length = 0;
  window.localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", async (_u: string, init?: RequestInit) => {
    if (!init) return Response.json({ data: { contato: { email: "", whatsapp: "" }, chat: { disponivel: true, restantes: 9 } } });
    pedidos.push(JSON.parse(String(init.body)));
    return Response.json({ data: { resposta: "Abra Agentes (/app/ai/agents) e **crie**.", escalou: false, restantes: 8 } });
  });
});

describe("botão Ajuda com opções", () => {
  it("lembra o ramo: ele volta primeiro e marcado, e vai junto em qualquer assunto", async () => {
    render(<BotaoDeAjuda />);
    fireEvent.click(screen.getByTestId("botao-ajuda"));
    fireEvent.click(await screen.findByTestId("ajuda-assunto-negocio"));
    fireEvent.click(screen.getByText("Pet shop"));
    await screen.findByRole("link", { name: "abrir" });
    expect(pedidos[0]).toMatchObject({ ramo: "Pet shop" });

    fireEvent.click(screen.getByText("Escolher outro assunto"));
    fireEvent.click(screen.getByTestId("ajuda-assunto-agente"));
    const primeiro = screen.getByTestId("ajuda-sugestoes").querySelector("button")!;
    expect(primeiro.textContent).toBe("Pet shop");
    expect(primeiro.getAttribute("aria-current")).toBe("true");

    fireEvent.click(screen.getByText("Escolher outro assunto"));
    fireEvent.click(screen.getByTestId("ajuda-assunto-marketing"));
    fireEvent.click(screen.getByText("Quero divulgar um produto"));
    await waitFor(() => expect(pedidos.at(-1)).toMatchObject({ assunto: "marketing", ramo: "Pet shop" }));
  });

  it("a cabeleireira escolhe estratégia, toca no ramo e recebe o atalho da tela", async () => {
    render(<BotaoDeAjuda />);
    fireEvent.click(screen.getByTestId("botao-ajuda"));
    fireEvent.click(await screen.findByTestId("ajuda-assunto-negocio"));
    fireEvent.click(screen.getByText("Salão ou cabeleireira"));
    const link = await screen.findByRole("link", { name: "abrir" });
    expect(link.getAttribute("href")).toBe("/app/ai/agents");
    expect(screen.queryByText(/\*\*/)).toBeNull();
    expect(pedidos[0]).toMatchObject({ assunto: "negocio", tela: "/app/inbox" });
    expect(String(pedidos[0]!.mensagem)).toContain("Salão ou cabeleireira");
    fireEvent.click(screen.getByText("Escolher outro assunto"));
    expect(screen.getByTestId("ajuda-assuntos")).toBeTruthy();
  });

  it("quem só escreve também é atendido, e o elogio vale para uma mensagem só", async () => {
    render(<BotaoDeAjuda />);
    fireEvent.click(screen.getByTestId("botao-ajuda"));
    fireEvent.click(await screen.findByTestId("ajuda-assunto-elogio"));
    for (const m of ["Adorei", "Como faço um funil?"]) {
      fireEvent.change(screen.getByLabelText("Sua dúvida"), { target: { value: m } });
      fireEvent.click(screen.getByLabelText("Enviar"));
      await waitFor(() => expect(pedidos.at(-1)?.mensagem).toBe(m));
      await waitFor(() => expect(screen.queryByText(/^Pensando/)).toBeNull());
    }
    expect(pedidos.map((p) => p.assunto)).toEqual(["elogio", undefined]);
  });
});
