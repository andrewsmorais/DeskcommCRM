import { act, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";

import { PainelDeMarcacao } from "./PainelDeMarcacao";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

const FIM = new Date(2026, 11, 31, 18, 0);
const vaga = (d: string) => ({ [d]: [{ instante: `${d}T12:00:00.000Z`, rotulo: "09:00" }] });
type Props = React.ComponentProps<typeof PainelDeMarcacao>;
const painel = (p: Partial<Props>) => (
  <PainelDeMarcacao
    {...({ ancora: FIM, agora: FIM, responsavel: { id: "u", nome: "Ana" }, tipo: "Corte", duracaoMin: 30, local: "Loja", fuso: "America/Sao_Paulo", horariosPorDia: {}, ...p } as Props)}
  />
);
const mes = () => screen.getByTestId("mes-do-painel").getAttribute("data-mes");

describe("a Agenda no fim do último dia do mês", () => {
  it("abre no mês seguinte quando não resta horário neste, e deixa voltar", () => {
    const { rerender } = render(painel({}));
    expect(mes()).toBe("2026-12"); // ainda carregando: não é hora de concluir nada
    act(() => rerender(painel({ horariosProntos: true, horariosPorDia: vaga("2027-01-01") })));
    expect(mes()).toBe("2027-01");
    fireEvent.click(screen.getByTestId("mes-anterior"));
    expect(mes()).toBe("2026-12");
  });

  it("fica no mês quando ainda há horário, quando falhou e quando ninguém publicou jornada", () => {
    for (const p of [{ horariosPorDia: vaga("2026-12-31") }, { erroAoCarregar: true }, { publicouHorarios: false }]) {
      const { unmount } = render(painel({ horariosProntos: true, ...p }));
      expect(mes()).toBe("2026-12");
      unmount();
    }
  });
});
