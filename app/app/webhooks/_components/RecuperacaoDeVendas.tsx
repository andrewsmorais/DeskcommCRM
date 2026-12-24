"use client";
/**
 * "Ativar recuperação de vendas" — na fonte de loja. Um clique prepara as
 * etapas e os três fluxos (carrinho, Pix/boleto, pagamento confirmado) como
 * rascunho; a pessoa lê as mensagens e liga. Ligar usa o publish de sempre.
 */
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

interface Fluxo {
  id: string;
  nome: string;
  etapa: string;
  status: string;
  ja_existia: boolean;
  mensagens: string[];
}

interface Preparo {
  etapas_criadas: string[];
  fluxos: Fluxo[];
}

function mensagemDoErro(e: unknown, padrao: string): string {
  return e instanceof Error && e.message ? e.message : padrao;
}

export function RecuperacaoDeVendas({ sourceId }: { sourceId: string }) {
  const t = useT();
  const [preparo, setPreparo] = React.useState<Preparo | null>(null);
  const [preparando, setPreparando] = React.useState(false);
  const [ligando, setLigando] = React.useState(false);

  const preparar = async () => {
    setPreparando(true);
    try {
      const res = await apiClient.post<{ data: Preparo }>(
        `/api/v1/webhook-sources/${sourceId}/recuperacao`,
        {},
      );
      setPreparo(res.data);
    } catch (e) {
      toast.error(mensagemDoErro(e, t("Não foi possível preparar a recuperação. Tente de novo.")));
    } finally {
      setPreparando(false);
    }
  };

  const ligar = async () => {
    if (!preparo) return;
    setLigando(true);
    const fluxos = [...preparo.fluxos];
    let falhas = 0;
    for (const [i, fluxo] of fluxos.entries()) {
      if (fluxo.status === "active") continue;
      try {
        await apiClient.post(`/api/v1/ai/followup-flows/${fluxo.id}/publish`, {});
        fluxos[i] = { ...fluxo, status: "active" };
      } catch (e) {
        falhas += 1;
        toast.error(`${fluxo.nome}: ${mensagemDoErro(e, t("não foi possível ligar."))}`);
      }
    }
    setPreparo({ ...preparo, fluxos });
    setLigando(false);
    if (!falhas) toast.success(t("Recuperação de vendas ligada."));
  };

  const faltaLigar = preparo?.fluxos.some((f) => f.status !== "active") ?? false;

  return (
    <section className="space-y-3 rounded-sm border border-border p-3">
      <div>
        <p className="text-sm font-medium text-text">{t("Recuperação de vendas")}</p>
        <p className="text-xs text-muted-foreground">
          {t(
            "Lembra quem abandonou o carrinho ou não pagou o Pix ou o boleto, e confirma o pagamento de quem pagou. Prepara as etapas do funil e as mensagens; você lê antes de ligar. Vale em todos os planos.",
          )}
        </p>
        <Link
          href="/app/vendas-da-loja"
          className="text-xs text-accent underline underline-offset-4"
        >
          {t("Ver quem abandonou, quem gerou Pix ou boleto e quem pagou")}
        </Link>
      </div>

      {!preparo ? (
        <Button type="button" variant="secondary" onClick={preparar} disabled={preparando}>
          {preparando ? t("Preparando…") : t("Ativar recuperação de vendas")}
        </Button>
      ) : (
        <div className="space-y-3">
          {preparo.etapas_criadas.length ? (
            <p className="text-xs text-muted-foreground">
              {t("Etapas criadas no funil:")} {preparo.etapas_criadas.join(", ")}
            </p>
          ) : null}
          {preparo.fluxos.map((fluxo) => (
            <div key={fluxo.id} className="space-y-1 rounded-sm bg-muted p-2">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium text-text">{fluxo.nome}</p>
                <Badge variant={fluxo.status === "active" ? "success" : "neutral"}>
                  {fluxo.status === "active" ? t("Ligado") : t("Rascunho")}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("Começa quando o pedido entra na etapa")} “{fluxo.etapa}”.
              </p>
              {fluxo.mensagens.map((m, i) => (
                <p key={i} className="text-xs whitespace-pre-wrap text-text">
                  {m}
                </p>
              ))}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            {t(
              "As palavras entre chaves viram os dados do pedido (nome, produto, link e Pix). Para mudar um texto, abra o fluxo em Follow-ups. Quem responder sai do lembrete e volta para o atendimento.",
            )}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {faltaLigar ? (
              <Button type="button" onClick={ligar} disabled={ligando}>
                {ligando ? t("Ligando…") : t("Ligar as mensagens")}
              </Button>
            ) : null}
            <Link
              href="/app/ai/followups"
              className="text-sm text-accent underline underline-offset-4"
            >
              {t("Ver em Follow-ups")}
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
