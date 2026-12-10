import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O rodapé das campanhas pela TELA de Campanhas › Configuração.
 *
 * O que estes casos impedem: um rodapé que manda responder uma palavra que o
 * sistema não reconhece. A pessoa obedeceria, continuaria recebendo, e aí
 * denunciaria o número — com razão. A tela diz isso antes de salvar e trava o
 * botão; o servidor recusa de novo (`lib/campanhas/rodape.test.ts`).
 */

const getMock = vi.fn();
const patchMock = vi.fn();
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: (...a: unknown[]) => getMock(...a),
    patch: (...a: unknown[]) => patchMock(...a),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));

import { ConfiguracaoDeCampanhas } from "@/app/app/campaigns/settings/_client";
import { AvisoDoRodape } from "@/app/app/campaigns/_components/AvisoDoRodape";
import { RODAPE_PADRAO } from "@/lib/campanhas/rodape";

const BASE = {
  atribuicao_horas: 72,
  intervalo_segundos: null,
  janela_inicio_hora: null,
  janela_fim_hora: null,
  teto_diario: null,
  teto_horario: null,
  rodape_ligado: true,
  rodape_texto: RODAPE_PADRAO,
};

function comConsultas(no: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{no}</QueryClientProvider>;
}

function responder(config = BASE) {
  getMock.mockImplementation(async (url: string) => {
    if (url === "/api/v1/settings/campanhas") return { data: { configuracao: config, padrao: BASE } };
    return { data: [] };
  });
}

beforeEach(() => {
  getMock.mockReset();
  patchMock.mockReset();
  patchMock.mockResolvedValue({ data: { configuracao: BASE } });
});

const salvar = () => screen.getByRole("button", { name: "Salvar padrões" });
const interruptor = () => screen.getByRole("switch", { name: "Rodapé para deixar de receber" });

describe("o rodapé em Campanhas › Configuração", () => {
  it("abre ligado, com o texto padrão", async () => {
    responder();
    render(comConsultas(<ConfiguracaoDeCampanhas />));
    expect(await screen.findByDisplayValue(RODAPE_PADRAO)).toBeTruthy();
    expect(interruptor().getAttribute("aria-checked")).toBe("true");
  });

  it("texto que pede palavra que não bloqueia: aviso em vermelho e o botão travado", async () => {
    responder();
    render(comConsultas(<ConfiguracaoDeCampanhas />));
    const campo = await screen.findByDisplayValue(RODAPE_PADRAO);
    fireEvent.change(campo, { target: { value: "Responda TCHAU para não receber" } });
    expect(screen.getByText(/precisa pedir uma palavra que o sistema reconhece/)).toBeTruthy();
    expect(campo.getAttribute("aria-invalid")).toBe("true");
    expect((salvar() as HTMLButtonElement).disabled).toBe(true);
  });

  it("salva o texto próprio e o desligar", async () => {
    responder();
    render(comConsultas(<ConfiguracaoDeCampanhas />));
    const campo = await screen.findByDisplayValue(RODAPE_PADRAO);
    fireEvent.change(campo, { target: { value: "  Não quer mais? Responda PARE  " } });
    fireEvent.click(salvar());
    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    expect(patchMock.mock.calls[0]![1]).toMatchObject({
      rodape_ligado: true,
      rodape_texto: "Não quer mais? Responda PARE",
    });

    fireEvent.click(interruptor());
    expect(screen.getByText(/Desligado: as mensagens saem sem o aviso/)).toBeTruthy();
    fireEvent.click(salvar());
    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(2));
    expect(patchMock.mock.calls[1]![1]).toMatchObject({ rodape_ligado: false });
  });
});

describe("o aviso ao escrever a campanha", () => {
  it("mostra o texto que vai no fim de cada mensagem", async () => {
    responder();
    render(comConsultas(<AvisoDoRodape />));
    const aviso = await screen.findByTestId("aviso-do-rodape");
    expect(aviso.textContent).toContain(RODAPE_PADRAO);
  });

  it("desligado, diz que está desligado — e não inventa texto", async () => {
    responder({ ...BASE, rodape_ligado: false });
    render(comConsultas(<AvisoDoRodape />));
    const aviso = await screen.findByTestId("aviso-do-rodape");
    expect(aviso.textContent).toContain("está desligado");
    expect(aviso.textContent).not.toContain(RODAPE_PADRAO);
  });
});
