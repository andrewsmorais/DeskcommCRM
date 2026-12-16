/**
 * A TELA DE PAGAMENTOS (0589) — o que quem configura vê e o que a tela manda.
 *
 * Mede: na primeira conexão o botão só libera com a chave; "quem cuida de quem
 * não pagou" mostra a espera só quando um agente é escolhido; o pedido que sai
 * leva o que a pessoa escolheu (ambiente, teto em reais, agente, horas); e a
 * chave guardada nunca volta para o campo.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { salvar, desconectar, toastFalso } = vi.hoisted(() => ({
  salvar: vi.fn(),
  desconectar: vi.fn(),
  toastFalso: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: toastFalso }));
vi.mock("@/app/actions/settings/conexaoDePagamento", () => ({
  salvarConexaoDePagamento: salvar,
  desconectarBancoDePagamento: desconectar,
}));

import { FormularioDePagamentos } from "@/app/app/settings/pagamentos/_form";

const agentes = [{ id: "7a7c0f62-5a33-4e43-9c55-2a2b8f5e0a01", nome: "Recuperação" }];

beforeEach(() => {
  salvar.mockReset().mockResolvedValue({ ok: true, avisoCadastrado: true });
  toastFalso.success.mockReset();
  toastFalso.error.mockReset();
});
afterEach(cleanup);

describe("Configurações › Pagamentos", () => {
  it("primeira conexão: só libera com a chave, e manda o que foi escolhido", async () => {
    render(<FormularioDePagamentos idioma="pt-BR" conexao={null} agentes={agentes} />);
    const botao = screen.getByRole("button", { name: "Conectar" });
    expect(botao).toHaveProperty("disabled", true);
    expect(screen.queryByLabelText(/quantas horas/)).toBeNull();

    fireEvent.change(screen.getByLabelText("Ambiente"), { target: { value: "sandbox" } });
    fireEvent.change(screen.getByLabelText("Chave da API do Asaas"), {
      target: { value: "$aact_chave_ficticia_de_teste_123" },
    });
    fireEvent.change(screen.getByLabelText("Valor máximo por cobrança (opcional)"), { target: { value: "1500,50" } });
    fireEvent.change(screen.getByLabelText("Quem cuida de quem não pagou"), { target: { value: agentes[0]!.id } });
    fireEvent.change(screen.getByLabelText(/quantas horas/), { target: { value: "24" } });

    expect(botao).toHaveProperty("disabled", false);
    fireEvent.click(botao);
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(salvar).toHaveBeenCalledWith({
      ambiente: "sandbox",
      chave: "$aact_chave_ficticia_de_teste_123",
      teto_reais: 1500.5,
      agente_de_recuperacao_id: agentes[0]!.id,
      espera_horas: 24,
    });
    await waitFor(() => expect(toastFalso.success).toHaveBeenCalled());
  });

  it("já conectado: mostra o final da chave, deixa salvar sem redigitar e oferece desconectar", () => {
    render(
      <FormularioDePagamentos
        idioma="pt-BR"
        agentes={agentes}
        conexao={{
          ambiente: "production",
          final: "9f3a",
          estado: "active",
          motivo: null,
          tetoReais: null,
          agenteDeRecuperacaoId: null,
          esperaHoras: 5,
          avisoCadastrado: false,
        }}
      />,
    );
    expect(screen.getByText(/Chave terminada em 9f3a/)).toBeTruthy();
    expect(screen.getByText(/confere os pagamentos a cada 15 minutos/)).toBeTruthy();
    expect((screen.getByLabelText("Chave da API do Asaas") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "Salvar" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", { name: "Desconectar" })).toBeTruthy();
  });

  it("trocar o ambiente pede a chave do outro ambiente", () => {
    render(
      <FormularioDePagamentos
        idioma="pt-BR"
        agentes={agentes}
        conexao={{
          ambiente: "production",
          final: "9f3a",
          estado: "active",
          motivo: null,
          tetoReais: 500,
          agenteDeRecuperacaoId: null,
          esperaHoras: 5,
          avisoCadastrado: true,
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Ambiente"), { target: { value: "sandbox" } });
    expect(screen.getByRole("button", { name: "Salvar" })).toHaveProperty("disabled", true);
  });

  it("recusa do banco vira frase que diz o que fazer", async () => {
    salvar.mockResolvedValue({ ok: false, error: "chave_recusada" });
    render(<FormularioDePagamentos idioma="pt-BR" conexao={null} agentes={[]} />);
    fireEvent.change(screen.getByLabelText("Chave da API do Asaas"), {
      target: { value: "$aact_chave_ficticia_de_teste_123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
    await waitFor(() =>
      expect(toastFalso.error).toHaveBeenCalledWith(expect.stringContaining("O Asaas recusou esta chave")),
    );
  });
});
