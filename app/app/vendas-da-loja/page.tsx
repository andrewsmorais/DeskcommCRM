/**
 * Análise → Vendas da loja. Quem abandonou o carrinho, quem gerou Pix ou boleto
 * e quem pagou, com o atalho para a conversa de cada pessoa.
 *
 * Os dados são os avisos que a loja já manda (menu Webhooks) e as cobranças do
 * agente; a conta é da `fn_vendas_da_loja` (migration 0603).
 *
 * `manager`: a lista traz nome e telefone de todos os compradores da empresa,
 * sem recorte por atendente — a mesma régua do histórico de avisos.
 */
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import {
  lerPainelDaLoja,
  NOME_DA_SITUACAO,
  nomeDaLoja,
  paginaDaUrl,
  PERIODOS_DO_PAINEL,
  periodoDoPainel,
  situacaoDaUrl,
  type Situacao,
} from "@/lib/vendas/painel-da-loja";

export const metadata = { title: "Vendas da loja" };
export const dynamic = "force-dynamic";

const COR: Record<Situacao, "success" | "warning" | "error" | "neutral"> = {
  carrinho: "neutral",
  aguardando: "warning",
  pago: "success",
  nao_pago: "error",
  devolvido: "error",
  assinatura: "warning",
};

export default async function VendasDaLojaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }

  const url = await searchParams;
  const dias = periodoDoPainel(url.dias);
  const situacao = situacaoDaUrl(url.situacao);
  const pagina = paginaDaUrl(url.pagina);

  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);
  const tag = tagDeIdioma(idioma);
  const fuso = fusoUtilizavel(activeOrg.timezone);
  const dinheiro = (cents: number) =>
    (cents / 100).toLocaleString(tag, { style: "currency", currency: "BRL" });
  const quando = (iso: string) =>
    new Date(iso).toLocaleString(tag, {
      timeZone: fuso,
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  const endereco = (p: { dias?: number; situacao?: Situacao | null; pagina?: number }) => {
    const q = new URLSearchParams({ dias: String(p.dias ?? dias) });
    const s = p.situacao === undefined ? situacao : p.situacao;
    if (s) q.set("situacao", s);
    if (p.pagina && p.pagina > 1) q.set("pagina", String(p.pagina));
    return `/app/vendas-da-loja?${q.toString()}`;
  };

  let painel: Awaited<ReturnType<typeof lerPainelDaLoja>> | null = null;
  try {
    painel = await lerPainelDaLoja(createAdminClient(), activeOrg.orgId, { dias, situacao, pagina });
  } catch (err) {
    logger.error("[vendas-da-loja] painel não pôde ser lido", {
      organizationId: activeOrg.orgId,
      erro: err instanceof Error ? err.message.slice(0, 200) : String(err),
    });
  }

  return (
    <div
      data-superficie="clara"
      className="-m-6 flex min-h-[calc(100%+3rem)] flex-col gap-6 bg-bg p-6 text-text"
    >
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("Vendas da loja")}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {t(
            "Quem abandonou o carrinho, quem gerou Pix ou boleto e quem pagou. Clique num cartão para ver só aquelas pessoas.",
          )}
        </p>
      </header>

      <nav aria-label={t("Período")} className="flex flex-wrap gap-2">
        {PERIODOS_DO_PAINEL.map((p) => (
          <Link
            key={p}
            href={endereco({ dias: p })}
            aria-current={p === dias ? "page" : undefined}
            className={
              p === dias
                ? "rounded-full bg-primary px-3 py-1 text-sm font-medium text-primary-foreground"
                : "rounded-full border px-3 py-1 text-sm text-muted-foreground hover:bg-muted"
            }
          >
            {t(`Últimos ${p} dias`)}
          </Link>
        ))}
      </nav>

      {!painel ? (
        <p role="alert" className="rounded-md border p-4 text-sm">
          {t("Não foi possível ler as vendas agora. Tente de novo em alguns minutos.")}
        </p>
      ) : painel.resumo.total === 0 ? (
        <div className="space-y-2 rounded-md border p-6 text-sm">
          <p className="font-medium">{t("Nenhum pedido da loja neste período.")}</p>
          <p className="text-muted-foreground">
            {t(
              "Os pedidos aparecem aqui sozinhos depois que a loja está ligada em Webhooks › Receber dados.",
            )}
          </p>
          <Link
            href="/app/webhooks"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("Ligar a minha loja")}
          </Link>
        </div>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {painel.resumo.cartoes.map((c) => (
              <li key={c.situacao}>
                <Link
                  href={endereco({ situacao: c.situacao === situacao ? null : c.situacao })}
                  aria-current={c.situacao === situacao ? "true" : undefined}
                  data-testid={`cartao-${c.situacao}`}
                  className={`flex h-full flex-col gap-1 rounded-md border bg-surface p-4 hover:bg-muted ${
                    c.situacao === situacao ? "border-primary ring-1 ring-primary" : ""
                  }`}
                >
                  <span className="text-sm text-muted-foreground">
                    {t(NOME_DA_SITUACAO[c.situacao])}
                  </span>
                  <span className="text-2xl font-semibold tabular-nums">
                    {c.pedidos.toLocaleString(tag)}
                  </span>
                  <span className="text-sm tabular-nums">{dinheiro(c.valorCents)}</span>
                </Link>
              </li>
            ))}
          </ul>

          {painel.resumo.recuperados > 0 ? (
            <p
              data-testid="recuperados"
              className="rounded-md bg-success-bg p-4 text-sm text-success-fg"
            >
              <strong>
                {painel.resumo.recuperados.toLocaleString(tag)}{" "}
                {painel.resumo.recuperados === 1
                  ? t("carrinho recuperado")
                  : t("carrinhos recuperados")}
                {" · "}
                {dinheiro(painel.resumo.recuperadoCents)}
              </strong>
              {" — "}
              {t("abandonou o carrinho e pagou 30 minutos depois ou mais.")}
            </p>
          ) : null}

          {situacao ? (
            <p className="text-sm">
              {t("Mostrando só:")} <strong>{t(NOME_DA_SITUACAO[situacao])}</strong>
              {" · "}
              <Link
                href={endereco({ situacao: null })}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {t("Ver todos")}
              </Link>
            </p>
          ) : null}

          {painel.pedidos.length === 0 ? (
            <p className="rounded-md border p-6 text-sm">{t("Ninguém nesta situação no período.")}</p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t("Cliente")}</th>
                    <th className="px-3 py-2 font-medium">{t("Produto")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("Valor")}</th>
                    <th className="px-3 py-2 font-medium">{t("Situação")}</th>
                    <th className="px-3 py-2 font-medium">{t("Última movimentação")}</th>
                    <th className="px-3 py-2 font-medium">
                      <span className="sr-only">{t("Abrir")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {painel.pedidos.map((p) => (
                    <tr key={p.lead_id} className="border-t align-top">
                      <td className="px-3 py-2">
                        <div className="font-medium">{p.nome ?? "—"}</div>
                        {p.telefone ? (
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {p.telefone}
                          </div>
                        ) : null}
                      </td>
                      <td className="max-w-[260px] px-3 py-2">
                        <div className="truncate" title={p.produto ?? undefined}>
                          {p.produto ?? "—"}
                        </div>
                        {nomeDaLoja(p.plataforma) ? (
                          <div className="text-xs text-muted-foreground">
                            {nomeDaLoja(p.plataforma)}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {p.valor_cents ? dinheiro(Number(p.valor_cents)) : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={COR[p.situacao]}>{t(NOME_DA_SITUACAO[p.situacao])}</Badge>
                          {p.recuperado ? <Badge>{t("Recuperado")}</Badge> : null}
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                        {quando(p.movimentado_em)}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Link
                          href={
                            p.conversation_id
                              ? `/app/inbox?id=${p.conversation_id}`
                              : `/app/leads/${p.lead_id}`
                          }
                          className="font-medium text-primary underline-offset-4 hover:underline"
                        >
                          {p.conversation_id ? t("Abrir conversa") : t("Ver no funil")}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagina > 1 || painel.temMais ? (
            <nav aria-label={t("Páginas")} className="flex gap-4 text-sm">
              {pagina > 1 ? (
                <Link
                  href={endereco({ pagina: pagina - 1 })}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  {t("Página anterior")}
                </Link>
              ) : null}
              {painel.temMais ? (
                <Link
                  href={endereco({ pagina: pagina + 1 })}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  {t("Próxima página")}
                </Link>
              ) : null}
            </nav>
          ) : null}

          <section className="max-w-3xl space-y-2 text-sm text-muted-foreground">
            <h2 className="text-base font-medium text-text">{t("Como ler estes números")}</h2>
            <p>
              {t(
                "Cada pedido aparece uma vez, na situação em que está hoje. Quem gerou o Pix e pagou sai de “não pagou” e vai para “Pagou”. O período conta pela última movimentação do pedido.",
              )}
            </p>
            {painel.resumo.semValor > 0 ? (
              <p data-testid="sem-valor">
                {t("Pedidos sem valor informado pela plataforma, que não entram na soma em reais:")}{" "}
                {painel.resumo.semValor.toLocaleString(tag)}.
              </p>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
