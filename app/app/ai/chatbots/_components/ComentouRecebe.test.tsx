import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { grafoSchema } from "@/lib/chatbot/passos";
import { problemasDoGrafo } from "@/lib/chatbot/validar";

import { ComentouRecebe } from "./ComentouRecebe";

const push = vi.fn();
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useTagDeIdioma: () => "pt-BR" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

let gravado: unknown = null;
function abrir(rede: "instagram" | "facebook") {
  gravado = null;
  const conta = {
    id: "11111111-1111-4111-8111-111111111111",
    rede,
    nome: "Minha loja",
    usuario: rede === "instagram" ? "minhaloja" : null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") gravado = JSON.parse(String(init.body)).grafo;
      const data = init?.method === "POST" ? { id: "novo-1" } : { contas: [conta] };
      return new Response(JSON.stringify({ data }), { status: 200 });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ComentouRecebe />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Comentou, recebe no direct" }));
}

beforeEach(() => push.mockClear());

describe("formulário rápido do comentou, recebe no direct", () => {
  it("cria o chatbot pronto, com o pedido para seguir e a conta da empresa", async () => {
    abrir("instagram");
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole("switch", { name: "Só liberar para quem segue o perfil" }));
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://loja.com/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar chatbot" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/ai/chatbots/novo-1"));
    const g = grafoSchema.parse(gravado);
    expect(problemasDoGrafo(g)).toEqual([]);
    expect(JSON.stringify(g)).toContain("instagram.com/minhaloja");
    expect(JSON.stringify(g)).toContain("segue_perfil");
  });

  it("na Página do Facebook não oferece o pedido para seguir, que a Meta não informa", async () => {
    abrir("facebook");
    await waitFor(() => expect(screen.queryByText("Só liberar para quem segue o perfil")).toBeNull());
  });

  it("link sem https não passa", () => {
    abrir("instagram");
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "loja.com" } });
    expect(screen.getByRole("button", { name: "Criar chatbot" })).toBeDisabled();
  });
});
