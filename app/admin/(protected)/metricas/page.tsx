import Link from "next/link";
import type { ReactNode } from "react";

import { removerCustoDaPlataforma, salvarCustoDaPlataforma } from "@/app/actions/admin/salvarCustoDaPlataforma";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  lerAquisicao,
  lerClientes,
  lerUsuariosAtivos,
  lerCrescimento,
  lerCustos,
  lerIA,
  lerLucro,
  lerReceita,
  periodoEmDias,
  ROTULO_DA_ORIGEM,
  ROTULO_DA_SITUACAO,
  ROTULO_DO_PLANO,
  SITUACOES,
  situacaoValida,
  type Situacao,
} from "@/lib/admin/metricas";
import { lerVisaoGeral } from "@/lib/admin/painel-do-dono";
import { MOTIVO_LEGIVEL } from "@/lib/admin/asaas-leitura";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { loadAuthUser } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";
import { formatCentsBRL, formatCentsUSD } from "@/lib/money";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "@/lib/utils";

import { GraficoDeCrescimento } from "./_grafico-crescimento";
import {
  BarrasDePagamentos,
  LinhaDeCrescimento,
  PizzaDePlanos,
  PizzaDeSituacoes,
  type FatiaDaSituacao,
} from "./_graficos-visao-geral";

export const metadata = { title: "Métricas — Admin Plataforma" };
export const dynamic = "force-dynamic";

const ABAS = [
  { id: "visao", rotulo: "Visão geral" },
  { id: "clientes", rotulo: "Clientes" },
  { id: "receita", rotulo: "Receita" },
  { id: "aquisicao", rotulo: "Aquisição" },
  { id: "ia", rotulo: "IA" },
  { id: "lucro", rotulo: "Custos e lucro" },
] as const;
type AbaId = (typeof ABAS)[number]["id"];

/** Tradutor já ligado ao idioma de quem abriu a tela. */
type Traduz = (texto: string) => string;

const CATEGORIAS = ["servidor", "ia", "dominio", "email", "gateway", "ferramentas", "outros"];

function Indicador({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 pt-6">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{titulo}</p>
        <p className="text-2xl font-semibold tabular-nums">{valor}</p>
        {nota ? <p className="text-xs text-muted-foreground">{nota}</p> : null}
      </CardContent>
    </Card>
  );
}

function Falha({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-fg">
      {children}
    </p>
  );
}

function Vazio({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

const inteiro = (n: number) => n.toLocaleString("pt-BR");

export default async function MetricasPage({
  searchParams,
}: {
  searchParams: Promise<{
    aba?: string;
    teste?: string;
    cambio?: string;
    dias?: string;
    plano?: string;
    situacao?: string;
  }>;
}) {
  // A página é a porta dos dados de TODAS as empresas: o gate se repete aqui,
  // mesmo com o layout de /admin já o fazendo.
  await requirePlatformAdmin();
  const usuario = await loadAuthUser();
  const idioma = usuario?.idioma ?? IDIOMA_PADRAO;
  const t: Traduz = (texto) => traduzir(texto, idioma);

  const sp = await searchParams;
  const aba: AbaId = ABAS.some((a) => a.id === sp.aba) ? (sp.aba as AbaId) : "visao";
  const incluirTeste = sp.teste === "1";
  const cambio = Number((sp.cambio ?? "").replace(",", "."));
  const cambioUsado = Number.isFinite(cambio) && cambio > 0 ? cambio : 5.5;

  const href = (a: AbaId, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ aba: a, ...extra });
    if (incluirTeste && !("teste" in extra)) q.set("teste", "1");
    return `/admin/metricas?${q.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Métricas do negócio")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Receita, clientes, aquisição, custo de IA e lucro estimado de todas as empresas da plataforma.")}
          </p>
        </div>
        <Link
          href={incluirTeste ? `/admin/metricas?aba=${aba}` : `/admin/metricas?aba=${aba}&teste=1`}
          className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          {incluirTeste ? t("Esconder empresas de teste") : t("Incluir empresas de teste")}
        </Link>
      </div>

      {incluirTeste ? (
        <Falha>
          {t("Mostrando também as empresas de teste e homologação. Os números de receita estão inflados por dados de teste.")}
        </Falha>
      ) : null}

      <nav aria-label={t("Abas das métricas")} className="flex flex-wrap gap-1 border-b">
        {ABAS.map((a) => (
          <Link
            key={a.id}
            href={href(a.id)}
            aria-current={a.id === aba ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm transition-colors",
              a.id === aba
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {a.rotulo}
          </Link>
        ))}
      </nav>

      {aba === "visao" ? await AbaVisaoGeral(incluirTeste, t) : null}
      {aba === "clientes" ? await AbaClientes(sp, incluirTeste, t, tagDeIdioma(idioma)) : null}
      {aba === "receita" ? await AbaReceita(incluirTeste, t) : null}
      {aba === "aquisicao" ? await AbaAquisicao(incluirTeste, t) : null}
      {aba === "ia" ? await AbaIA(t) : null}
      {aba === "lucro" ? await AbaLucro(cambioUsado, incluirTeste, t) : null}
    </div>
  );
}

/** Cartão de número grande, com link opcional para a lista filtrada. */
function CartaoGrande({
  titulo,
  valor,
  nota,
  href,
  tom = "neutro",
}: {
  titulo: string;
  valor: string;
  nota?: string;
  href?: string;
  tom?: "neutro" | "bom" | "atencao" | "ruim" | "info";
}) {
  const corDoNumero = {
    neutro: "text-foreground",
    bom: "text-success-fg",
    atencao: "text-warning-fg",
    ruim: "text-destructive",
    info: "text-info-fg",
  }[tom];
  const corpo = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{titulo}</p>
      <p className={cn("text-4xl font-semibold tabular-nums leading-tight", corDoNumero)}>{valor}</p>
      {nota ? <p className="text-xs text-muted-foreground">{nota}</p> : null}
    </>
  );
  const classe = "flex flex-col gap-1 rounded-xl border bg-card p-4";
  return href ? (
    <Link href={href} className={cn(classe, "transition-colors hover:border-primary/50")}>
      {corpo}
    </Link>
  ) : (
    <div className={classe}>{corpo}</div>
  );
}

async function AbaVisaoGeral(incluirTeste: boolean, t: Traduz) {
  const leitura = await lerVisaoGeral(incluirTeste);
  if (!leitura.ok) return <Falha>{t("Não consegui ler os números agora. Tente de novo em instantes.")}</Falha>;
  const v = leitura.dados;
  const s = v.situacoes;
  const lista = (situacao: Situacao) =>
    `/admin/metricas?aba=clientes&dias=1095&situacao=${situacao}${incluirTeste ? "&teste=1" : ""}`;
  const pessoas = (n: number | null | undefined) => (typeof n === "number" ? inteiro(n) : "—");

  const fatias: FatiaDaSituacao[] = [
    { chave: "pagando", rotulo: t("Pagando"), valor: s.pagando ?? 0 },
    { chave: "teste", rotulo: t("Em teste grátis"), valor: s.teste ?? 0 },
    { chave: "atrasado", rotulo: t("Atrasado"), valor: s.atrasado ?? 0 },
    { chave: "teste_vencido", rotulo: t("Teste vencido"), valor: s.teste_vencido ?? 0 },
    { chave: "cancelado", rotulo: t("Cancelado"), valor: s.cancelado ?? 0 },
    { chave: "reembolsado", rotulo: t("Reembolsado"), valor: s.reembolsado ?? 0 },
    {
      chave: "outros",
      rotulo: t("Outros"),
      valor: (s.pendente ?? 0) + (s.suspenso ?? 0) + (s.sem_assinatura ?? 0),
    },
  ];
  const planos = v.por_plano
    .map((p) => ({ rotulo: ROTULO_DO_PLANO[p.plano] ?? p.plano, valor: p.pagando }))
    .sort((a, b) => b.valor - a.valor);
  const recebido12m = v.pagamentos ? v.pagamentos.meses.reduce((soma, m) => soma + m.recebido, 0) : null;
  const mesAtual = v.pagamentos?.meses.at(-1)?.recebido ?? null;
  const reais = (n: number | null) =>
    n === null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <CartaoGrande
          titulo={t("Usando agora")}
          valor={pessoas(v.usuarios?.agora)}
          nota={t("Pessoas com o sistema aberto na última hora")}
          tom="info"
        />
        <CartaoGrande
          titulo={t("Assinaturas ativas")}
          valor={inteiro(s.pagando ?? 0)}
          nota={t("Pagando e em dia")}
          href={lista("pagando")}
          tom="bom"
        />
        <CartaoGrande
          titulo={t("Receita mensal (MRR)")}
          valor={formatCentsBRL(s.mrr_cents ?? 0)}
          nota={t("Soma do mensal de quem está pagando")}
        />
        <CartaoGrande
          titulo={t("Gasto de IA (30 dias)")}
          valor={formatCentsUSD(v.ia_30_dias_usd_cents)}
          nota={t("Em dólar, como a OpenAI cobra")}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <CartaoGrande titulo={t("Em teste grátis")} valor={inteiro(s.teste ?? 0)} href={lista("teste")} tom="info" />
        <CartaoGrande titulo={t("Atrasados")} valor={inteiro(s.atrasado ?? 0)} href={lista("atrasado")} tom="atencao" />
        <CartaoGrande
          titulo={t("Teste vencido")}
          valor={inteiro(s.teste_vencido ?? 0)}
          href={lista("teste_vencido")}
        />
        <CartaoGrande titulo={t("Cancelados")} valor={inteiro(s.cancelado ?? 0)} href={lista("cancelado")} tom="ruim" />
        <CartaoGrande
          titulo={t("Reembolsados")}
          valor={inteiro(s.reembolsado ?? 0)}
          href={lista("reembolsado")}
          tom="ruim"
        />
      </div>

      <p className="text-xs text-muted-foreground">
        {t("Nos últimos 30 dias")}: {inteiro(v.no_mes.cadastros)} {t("cadastros")} ·{" "}
        {inteiro(v.no_mes.assinaturas)} {t("assinaturas")} · {inteiro(v.no_mes.cancelamentos)} {t("cancelamentos")} ·{" "}
        {inteiro(v.no_mes.reembolsos)} {t("reembolsos")} · {t("Total de empresas")}: {inteiro(s.total)}
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Empresas por situação")}</CardTitle>
            <CardDescription>{t("Como estão todas as empresas hoje.")}</CardDescription>
          </CardHeader>
          <CardContent>
            <PizzaDeSituacoes fatias={fatias} vazio={t("Nenhuma empresa ainda.")} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Assinaturas ativas por plano")}</CardTitle>
            <CardDescription>{t("Quais planos as empresas que pagam escolheram.")}</CardDescription>
          </CardHeader>
          <CardContent>
            <PizzaDePlanos planos={planos} vazio={t("Ninguém pagando ainda.")} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Pagamentos recebidos por mês")}</CardTitle>
          <CardDescription>
            {t("O que entrou no Asaas nos últimos 12 meses, pela data do pagamento.")}
            {recebido12m !== null ? ` ${t("Total")}: ${reais(recebido12m)} · ${t("Este mês")}: ${reais(mesAtual)}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {v.pagamentos ? (
            <>
              <BarrasDePagamentos meses={v.pagamentos.meses} nomeDaSerie={t("Recebido")} />
              {!v.pagamentos.completo ? (
                <Falha>{t("Há pagamentos demais para somar aqui; o total está por baixo. Veja o extrato completo no Asaas.")}</Falha>
              ) : null}
            </>
          ) : (
            <Falha>
              {t(MOTIVO_LEGIVEL[v.falhas.pagamentos ?? ""] ?? "Não consegui ler os pagamentos do Asaas agora.")}
            </Falha>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Crescimento por mês")}</CardTitle>
          <CardDescription>{t("Novas empresas, novas assinaturas e cancelamentos nos últimos 12 meses.")}</CardDescription>
        </CardHeader>
        <CardContent>
          {v.crescimento ? (
            <LinhaDeCrescimento
              meses={v.crescimento}
              nomes={{
                empresas: t("Novas empresas"),
                assinaturas: t("Novas assinaturas"),
                cancelamentos: t("Cancelamentos"),
              }}
            />
          ) : (
            <Falha>{t("Não consegui ler o crescimento agora.")}</Falha>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const PERIODOS = [
  { dias: 7, rotulo: "Últimos 7 dias" },
  { dias: 30, rotulo: "Últimos 30 dias" },
  { dias: 90, rotulo: "Últimos 90 dias" },
  { dias: 365, rotulo: "Último ano" },
  { dias: 1095, rotulo: "Desde o começo (3 anos)" },
] as const;

/** As situações em destaque no topo, na ordem em que o dono as lê. */
const CARTOES: Situacao[] = ["teste", "pagando", "atrasado", "teste_vencido", "cancelado", "reembolsado"];

const COR_DA_SITUACAO: Record<Situacao, string> = {
  teste: "bg-info-bg text-info-fg",
  teste_vencido: "bg-muted text-muted-foreground",
  pagando: "bg-success-bg text-success-fg",
  atrasado: "bg-warning-bg text-warning-fg",
  pendente: "bg-muted text-muted-foreground",
  suspenso: "bg-destructive/10 text-destructive",
  cancelado: "bg-destructive/10 text-destructive",
  reembolsado: "bg-destructive/10 text-destructive",
  sem_assinatura: "bg-muted text-muted-foreground",
};

/** Link do WhatsApp do contato; telefone brasileiro sem DDI ganha o 55. */
function linkDoWhatsapp(telefone: string | null): string | null {
  const d = (telefone ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}`;
}

const dataCurta = (iso: string | null, tag: string) => (iso ? new Date(iso).toLocaleDateString(tag) : "—");

async function AbaClientes(
  sp: { dias?: string; plano?: string; situacao?: string },
  incluirTeste: boolean,
  t: Traduz,
  tagDaData: string,
) {
  const diasPedidos = Number(sp.dias);
  const dias = PERIODOS.some((p) => p.dias === diasPedidos) ? diasPedidos : 30;
  const plano = sp.plano && sp.plano !== "todos" ? sp.plano.slice(0, 60) : null;
  const situacao = situacaoValida(sp.situacao);
  const { desde, ate } = periodoEmDias(dias);
  const [leitura, ativos] = await Promise.all([
    lerClientes({ desde, ate, plano, situacao, incluirTeste }),
    lerUsuariosAtivos(incluirTeste),
  ]);
  if (!leitura.ok) return <Falha>{t("Não consegui ler os clientes agora. Tente de novo em instantes.")}</Falha>;
  const r = leitura.dados;
  const pessoas = (n: number | null | undefined) => (typeof n === "number" ? inteiro(n) : "—");

  const filtros = (extra: Record<string, string | null>) => {
    const q = new URLSearchParams({ aba: "clientes", dias: String(dias) });
    if (plano) q.set("plano", plano);
    if (situacao) q.set("situacao", situacao);
    if (incluirTeste) q.set("teste", "1");
    for (const [k, v] of Object.entries(extra)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    return q;
  };
  const planosConhecidos = Array.from(new Set(["essencial", "impulso", "escala", ...r.por_plano.map((l) => l.plano)]));
  const qPlanilha = filtros({ aba: null });

  return (
    <div className="space-y-6">
      <form method="get" action="/admin/metricas" className="flex flex-wrap items-end gap-3 rounded-lg border p-4">
        <input type="hidden" name="aba" value="clientes" />
        {incluirTeste ? <input type="hidden" name="teste" value="1" /> : null}
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">{t("Período")}</span>
          <select name="dias" defaultValue={String(dias)} className="h-9 rounded-md border bg-background px-2">
            {PERIODOS.map((p) => (
              <option key={p.dias} value={p.dias}>
                {t(p.rotulo)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">{t("Plano")}</span>
          <select name="plano" defaultValue={plano ?? "todos"} className="h-9 rounded-md border bg-background px-2">
            <option value="todos">{t("Todos os planos")}</option>
            {planosConhecidos.map((p) => (
              <option key={p} value={p}>
                {ROTULO_DO_PLANO[p] ?? p}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">{t("Situação")}</span>
          <select name="situacao" defaultValue={situacao ?? ""} className="h-9 rounded-md border bg-background px-2">
            <option value="">{t("Todas as situações")}</option>
            {SITUACOES.map((s) => (
              <option key={s} value={s}>
                {t(ROTULO_DA_SITUACAO[s])}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" size="sm">
          {t("Filtrar")}
        </Button>
      </form>

      <div className="grid grid-cols-3 gap-4">
        <Indicador
          titulo={t("Usando agora")}
          valor={pessoas(ativos.ok ? ativos.dados.agora : null)}
          nota={t("Pessoas com o sistema aberto na última hora")}
        />
        <Indicador titulo={t("Usaram hoje")} valor={pessoas(ativos.ok ? ativos.dados.hoje : null)} />
        <Indicador titulo={t("Usaram nos últimos 7 dias")} valor={pessoas(ativos.ok ? ativos.dados.semana : null)} />
      </div>

      <div>
        <p className="mb-2 text-xs text-muted-foreground">
          {t("Situação de hoje de cada empresa")}
          {plano ? ` · ${ROTULO_DO_PLANO[plano] ?? plano}` : ""} · {t("clique para ver a lista")}
        </p>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {CARTOES.map((s) => (
            <Link
              key={s}
              href={`/admin/metricas?${filtros({ situacao: s }).toString()}`}
              aria-current={situacao === s ? "true" : undefined}
              className={cn(
                "rounded-lg border p-3 transition-colors hover:border-primary/50",
                situacao === s && "border-primary",
              )}
            >
              <p className="text-xs text-muted-foreground">{t(ROTULO_DA_SITUACAO[s])}</p>
              <p className="text-2xl font-semibold tabular-nums">{inteiro(r.resumo_atual[s] ?? 0)}</p>
            </Link>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("Total de empresas")}: {inteiro(r.resumo_atual.total)} · {t("Receita mensal de quem está pagando")}:{" "}
          {formatCentsBRL(r.resumo_atual.mrr_cents)}
          {r.resumo_atual.pendente ? ` · ${t("Pagamento pendente")}: ${inteiro(r.resumo_atual.pendente)}` : ""}
          {r.resumo_atual.suspenso ? ` · ${t("Suspensos")}: ${inteiro(r.resumo_atual.suspenso)}` : ""}
          {r.resumo_atual.sem_assinatura ? ` · ${t("Sem assinatura")}: ${inteiro(r.resumo_atual.sem_assinatura)}` : ""}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Indicador titulo={t("Cadastros no período")} valor={inteiro(r.no_periodo.cadastros)} />
        <Indicador titulo={t("Assinaturas no período")} valor={inteiro(r.no_periodo.assinaturas)} />
        <Indicador titulo={t("Cancelamentos no período")} valor={inteiro(r.no_periodo.cancelamentos)} />
        <Indicador titulo={t("Reembolsos no período")} valor={inteiro(r.no_periodo.reembolsos)} />
        <Indicador
          titulo={t("Gasto de IA no período")}
          valor={formatCentsUSD(r.no_periodo.ia_usd_cents)}
          nota={t("Em dólar, como a OpenAI cobra")}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Empresas por plano")}</CardTitle>
          <CardDescription>{t("Quantas estão em cada situação, em cada plano.")}</CardDescription>
        </CardHeader>
        <CardContent>
          {r.por_plano.length === 0 ? (
            <Vazio>{t("Nenhuma empresa ainda.")}</Vazio>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Plano")}</TableHead>
                  <TableHead className="text-right">{t("Total")}</TableHead>
                  <TableHead className="text-right">{t("Em teste grátis")}</TableHead>
                  <TableHead className="text-right">{t("Pagando")}</TableHead>
                  <TableHead className="text-right">{t("Atrasado")}</TableHead>
                  <TableHead className="text-right">{t("Cancelado")}</TableHead>
                  <TableHead className="text-right">{t("Reembolsado")}</TableHead>
                  <TableHead className="text-right">MRR</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.por_plano.map((l) => (
                  <TableRow key={l.plano}>
                    <TableCell>{ROTULO_DO_PLANO[l.plano] ?? l.plano}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(l.total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(l.teste)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(l.pagando)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(l.atrasado)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(l.cancelado)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(l.reembolsado)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCentsBRL(l.mrr_cents)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">
              {t("Lista de clientes")} ({inteiro(r.clientes_total)})
            </CardTitle>
            <CardDescription>
              {situacao === "cancelado"
                ? t("Quem cancelou no período, com o contato para remarketing.")
                : situacao === "reembolsado"
                  ? t("Quem foi reembolsado no período, com o contato para remarketing.")
                  : t("Empresas que entraram no período, com o contato de quem comprou.")}
            </CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <a href={`/api/v1/admin/metricas/clientes?${qPlanilha.toString()}`}>{t("Baixar planilha")}</a>
          </Button>
        </CardHeader>
        <CardContent>
          {r.clientes.length === 0 ? (
            <Vazio>{t("Ninguém com esses filtros.")}</Vazio>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Empresa")}</TableHead>
                  <TableHead>{t("Contato")}</TableHead>
                  <TableHead>{t("Plano")}</TableHead>
                  <TableHead>{t("Situação")}</TableHead>
                  <TableHead className="text-right">{t("Mensal")}</TableHead>
                  <TableHead>{t("Entrou")}</TableHead>
                  <TableHead>{t("Saiu")}</TableHead>
                  <TableHead className="text-right">{t("IA no período")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.clientes.map((c) => {
                  const zap = linkDoWhatsapp(c.telefone);
                  return (
                    <TableRow key={c.organization_id}>
                      <TableCell>
                        <Link href={`/admin/tenants/${c.organization_id}`} className="font-medium hover:underline">
                          {c.empresa}
                        </Link>
                        {c.nome ? <p className="text-xs text-muted-foreground">{c.nome}</p> : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        {c.email ? <p>{c.email}</p> : null}
                        {c.telefone ? (
                          <p>
                            {c.telefone}
                            {zap ? (
                              <>
                                {" · "}
                                <a href={zap} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                                  WhatsApp
                                </a>
                              </>
                            ) : null}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>{ROTULO_DO_PLANO[c.plano] ?? c.plano}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn("border-0", COR_DA_SITUACAO[c.situacao])}>
                          {t(ROTULO_DA_SITUACAO[c.situacao] ?? c.situacao)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCentsBRL(Number(c.mensal_cents))}</TableCell>
                      <TableCell className="tabular-nums">{dataCurta(c.entrou_em, tagDaData)}</TableCell>
                      <TableCell className="tabular-nums">{dataCurta(c.reembolsado_em ?? c.cancelou_em, tagDaData)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCentsUSD(Number(c.ia_usd_cents))}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {r.clientes_total > r.clientes.length ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("Mostrando as mais recentes. A planilha traz até 5.000 linhas.")}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

async function AbaReceita(incluirTeste: boolean, t: Traduz) {
  const [receita, crescimento] = await Promise.all([lerReceita(incluirTeste), lerCrescimento(90, incluirTeste)]);
  if (!receita.ok) return <Falha>{t("Não consegui ler a receita agora. Tente de novo em instantes.")}</Falha>;
  const r = receita.dados;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Indicador titulo="MRR" valor={formatCentsBRL(r.mrr_cents)} nota="Receita recorrente mensal" />
        <Indicador titulo="ARR" valor={formatCentsBRL(r.arr_cents)} nota="MRR × 12" />
        <Indicador titulo="Empresas pagantes" valor={inteiro(r.pagantes)} nota={`${inteiro(r.atendentes_pagos)} atendentes pagos`} />
        <Indicador titulo="Ticket médio" valor={formatCentsBRL(r.ticket_medio_cents)} nota="MRR por empresa pagante" />
        <Indicador titulo="Novas (30 dias)" valor={inteiro(r.novas_30d)} />
        <Indicador titulo="Cancelamentos (30 dias)" valor={inteiro(r.cancelamentos_30d)} />
        <Indicador titulo="Churn (30 dias)" valor={`${r.churn_30d_pct.toLocaleString("pt-BR")}%`} nota="Cancelados ÷ (pagantes + cancelados)" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Plano mais escolhido")}</CardTitle>
            <CardDescription>Empresas e receita por plano.</CardDescription>
          </CardHeader>
          <CardContent>
            {r.por_plano.length === 0 ? (
              <Vazio>{t("Nenhuma assinatura paga ainda.")}</Vazio>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Plano</TableHead>
                    <TableHead className="text-right">Empresas</TableHead>
                    <TableHead className="text-right">Atendentes</TableHead>
                    <TableHead className="text-right">MRR</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.por_plano.map((l) => (
                    <TableRow key={l.plano}>
                      <TableCell>{ROTULO_DO_PLANO[l.plano] ?? l.plano}</TableCell>
                      <TableCell className="text-right tabular-nums">{inteiro(l.empresas)}</TableCell>
                      <TableCell className="text-right tabular-nums">{inteiro(l.atendentes)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCentsBRL(l.mrr_cents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Ciclo mais escolhido")}</CardTitle>
            <CardDescription>{t("Mensal, trimestral ou anual (receita já convertida para mês).")}</CardDescription>
          </CardHeader>
          <CardContent>
            {r.por_ciclo.length === 0 ? (
              <Vazio>{t("Nenhuma assinatura paga ainda.")}</Vazio>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ciclo</TableHead>
                    <TableHead className="text-right">Empresas</TableHead>
                    <TableHead className="text-right">MRR</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.por_ciclo.map((l) => (
                    <TableRow key={l.ciclo}>
                      <TableCell className="capitalize">{l.ciclo}</TableCell>
                      <TableCell className="text-right tabular-nums">{inteiro(l.empresas)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCentsBRL(l.mrr_cents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Novos clientes e cancelamentos — últimos 90 dias")}</CardTitle>
        </CardHeader>
        <CardContent>
          {crescimento.ok ? (
            <GraficoDeCrescimento dados={crescimento.dados} />
          ) : (
            <Falha>{t("Não consegui ler o histórico agora.")}</Falha>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        {t("Empresas de teste e a sua própria conta ficam de fora por padrão (marca")} <code>excluir_das_metricas</code> {t("em")}
        <code> organizations.settings</code>).
      </p>
    </div>
  );
}

async function AbaAquisicao(incluirTeste: boolean, t: Traduz) {
  const aq = await lerAquisicao(incluirTeste);
  if (!aq.ok) return <Falha>{t("Não consegui ler a aquisição agora.")}</Falha>;
  const total = aq.dados.reduce((s, l) => s + l.empresas, 0);
  const semOrigem = aq.dados.length > 0 && aq.dados.every((l) => l.origem === "nao_informada");

  return (
    <div className="space-y-4">
      {semOrigem ? (
        <Falha>
          {t("Nenhuma empresa tem origem registrada. O cadastro ainda não grava de onde a pessoa veio (Google, anúncio, WhatsApp, indicação). Enquanto isso, todas aparecem como \"Não informada\".")}
        </Falha>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("De onde vêm as empresas")}</CardTitle>
          <CardDescription>{t("Origem gravada no cadastro de cada empresa.")}</CardDescription>
        </CardHeader>
        <CardContent>
          {aq.dados.length === 0 ? (
            <Vazio>{t("Nenhuma empresa cadastrada.")}</Vazio>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Origem</TableHead>
                  <TableHead className="text-right">Empresas</TableHead>
                  <TableHead className="text-right">Parcela</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aq.dados.map((l) => (
                  <TableRow key={l.origem}>
                    <TableCell>{ROTULO_DA_ORIGEM[l.origem] ?? l.origem}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(l.empresas)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {total === 0 ? "—" : `${Math.round((100 * l.empresas) / total)}%`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

async function AbaIA(t: Traduz) {
  const ia = await lerIA(30);
  if (!ia.ok) return <Falha>{t("Não consegui ler o uso de IA agora.")}</Falha>;
  const d = ia.dados;

  // Nome da empresa em vez do UUID cru.
  const nomes = new Map<string, string>();
  const ids = d.por_empresa.map((e) => e.organization_id);
  if (ids.length > 0) {
    const { data } = await createAdminClient().from("organizations").select("id, slug, display_name").in("id", ids);
    // Nome de ORGANIZAÇÃO, não de contato: a cadeia de `nomeDoContato` não se aplica.
    for (const org of (data ?? []) as { id: string; slug: string; display_name: string | null }[]) {
      nomes.set(org.id, org.display_name || org.slug);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Indicador titulo="Custo de IA (30 dias)" valor={formatCentsUSD(d.custo_cents)} nota="Em dólar, como a OpenAI cobra" />
        <Indicador titulo="Chamadas" valor={inteiro(d.chamadas)} />
        <Indicador
          titulo="Tokens"
          valor={inteiro(d.tokens_entrada + d.tokens_saida)}
          nota={`${inteiro(d.tokens_entrada)} entrada · ${inteiro(d.tokens_saida)} saída`}
        />
        <Indicador
          titulo="Erros"
          valor={inteiro(d.chamadas_com_erro)}
          nota={`Latência média ${inteiro(d.latencia_media_ms)} ms`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Custo por modelo</CardTitle>
          </CardHeader>
          <CardContent>
            {d.por_modelo.length === 0 ? (
              <Vazio>{t("Sem chamadas no período.")}</Vazio>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Modelo</TableHead>
                    <TableHead className="text-right">Chamadas</TableHead>
                    <TableHead className="text-right">Custo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.por_modelo.map((m) => (
                    <TableRow key={m.modelo}>
                      <TableCell className="font-mono text-xs">{m.modelo}</TableCell>
                      <TableCell className="text-right tabular-nums">{inteiro(m.chamadas)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCentsUSD(m.custo_cents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Custo por empresa (top 20)</CardTitle>
          </CardHeader>
          <CardContent>
            {d.por_empresa.length === 0 ? (
              <Vazio>{t("Sem chamadas no período.")}</Vazio>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Empresa</TableHead>
                    <TableHead className="text-right">Chamadas</TableHead>
                    <TableHead className="text-right">Custo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.por_empresa.map((e) => (
                    <TableRow key={e.organization_id}>
                      <TableCell>{nomes.get(e.organization_id) ?? e.organization_id.slice(0, 8)}</TableCell>
                      <TableCell className="text-right tabular-nums">{inteiro(e.chamadas)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCentsUSD(e.custo_cents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("O custo de IA inclui as empresas de teste: é dinheiro real gasto, mesmo sem receita.")}
      </p>
    </div>
  );
}

async function AbaLucro(cambio: number, incluirTeste: boolean, t: Traduz) {
  const [lucro, custos] = await Promise.all([lerLucro(cambio), lerCustos()]);
  const l = lucro.ok ? lucro.dados : null;
  const negativo = l ? l.lucro_liquido_cents < 0 : false;

  return (
    <div className="space-y-6">
      {!lucro.ok ? <Falha>{t("Não consegui calcular o lucro agora.")}</Falha> : null}
      {l ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Indicador titulo="Receita (MRR)" valor={formatCentsBRL(l.mrr_cents)} />
          <Indicador
            titulo="IA (30 dias, em reais)"
            valor={formatCentsBRL(l.custo_ia_cents_brl)}
            nota={`Câmbio usado: R$ ${l.cambio_usd_brl.toLocaleString("pt-BR")} por US$ 1`}
          />
          <Indicador titulo="Custos fixos" valor={formatCentsBRL(l.custos_fixos_cents)} />
          <Indicador titulo="Taxas sobre a receita" valor={formatCentsBRL(l.taxas_percentuais_cents)} />
          <Card className={cn(negativo && "border-destructive/50")}>
            <CardContent className="space-y-1 pt-6">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{t("Lucro líquido estimado")}</p>
              <p className={cn("text-2xl font-semibold tabular-nums", negativo && "text-destructive")}>
                {formatCentsBRL(l.lucro_liquido_cents)}
              </p>
            </CardContent>
          </Card>
          <Indicador
            titulo="Margem"
            valor={l.margem_pct === null ? "—" : `${l.margem_pct.toLocaleString("pt-BR")}%`}
            nota={l.margem_pct === null ? "Sem receita ainda" : undefined}
          />
        </div>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="aba" value="lucro" />
        {incluirTeste ? <input type="hidden" name="teste" value="1" /> : null}
        <label className="space-y-1 text-xs text-muted-foreground">
          {t("Câmbio (R$ por US$ 1)")}
          <Input name="cambio" defaultValue={String(cambio).replace(".", ",")} className="w-28" inputMode="decimal" />
        </label>
        <Button type="submit" variant="outline" size="sm">
          Recalcular
        </Button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Custos da plataforma</CardTitle>
          <CardDescription>
            {t("Servidor, domínio, e-mail, ferramentas e taxas do gateway. Entram no lucro estimado. O custo de conversa da Meta não entra: quem paga é o cliente.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!custos.ok ? (
            <Falha>{t("Não consegui ler os custos agora.")}</Falha>
          ) : custos.dados.length === 0 ? (
            <Vazio>{t("Nenhum custo lançado ainda. Sem eles, o lucro mostrado considera só a IA.")}</Vazio>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Categoria</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {custos.dados.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>{c.nome}</TableCell>
                    <TableCell className="capitalize">{c.categoria}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{c.tipo === "fixo_mensal" ? "Fixo mensal" : "% da receita"}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.tipo === "fixo_mensal"
                        ? formatCentsBRL(c.valor_cents)
                        : `${(c.basis_points / 100).toLocaleString("pt-BR")}%`}
                    </TableCell>
                    <TableCell className="text-right">
                      <form action={removerCustoDaPlataforma}>
                        <input type="hidden" name="id" value={c.id} />
                        <Button type="submit" variant="ghost" size="sm">
                          Remover
                        </Button>
                      </form>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <form action={salvarCustoDaPlataforma} className="flex flex-wrap items-end gap-2 border-t pt-4">
            <label className="space-y-1 text-xs text-muted-foreground">
              Nome
              <Input name="nome" required maxLength={80} placeholder="Ex.: VPS" className="w-44" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Categoria
              <select name="categoria" className="h-9 rounded-md border bg-background px-2 text-sm">
                {CATEGORIAS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Tipo
              <select name="tipo" className="h-9 rounded-md border bg-background px-2 text-sm">
                <option value="fixo_mensal">Fixo mensal (R$)</option>
                <option value="percentual_receita">% da receita</option>
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Valor (R$ ou %)
              <Input name="valor" required inputMode="decimal" placeholder="Ex.: 89,90 ou 3,49" className="w-32" />
            </label>
            <Button type="submit" size="sm">
              Adicionar custo
            </Button>
          </form>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        {t("Lucro estimado = MRR − IA dos últimos 30 dias (convertida pelo câmbio acima) − custos fixos − taxas sobre a receita. É uma estimativa gerencial, não contabilidade.")}
      </p>
    </div>
  );
}
