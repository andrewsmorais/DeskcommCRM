"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import {
  aplicarNasInstrucoes,
  EMOJIS,
  ESCOLHAS_PADRAO,
  type EscolhasDeConversa,
  lerTrecho,
  linkValido,
  MOMENTOS_DO_LINK,
  TAMANHOS,
  TONS,
} from "@/lib/ai/agents/jeito-de-conversar";
import { cn } from "@/lib/utils";

/**
 * Os dois quadros didáticos do agente (pedido do dono em 09/12/2026, no espírito
 * da Umbler Talk): "Jeito de falar" e "Quando mandar o link".
 *
 * O quadro não guarda nada à parte: o botão escreve um trecho nas instruções do
 * agente (o campo logo abaixo), entre marcas, e a pessoa vê o texto que a IA vai
 * ler. Salvar e publicar seguem o caminho de sempre do editor. A regra pura —
 * montar, ler de volta e trocar o trecho — mora em
 * `lib/ai/agents/jeito-de-conversar.ts`, com teste.
 */
export function JeitoDeConversar({
  instrucoes,
  disabled,
  onAplicar,
}: {
  instrucoes: string;
  disabled: boolean;
  onAplicar: (novas: string) => void;
}) {
  const t = useT();
  const jaAplicado = useMemo(() => lerTrecho(instrucoes), [instrucoes]);
  const [e, setE] = useState<EscolhasDeConversa>(() => jaAplicado ?? ESCOLHAS_PADRAO);
  const [aviso, setAviso] = useState("");
  const set = (p: Partial<EscolhasDeConversa>) => {
    setE((prev) => ({ ...prev, ...p }));
    setAviso("");
  };
  const tom = TONS.find((x) => x.id === e.tom)!;
  const linkInvalido = e.link.trim() !== "" && !linkValido(e.link);

  function aplicar() {
    if (linkInvalido) return;
    onAplicar(aplicarNasInstrucoes(instrucoes, e, t));
    setAviso(
      jaAplicado
        ? t("Instruções atualizadas. Salve o rascunho para não perder a mudança.")
        : t("O jeito de conversar entrou no fim das instruções. Salve o rascunho para não perder a mudança."),
    );
  }

  return (
    <Card className="space-y-5 p-4" data-testid="jeito-de-conversar">
      <div>
        <h3 className="text-sm font-medium">{t("Jeito de falar")}</h3>
        <p className="text-xs text-muted-foreground">
          {t("Escolha como o agente conversa. O exemplo mostra como ele responderia.")}
        </p>
      </div>

      <fieldset disabled={disabled} className="space-y-4">
        <legend className="sr-only">{t("Tom da conversa")}</legend>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("Tom da conversa")}>
          {TONS.map((x) => (
            <label
              key={x.id}
              className={cn(
                "flex cursor-pointer flex-col gap-1 rounded-[14px] border p-3 text-sm transition-colors",
                e.tom === x.id ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-elevated",
              )}
            >
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="radio"
                  name="tom-do-agente"
                  value={x.id}
                  aria-label={t(x.rotulo)}
                  aria-describedby={`tom-${x.id}-descricao`}
                  checked={e.tom === x.id}
                  onChange={() => set({ tom: x.id })}
                />
                {t(x.rotulo)}
              </span>
              <span id={`tom-${x.id}-descricao`} className="text-xs text-muted-foreground">{t(x.descricao)}</span>
            </label>
          ))}
        </div>

        <div className="rounded-[14px] bg-surface-elevated p-3 text-sm" aria-live="polite">
          <span className="text-xs text-muted-foreground">{t("Exemplo de resposta")}</span>
          <p className="mt-1">{t(tom.exemplo)}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="text-xs font-medium">{t("Emojis")}</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Emojis")}>
              {EMOJIS.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={e.emoji === x.id}
                  onClick={() => set({ emoji: x.id })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs transition-colors",
                    e.emoji === x.id
                      ? "border-transparent bg-[var(--color-ink)] text-[var(--color-ink-fg)]"
                      : "border-border hover:bg-surface-elevated",
                  )}
                >
                  {t(x.rotulo)}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs font-medium">{t("Tamanho das respostas")}</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Tamanho das respostas")}>
              {TAMANHOS.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={e.tamanho === x.id}
                  onClick={() => set({ tamanho: x.id })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs transition-colors",
                    e.tamanho === x.id
                      ? "border-transparent bg-[var(--color-ink)] text-[var(--color-ink-fg)]"
                      : "border-border hover:bg-surface-elevated",
                  )}
                >
                  {t(x.rotulo)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <div>
            <h3 className="text-sm font-medium">{t("Quando mandar o link")}</h3>
            <p className="text-xs text-muted-foreground">
              {t("Cole o link que o agente pode enviar (pagamento, agenda, catálogo) e escolha em que momento ele manda. Sem link, o agente não inventa nenhum.")}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label className="space-y-1 text-xs font-medium">
              <span>{t("Link")}</span>
              <Input
                type="url"
                inputMode="url"
                placeholder="https://"
                value={e.link}
                onChange={(ev) => set({ link: ev.target.value })}
                aria-invalid={linkInvalido}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{t("O que é esse link")}</span>
              <Input
                placeholder={t("ex.: pagamento")}
                maxLength={80}
                value={e.oQueELink}
                onChange={(ev) => set({ oQueELink: ev.target.value })}
              />
            </label>
          </div>
          {linkInvalido ? (
            <p role="alert" className="text-xs text-destructive">
              {t("O link precisa começar com https:// (ou http://) e não pode ter espaços.")}
            </p>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("Quando mandar o link")}>
            {MOMENTOS_DO_LINK.map((x) => (
              <label
                key={x.id}
                className={cn(
                  "flex cursor-pointer items-start gap-2 rounded-[14px] border p-3 text-sm transition-colors",
                  !e.link.trim() && "opacity-60",
                  e.momento === x.id ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-elevated",
                )}
              >
                <input
                  type="radio"
                  name="momento-do-link"
                  value={x.id}
                  className="mt-1"
                  checked={e.momento === x.id}
                  onChange={() => set({ momento: x.id })}
                />
                <span>{t(x.rotulo)}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={aplicar} disabled={disabled || linkInvalido}>
            {jaAplicado ? t("Atualizar nas instruções") : t("Colocar nas instruções")}
          </Button>
          {aviso ? (
            <p role="status" className="text-xs text-muted-foreground">
              {aviso}
            </p>
          ) : null}
        </div>
      </fieldset>
    </Card>
  );
}
