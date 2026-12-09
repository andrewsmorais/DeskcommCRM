"use client";
/**
 * Horário da campanha por dia da semana (migration 0583).
 *
 * Cada dia tem três escolhas: seguir o horário geral da campanha, não enviar,
 * ou ter um horário próprio. O valor é o mesmo objeto que a API grava em
 * `campaigns.janela_por_dia` — "0" domingo … "6" sábado — e "seguir o geral" é
 * a AUSÊNCIA da chave, para a coluna nula continuar sendo o comportamento de antes.
 */
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";

export type JanelaPorDiaValor = Partial<Record<string, { inicio: number; fim: number } | null>>;

const DIAS = [
  { chave: "1", nome: "Segunda" },
  { chave: "2", nome: "Terça" },
  { chave: "3", nome: "Quarta" },
  { chave: "4", nome: "Quinta" },
  { chave: "5", nome: "Sexta" },
  { chave: "6", nome: "Sábado" },
  { chave: "0", nome: "Domingo" },
] as const;

type Modo = "geral" | "nao" | "proprio";

const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

export function HorarioPorDia({
  valor,
  onChange,
  disabled = false,
}: {
  valor: JanelaPorDiaValor | null | undefined;
  onChange: (v: JanelaPorDiaValor | null) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const atual: JanelaPorDiaValor = valor ?? {};

  const mudar = (chave: string, novo: { inicio: number; fim: number } | null | undefined) => {
    const proximo: JanelaPorDiaValor = { ...atual };
    if (novo === undefined) delete proximo[chave];
    else proximo[chave] = novo;
    onChange(Object.keys(proximo).length === 0 ? null : proximo);
  };

  return (
    <div className="space-y-2" data-testid="horario-por-dia">
      <p className="text-sm font-medium">{t("Horário por dia da semana")}</p>
      <p className="text-xs text-muted-foreground">
        {t("Por padrão, todo dia segue o horário geral da campanha. Escolha \"Não envia\" para pular um dia, ou dê a ele um horário próprio.")}
      </p>
      <div className="space-y-1.5">
        {DIAS.map(({ chave, nome }) => {
          const dia = atual[chave];
          const modo: Modo = !(chave in atual) ? "geral" : dia === null ? "nao" : "proprio";
          return (
            <div key={chave} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-20">{t(nome)}</span>
              <select
                aria-label={t(nome)}
                className={selectClass}
                value={modo}
                disabled={disabled}
                onChange={(e) => {
                  const m = e.target.value as Modo;
                  if (m === "geral") mudar(chave, undefined);
                  else if (m === "nao") mudar(chave, null);
                  else mudar(chave, { inicio: 8, fim: 18 });
                }}
              >
                <option value="geral">{t("Horário geral")}</option>
                <option value="nao">{t("Não envia")}</option>
                <option value="proprio">{t("Horário próprio")}</option>
              </select>
              {modo === "proprio" && dia && (
                <>
                  <span>{t("das")}</span>
                  <Input
                    type="number"
                    min={0}
                    max={23}
                    className="h-9 w-16"
                    aria-label={`${t(nome)} · ${t("início")}`}
                    value={dia.inicio}
                    disabled={disabled}
                    onChange={(e) => mudar(chave, { ...dia, inicio: Number(e.target.value) })}
                  />
                  <span>{t("às")}</span>
                  <Input
                    type="number"
                    min={1}
                    max={24}
                    className="h-9 w-16"
                    aria-label={`${t(nome)} · ${t("fim")}`}
                    value={dia.fim}
                    disabled={disabled}
                    onChange={(e) => mudar(chave, { ...dia, fim: Number(e.target.value) })}
                  />
                  <span>{t("h")}</span>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
