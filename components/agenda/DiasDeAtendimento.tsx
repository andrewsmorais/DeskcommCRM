"use client";

/**
 * Os dias e horários de quem atende: marca o dia, diz das quantas às quantas. Dia
 * desmarcado não recebe agendamento, nem do agente. Duas faixas no mesmo dia = pausa
 * para o almoço. É a mesma lista de janelas de antes, só que desenhada como semana.
 */
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import type { ScheduleWindow } from "@/lib/schemas";

/** Semana como o dono do negócio lê: de segunda a domingo (`dow` 0 = domingo). */
const SEMANA = [
  { dow: 1, nome: "Segunda" },
  { dow: 2, nome: "Terça" },
  { dow: 3, nome: "Quarta" },
  { dow: 4, nome: "Quinta" },
  { dow: 5, nome: "Sexta" },
  { dow: 6, nome: "Sábado" },
  { dow: 0, nome: "Domingo" },
] as const;

export function DiasDeAtendimento({
  windows,
  onChange,
}: {
  windows: ScheduleWindow[];
  onChange: (w: ScheduleWindow[]) => void;
}) {
  const t = useT();
  const mudar = (alvo: ScheduleWindow, campo: "start" | "end", valor: string) =>
    onChange(windows.map((w) => (w === alvo ? { ...w, [campo]: valor } : w)));
  /** Dia novo nasce com o horário do primeiro dia já marcado: ninguém digita sete vezes. */
  const modelo = (): Array<Pick<ScheduleWindow, "start" | "end">> => {
    const primeiro = SEMANA.map((d) => windows.filter((w) => w.dow === d.dow)).find((l) => l.length);
    return primeiro?.map(({ start, end }) => ({ start, end })) ?? [{ start: "09:00", end: "18:00" }];
  };

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm text-muted-foreground">
        {t("Marque os dias em que há atendimento. Dia desmarcado não recebe agendamento.")}
      </legend>
      {SEMANA.map((d) => {
        const dow = d.dow;
        const doDia = windows.filter((w) => w.dow === dow);
        const atende = doDia.length > 0;
        return (
          <div key={dow} className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-border pb-2">
            <label className="flex min-h-9 w-28 items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="size-4"
                checked={atende}
                data-testid={`atende-${dow}`}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...windows, ...modelo().map((m) => ({ dow, ...m }))]
                      : windows.filter((w) => w.dow !== dow),
                  )
                }
              />
              {t(d.nome)}
            </label>
            {atende ? (
              <div className="flex flex-col gap-1">
                {doDia.map((w, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      type="time"
                      className="w-32"
                      value={w.start}
                      aria-label={`${t(d.nome)}: ${t("Início")}`}
                      onChange={(e) => mudar(w, "start", e.target.value)}
                    />
                    <span className="text-muted-foreground">{t("às")}</span>
                    <Input
                      type="time"
                      className="w-32"
                      value={w.end}
                      aria-label={`${t(d.nome)}: ${t("Fim")}`}
                      onChange={(e) => mudar(w, "end", e.target.value)}
                    />
                    {doDia.length > 1 ? (
                      <Button variant="ghost" size="sm" onClick={() => onChange(windows.filter((x) => x !== w))}>
                        {t("Remover")}
                      </Button>
                    ) : null}
                  </div>
                ))}
                {doDia.length === 1 ? (
                  <button
                    type="button"
                    className="self-start text-xs text-primary hover:underline"
                    onClick={() => {
                      const w = doDia[0]!;
                      // O atalho já deixa o almoço aberto: manhã até 12h, tarde a partir das 13h.
                      onChange([
                        ...windows.filter((x) => x !== w),
                        { dow, start: w.start, end: "12:00" },
                        { dow, start: "13:00", end: w.end },
                      ]);
                    }}
                  >
                    {t("Adicionar pausa para o almoço")}
                  </button>
                ) : null}
              </div>
            ) : (
              <span className="flex min-h-9 items-center text-sm text-muted-foreground">{t("Não atende")}</span>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
