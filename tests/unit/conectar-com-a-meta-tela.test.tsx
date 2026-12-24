import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O botão "Conectar com a Meta" (cadastro incorporado da API oficial).
 *
 * O que estes casos impedem: o botão aparecer numa instalação que não pode
 * fechar a conexão (sem os IDs ou sem a chave secreta), a janela da Meta abrir
 * DEPOIS do clique (o bloqueador de janelas a engole), e os IDs de qualquer
 * origem que não a Meta chegarem ao servidor.
 */

const getMock = vi.fn();
const postMock = vi.fn();
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: (...a: unknown[]) => getMock(...a),
    post: (...a: unknown[]) => postMock(...a),
  },
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));

import { ConectarComAMeta } from "@/components/connections/ConectarComAMeta";

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConectarComAMeta conectado={false} />
    </QueryClientProvider>,
  );
}

const login = vi.fn();

beforeEach(() => {
  getMock.mockReset();
  postMock.mockReset();
  login.mockReset();
  window.FB = { init: vi.fn(), login };
});
afterEach(() => {
  cleanup();
  delete window.FB;
});

describe("Conectar com a Meta", () => {
  it("instalação sem o cadastro fácil: nada aparece", async () => {
    getMock.mockResolvedValue({ data: { disponivel: false } });
    const { container } = montar();
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("empresa sem o extra contratado: aviso de contratar, sem botão nem janela da Meta", async () => {
    getMock.mockResolvedValue({ data: { disponivel: true, contratado: false } });
    montar();
    expect(await screen.findByTestId("api-oficial-nao-contratada")).toHaveTextContent(
      "contratada à parte",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("com o cadastro fácil: o clique abre a janela da Meta na hora, com a configuração", async () => {
    getMock.mockResolvedValue({
      data: {
        disponivel: true,
        contratado: true,
        app_id: "111111111",
        config_id: "222222222",
        versao: "v22.0",
      },
    });
    montar();
    const botao = await screen.findByRole("button", { name: "Conectar com a Meta" });
    await waitFor(() => expect(botao).not.toBeDisabled());
    fireEvent.click(botao);
    // Síncrono, dentro do clique: nenhum await entre o clique e o FB.login.
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]![1]).toMatchObject({
      config_id: "222222222",
      response_type: "code",
    });
  });

  it("os IDs só valem vindos da Meta; o código vai ao servidor com eles", async () => {
    getMock.mockResolvedValue({
      data: {
        disponivel: true,
        contratado: true,
        app_id: "111111111",
        config_id: "222222222",
        versao: "v22.0",
      },
    });
    postMock.mockResolvedValue({ data: { displayName: "Loja", phoneNumber: "+5511999999999" } });
    montar();
    const botao = await screen.findByRole("button", { name: "Conectar com a Meta" });
    await waitFor(() => expect(botao).not.toBeDisabled());
    fireEvent.click(botao);

    const msg = (origin: string, waba: string) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          origin,
          data: JSON.stringify({
            type: "WA_EMBEDDED_SIGNUP",
            event: "FINISH",
            data: { waba_id: waba, phone_number_id: "333333333" },
          }),
        }),
      );
    msg("https://www.facebook.com", "444444444");
    // Chega depois e tenta trocar a conta: tem de ser ignorada.
    msg("https://site-falso.example", "999999999");

    const callback = login.mock.calls[0]![0] as (r: { authResponse: { code: string } }) => void;
    callback({ authResponse: { code: "codigo-de-uso-unico" } });

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock).toHaveBeenCalledWith("/api/v1/channels/official/cadastro-facil", {
      code: "codigo-de-uso-unico",
      waba_id: "444444444",
      phone_number_id: "333333333",
    });
  });
});
