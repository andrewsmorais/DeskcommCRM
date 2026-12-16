/**
 * A TELA DE PAGAMENTOS (0589) — o que quem configura vê e o que a tela manda.
 *
 * Mede: na primeira conexão o botão só libera com a chave; "quem cuida de quem
 * não pagou" mostra a espera só quando um agente é escolhido; o pedido que sai
 * leva o que a pessoa escolheu (ambiente, teto em reais, agente, horas); e a
 * chave guardada nunca volta para o campo. Com mais bancos (0592): trocar o banco
 * troca o que a tela pede, e o pedido leva o banco escolhido.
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
    render(<FormularioDePagamentos idioma="pt-BR" conexoes={[]} agentes={agentes} />);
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
      banco: "asaas",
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
        conexoes={[{
          banco: "asaas",
          escolhida: true,
          ambiente: "production",
          final: "9f3a",
          estado: "active",
          motivo: null,
          tetoReais: null,
          agenteDeRecuperacaoId: null,
          esperaHoras: 5,
          avisoCadastrado: false,
        }]}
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
        conexoes={[{
          banco: "asaas",
          escolhida: true,
          ambiente: "production",
          final: "9f3a",
          estado: "active",
          motivo: null,
          tetoReais: 500,
          agenteDeRecuperacaoId: null,
          esperaHoras: 5,
          avisoCadastrado: true,
        }]}
      />,
    );
    fireEvent.change(screen.getByLabelText("Ambiente"), { target: { value: "sandbox" } });
    expect(screen.getByRole("button", { name: "Salvar" })).toHaveProperty("disabled", true);
  });

  it("recusa do banco vira frase que diz o que fazer", async () => {
    salvar.mockResolvedValue({ ok: false, error: "chave_recusada" });
    render(<FormularioDePagamentos idioma="pt-BR" conexoes={[]} agentes={[]} />);
    fireEvent.change(screen.getByLabelText("Chave da API do Asaas"), {
      target: { value: "$aact_chave_ficticia_de_teste_123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
    await waitFor(() =>
      expect(toastFalso.error).toHaveBeenCalledWith(expect.stringContaining("O Asaas recusou esta chave")),
    );
  });

  it("Mercado Pago: pede o Access Token, sem ambiente, e manda o banco escolhido", async () => {
    render(<FormularioDePagamentos idioma="pt-BR" conexoes={[]} agentes={[]} />);
    fireEvent.change(screen.getByLabelText("Banco"), { target: { value: "mercadopago" } });
    expect(screen.queryByLabelText("Ambiente")).toBeNull();
    fireEvent.change(screen.getByLabelText("Access Token do Mercado Pago"), {
      target: { value: "APP_USR-token-ficticio-de-teste-0000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(salvar.mock.calls[0]![0]).toMatchObject({ banco: "mercadopago", chave: "APP_USR-token-ficticio-de-teste-0000" });
  });

  it("InfinitePay: a InfiniteTag curta libera o botão e o aviso explica a confirmação", () => {
    render(<FormularioDePagamentos idioma="pt-BR" conexoes={[]} agentes={[]} />);
    fireEvent.change(screen.getByLabelText("Banco"), { target: { value: "infinitepay" } });
    fireEvent.change(screen.getByLabelText("Sua InfiniteTag"), { target: { value: "$minhaloja" } });
    expect(screen.getByRole("button", { name: "Conectar" })).toHaveProperty("disabled", false);
    expect(screen.getByText(/conferido de novo na InfinitePay/)).toBeTruthy();
  });

  it("banco conectado que não é o do agente oferece passar a usá-lo", () => {
    render(
      <FormularioDePagamentos
        idioma="pt-BR"
        agentes={[]}
        conexoes={[
          { banco: "mercadopago", escolhida: true, ambiente: "production", final: "0000", estado: "active", motivo: null, tetoReais: null, agenteDeRecuperacaoId: null, esperaHoras: 5, avisoCadastrado: true },
          { banco: "asaas", escolhida: false, ambiente: "production", final: "9f3a", estado: "active", motivo: null, tetoReais: null, agenteDeRecuperacaoId: null, esperaHoras: 5, avisoCadastrado: true },
        ]}
      />,
    );
    expect((screen.getByLabelText("Banco") as HTMLSelectElement).value).toBe("mercadopago");
    fireEvent.change(screen.getByLabelText("Banco"), { target: { value: "asaas" } });
    expect(screen.getByRole("button", { name: "Salvar e usar este banco" })).toBeTruthy();
  });
});
