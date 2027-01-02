import { fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";

import type { ScheduleWindow } from "@/lib/schemas";
import { DiasDeAtendimento } from "./DiasDeAtendimento";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

let atual: ScheduleWindow[] = [];
const anotar = (w: ScheduleWindow[]) => {
  atual = w;
};
function Tela() {
  const [w, setW] = React.useState<ScheduleWindow[]>([]);
  return (
    <DiasDeAtendimento
      windows={w}
      onChange={(novo) => {
        anotar(novo);
        setW(novo);
      }}
    />
  );
}

describe("dias e horários de atendimento", () => {
  it("marca o dia, o seguinte copia o horário, a pausa abre o almoço e desmarcar tira tudo", () => {
    render(<Tela />);
    fireEvent.click(screen.getByTestId("atende-1"));
    fireEvent.change(screen.getByLabelText("Segunda: Fim"), { target: { value: "17:00" } });
    fireEvent.click(screen.getByTestId("atende-2"));
    expect(atual).toEqual([
      { dow: 1, start: "09:00", end: "17:00" },
      { dow: 2, start: "09:00", end: "17:00" },
    ]);
    fireEvent.click(screen.getAllByText("Adicionar pausa para o almoço")[0]!);
    expect(atual.filter((w) => w.dow === 1)).toEqual([
      { dow: 1, start: "09:00", end: "12:00" },
      { dow: 1, start: "13:00", end: "17:00" },
    ]);
    fireEvent.click(screen.getByTestId("atende-1"));
    expect(atual).toEqual([{ dow: 2, start: "09:00", end: "17:00" }]);
  });
});
