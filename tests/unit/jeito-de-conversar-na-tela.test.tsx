import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { JeitoDeConversar } from "@/app/app/ai/agents/[id]/_components/JeitoDeConversar";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));

afterEach(cleanup);

describe("quadro Jeito de falar / Quando mandar o link", () => {
  it("escolher e aplicar escreve o trecho no fim das instruções", () => {
    const onAplicar = vi.fn();
    render(<JeitoDeConversar instrucoes="Você atende a Loja X." disabled={false} onAplicar={onAplicar} />);

    fireEvent.click(screen.getByRole("radio", { name: "Direto" }));
    expect(screen.getByText("Oi, Maria. O plano mensal custa R$ 99. Quer que eu envie o link?")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://pay.exemplo.com/x" } });
    fireEvent.click(screen.getByRole("radio", { name: "Junto com o preço" }));
    fireEvent.click(screen.getByRole("button", { name: "Colocar nas instruções" }));

    const novas = onAplicar.mock.calls[0]![0] as string;
    expect(novas.startsWith("Você atende a Loja X.\n\n### Jeito de conversar")).toBe(true);
    expect(novas).toContain("Seja direto e objetivo.");
    expect(novas).toContain("https://pay.exemplo.com/x");
    expect(novas).toContain("informe o valor e envie o link na mesma resposta");
  });

  it("link inválido avisa e não deixa aplicar", () => {
    const onAplicar = vi.fn();
    render(<JeitoDeConversar instrucoes="" disabled={false} onAplicar={onAplicar} />);
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "pague aqui" } });
    expect(screen.getByRole("alert")).toHaveTextContent("https://");
    expect(screen.getByRole("button", { name: "Colocar nas instruções" })).toBeDisabled();
  });

  it("abre mostrando o que já está nas instruções", () => {
    const ja =
      "### Jeito de conversar (preenchido pelo painel)\nEscolhas: tom=formal; emojis=nenhum; tamanho=detalhadas; link=nenhum\n### Fim do jeito de conversar";
    render(<JeitoDeConversar instrucoes={ja} disabled={false} onAplicar={() => {}} />);
    expect(screen.getByRole("radio", { name: "Formal" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Atualizar nas instruções" })).toBeInTheDocument();
  });
});
