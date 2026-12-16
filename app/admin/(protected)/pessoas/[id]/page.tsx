import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MOTIVO_LEGIVEL } from "@/lib/admin/asaas-leitura";
import { ROTULO_DA_SITUACAO, ROTULO_DO_PLANO } from "@/lib/admin/metricas";
import { lerHistorico, lerPagamentosDaEmpresa } from "@/lib/admin/painel-do-dono";
import { audit } from "@/lib/audit";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { loadAuthUser } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";
import { formatCentsBRL, formatCentsUSD } from "@/lib/money";

export const metadata = { title: "Histórico do cliente — Admin Plataforma" };
export const dynamic = "force-dynamic";

/** Os nomes que o dono entende para os eventos de cobrança. O que não está aqui aparece cru. */
const EVENTO: Record<string, string> = {
  "assinatura.cancelada": "Assinatura cancelada",
  "reembolso.confirmado": "Reembolso confirmado",
  "plano.alterado": "Plano trocado",
  "plano.troca_pedida": "Troca de plano pedida",
  "billing.plan_change_requested": "Troca de plano pedida",
  "billing.plan_change_canceled": "Troca de plano desistida",
  "billing.plan_changed": "Plano trocado",
  "billing.plan_change_due_run": "Troca de plano aplicada no vencimento",
  "billing.subscription_canceled": "Assinatura cancelada",
  "billing.extras_alterados": "Extras alterados",
  "billing.escala_ativado": "Plano Escala ativado",
};

const STATUS_DO_PAGAMENTO: Record<string, string> = {
  PENDING: "Aguardando",
  RECEIVED: "Recebido",
  CONFIRMED: "Confirmado",
  RECEIVED_IN_CASH: "Recebido em dinheiro",
  OVERDUE: "Vencido",
  REFUNDED: "Estornado",
  REFUND_REQUESTED: "Estorno pedido",
  CHARGEBACK_REQUESTED: "Contestação pedida",
  CHARGEBACK_DISPUTE: "Em contestação",
  DUNNING_REQUESTED: "Em negativação",
};

const FORMA: Record<string, string> = { BOLETO: "Boleto", CREDIT_CARD: "Cartão", PIX: "Pix", UNDEFINED: "A definir" };
const PAPEL: Record<string, string> = { admin: "Administrador", manager: "Gerente", agent: "Atendente", viewer: "Leitor" };

function Linha({ rotulo, valor }: { rotulo: string; valor: string | null | undefined }) {
  return (
    <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-0">
      <span className="text-muted-foreground">{rotulo}</span>
      <span className="text-right font-medium">{valor || "—"}</span>
    </div>
  );
}

/**
 * O histórico de um cliente (pedido do dono, 15/12/2026): quem é, o plano, a
 * situação, os pagamentos no Asaas, a linha do tempo de cobrança e o uso. Não
 * mostra conversa nem mensagem — só contagens (decisão do dono). Toda abertura
 * vira `platform_admin.pessoa_consultada` na auditoria.
 */
export default async function HistoricoDoClientePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePlatformAdmin();
  const usuario = await loadAuthUser();
  const idioma = usuario?.idioma ?? IDIOMA_PADRAO;
  const t = (texto: string) => traduzir(texto, idioma);
  const tag = tagDeIdioma(idioma);
  const data = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(tag) : null);
  const dataHora = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleString(tag, { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : null;

  const { id } = await params;
  const leitura = await lerHistorico(id);
  if (!leitura.ok) {
    return (
      <p role="alert" className="rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-fg">
        {t("Não consegui ler o histórico agora. Tente de novo em instantes.")}
      </p>
    );
  }
  const h = leitura.dados;
  if (!h) notFound();

  void audit({
    action: "platform_admin.pessoa_consultada",
    actorUserId: ctx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: h.empresa.organization_id,
    resourceType: "organization",
    resourceId: h.empresa.organization_id,
    requestId: randomUUID(),
    metadata: { pela: "tela" },
  });

  const pagamentos = await lerPagamentosDaEmpresa(h.clientes_no_asaas);
  const a = h.assinatura;
  const situacao = a?.situacao ?? h.situacao_sem_assinatura ?? "sem_assinatura";
  const iaTotal = h.uso.ia_por_mes.reduce((s, m) => s + Number(m.usd_cents), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/pessoas" className="text-xs text-muted-foreground hover:underline">
            ← {t("Buscar pessoa")}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{h.empresa.empresa}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(ROTULO_DA_SITUACAO[situacao] ?? situacao)}
            {a ? ` · ${ROTULO_DO_PLANO[a.plano] ?? a.plano_nome ?? a.plano}` : ""}
            {h.empresa.empresa_de_teste ? ` · ${t("Empresa de teste")}` : ""}
          </p>
        </div>
        <Link href={`/admin/tenants/${h.empresa.organization_id}`} className="text-sm text-primary hover:underline">
          {t("Abrir a empresa no painel")} →
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Quem é")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Linha rotulo={t("Empresa")} valor={h.empresa.empresa} />
            <Linha rotulo={t("Razão social")} valor={h.empresa.razao_social} />
            <Linha rotulo={t("CPF/CNPJ")} valor={h.empresa.documento} />
            <Linha rotulo={t("Entrou em")} valor={data(h.empresa.entrou_em)} />
            <Linha rotulo={t("Configurou o sistema em")} valor={data(h.empresa.configurou_em)} />
            {h.empresa.suspensa_em ? <Linha rotulo={t("Suspensa em")} valor={data(h.empresa.suspensa_em)} /> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Assinatura")}</CardTitle>
          </CardHeader>
          <CardContent>
            {a ? (
              <>
                <Linha rotulo={t("Situação")} valor={t(ROTULO_DA_SITUACAO[a.situacao] ?? a.situacao)} />
                <Linha rotulo={t("Plano")} valor={ROTULO_DO_PLANO[a.plano] ?? a.plano_nome ?? a.plano} />
                <Linha rotulo={t("Ciclo")} valor={a.ciclo} />
                <Linha rotulo={t("Atendentes")} valor={a.atendentes?.toString()} />
                <Linha
                  rotulo={t("Valor contratado")}
                  valor={a.valor_contratado_cents !== null ? formatCentsBRL(a.valor_contratado_cents) : null}
                />
                <Linha rotulo={t("Assinou em")} valor={data(a.assinou_em)} />
                <Linha rotulo={t("Período pago até")} valor={data(a.periodo_fim)} />
                {a.cancelou_em ? <Linha rotulo={t("Cancelou em")} valor={data(a.cancelou_em)} /> : null}
                {a.reembolsado_em ? <Linha rotulo={t("Reembolsado em")} valor={data(a.reembolsado_em)} /> : null}
                {a.troca_para ? (
                  <Linha
                    rotulo={t("Troca de plano pendente")}
                    valor={`${ROTULO_DO_PLANO[a.troca_para] ?? a.troca_para}${a.troca_efetiva_em ? ` (${data(a.troca_efetiva_em)})` : ""}`}
                  />
                ) : null}
              </>
            ) : (
              <p className="py-4 text-sm text-muted-foreground">{t("Esta empresa não tem assinatura.")}</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Pagamentos no Asaas")}</CardTitle>
          <CardDescription>{t("As cobranças desta empresa, da mais nova para a mais velha.")}</CardDescription>
        </CardHeader>
        <CardContent>
          {!pagamentos.ok ? (
            <p role="alert" className="rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-fg">
              {t(MOTIVO_LEGIVEL[pagamentos.motivo] ?? "Não consegui ler os pagamentos do Asaas agora.")}
            </p>
          ) : pagamentos.dados.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">{t("Nenhuma cobrança no Asaas.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Vencimento")}</TableHead>
                  <TableHead>{t("Pago em")}</TableHead>
                  <TableHead>{t("Situação")}</TableHead>
                  <TableHead>{t("Forma")}</TableHead>
                  <TableHead className="text-right">{t("Valor")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagamentos.dados.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{p.vencimento ? data(`${p.vencimento}T12:00:00`) : "—"}</TableCell>
                    <TableCell>{p.pago_em ? data(`${p.pago_em}T12:00:00`) : "—"}</TableCell>
                    <TableCell>{t(STATUS_DO_PAGAMENTO[p.status ?? ""] ?? p.status ?? "—")}</TableCell>
                    <TableCell>{t(FORMA[p.forma ?? ""] ?? p.forma ?? "—")}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {p.valor === null ? "—" : p.valor.toLocaleString(tag, { style: "currency", currency: "BRL" })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Linha do tempo da cobrança")}</CardTitle>
          </CardHeader>
          <CardContent>
            {h.linha_do_tempo.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">{t("Nada registrado ainda.")}</p>
            ) : (
              <ol className="space-y-2">
                {h.linha_do_tempo.map((e, i) => (
                  <li key={`${e.quando}-${i}`} className="flex justify-between gap-4 text-sm">
                    <span>{t(EVENTO[e.tipo] ?? e.tipo)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{dataHora(e.quando)}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Uso do sistema")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Linha rotulo={t("Contatos")} valor={h.uso.contatos.toLocaleString(tag)} />
            <Linha rotulo={t("Agentes de IA")} valor={h.uso.agentes_de_ia.toLocaleString(tag)} />
            <Linha rotulo={t("Números de WhatsApp")} valor={h.uso.numeros_de_whatsapp.toLocaleString(tag)} />
            <Linha rotulo={t("Conversas nos últimos 30 dias")} valor={h.uso.conversas_ultimos_30_dias.toLocaleString(tag)} />
            <Linha rotulo={t("Gasto de IA (6 meses)")} valor={formatCentsUSD(iaTotal)} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Pessoas da empresa")}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Nome")}</TableHead>
                <TableHead>{t("E-mail")}</TableHead>
                <TableHead>{t("Telefone")}</TableHead>
                <TableHead>{t("Papel")}</TableHead>
                <TableHead>{t("Último acesso")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {h.pessoas.map((p, i) => (
                <TableRow key={`${p.email}-${i}`} className={p.removido_em ? "opacity-60" : undefined}>
                  <TableCell>
                    {p.nome ?? "—"}
                    {p.removido_em ? <span className="ml-2 text-xs text-muted-foreground">({t("removido")})</span> : null}
                  </TableCell>
                  <TableCell className="text-xs">{p.email ?? "—"}</TableCell>
                  <TableCell className="text-xs">{p.telefone ?? "—"}</TableCell>
                  <TableCell>{t(PAPEL[p.papel] ?? p.papel)}</TableCell>
                  <TableCell className="text-xs tabular-nums">{dataHora(p.ultimo_acesso) ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
