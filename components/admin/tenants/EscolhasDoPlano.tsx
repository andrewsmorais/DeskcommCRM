"use client";

/**
 * As escolhas de um plano sob medida, divididas entre a ficha da empresa
 * (`PlanoDoTenant`) e o cadastro de cliente novo (`NovoClienteSobMedida`):
 * quantidades, recursos e extras. Só desenham e avisam; quem grava é a tela.
 */
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import {
  EXTRAS_COBRADOS_A_PARTE,
  LISTA_DE_EXTRAS,
  RECURSOS_DO_PLANO,
  RECURSOS_ESCOLHIVEIS,
} from "@/lib/billing/catalogo";

export type Limites = {
  whatsapp: number;
  agentes_ia: number;
  chatbots: number;
  pipelines: number;
  usuarios: number;
};

/** O teto que a rota aceita em cada número. */
export const MAXIMO = 1000;
export const TUDO_NO_MAXIMO: Limites = {
  whatsapp: MAXIMO,
  agentes_ia: MAXIMO,
  chatbots: MAXIMO,
  pipelines: MAXIMO,
  usuarios: MAXIMO,
};
const CHAVES: (keyof Limites)[] = ["whatsapp", "agentes_ia", "chatbots", "pipelines", "usuarios"];

export function daquiDias(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function daquiUmMes(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
}

/** "349,90" → 34990; `null` quando não dá para ler. */
export function emCentavos(valor: string): number | null {
  const cents = Math.round(Number(valor.replace(/\./g, "").replace(",", ".")) * 100);
  return Number.isFinite(cents) && cents >= 0 ? cents : null;
}

export function QuantidadesDoPlano({
  valor,
  base,
  onChange,
}: {
  valor: Limites;
  /** O pacote do Escala, para comparar. */
  base?: Limites;
  onChange: (v: Limites) => void;
}) {
  const t = useT();
  // Rótulos literais em t(): a cerca de i18n recusa t() sobre variável.
  const rotulos: Record<keyof Limites, string> = {
    whatsapp: t("Números de WhatsApp"),
    agentes_ia: t("Agentes de IA"),
    chatbots: t("Chatbots ligados"),
    pipelines: t("Funis"),
    usuarios: t("Usuários"),
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {CHAVES.map((chave) => (
        <div key={chave} className="space-y-1">
          <Label htmlFor={`escala-${chave}`} className="text-xs">
            {rotulos[chave]}
          </Label>
          <Input
            id={`escala-${chave}`}
            type="number"
            min={1}
            max={MAXIMO}
            value={valor[chave]}
            onChange={(e) => onChange({ ...valor, [chave]: Number(e.target.value) })}
          />
          {base ? (
            <p className="text-[11px] text-muted-foreground">
              {t("no Escala")}: {base[chave]}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function RecursosDoPlano({
  desligados,
  onChange,
  disabled,
}: {
  desligados: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
}) {
  const t = useT();
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-semibold">{t("Recursos do plano")}</legend>
      <p className="text-xs text-muted-foreground">
        {t("Tudo começa marcado. Desmarque o que este cliente não vai ter.")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => onChange([])}>
          {t("Marcar todos")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange([...RECURSOS_ESCOLHIVEIS])}
        >
          {t("Desmarcar todos")}
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {RECURSOS_ESCOLHIVEIS.map((r) => (
          <label key={r} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={!desligados.includes(r)}
              data-testid={`recurso-${r}`}
              onChange={(e) =>
                onChange(e.target.checked ? desligados.filter((x) => x !== r) : [...desligados, r])
              }
            />
            {RECURSOS_DO_PLANO[r].nome}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ExtrasDoPlano({
  ligados,
  onChange,
  disabled,
}: {
  ligados: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      {LISTA_DE_EXTRAS.map((extra) => (
        <label key={extra} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            disabled={disabled}
            checked={ligados.includes(extra)}
            data-testid={`extra-${extra}`}
            onChange={(e) =>
              onChange(e.target.checked ? [...ligados, extra] : ligados.filter((x) => x !== extra))
            }
          />
          {EXTRAS_COBRADOS_A_PARTE[extra].nome}
        </label>
      ))}
    </div>
  );
}
