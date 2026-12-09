import Link from "next/link";

import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import type { Indicador, ResumoDoInicio } from "@/lib/inicio/resumo";
import { rotuloDoMes } from "@/lib/inicio/periodo";
import { ArrowDown, ArrowUp, Check, Robot, TrendUp, UserPlus } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/**
 * O desenho da tela Início, separado da leitura (`page.tsx`): recebe os números
 * prontos e só desenha. É o que permite fotografar a tela com dados de exemplo
 * sem banco, e testar o desenho sem servidor.
 */

export interface PropsDoPainel {
  resumo: ResumoDoInicio;
  idioma: Idioma;
  fuso: string;
  primeiroNome: string;
  saudacao: "Bom dia" | "Boa tarde" | "Boa noite";
  limiteWhats: number | null;
  nomeDoPlano: string | null;
}

export function saudacaoDoHorario(fuso: string | null | undefined): "Bom dia" | "Boa tarde" | "Boa noite" {
  let hora = new Date().getUTCHours() - 3;
  try {
    hora = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: fuso || "America/Sao_Paulo",
        hour: "numeric",
        hourCycle: "h23",
      }).format(new Date()),
    );
  } catch {
    // fuso inválido: vale o de São Paulo, já calculado acima
  }
  if (hora >= 5 && hora < 12) return "Bom dia";
  if (hora >= 12 && hora < 18) return "Boa tarde";
  return "Boa noite";
}

function numero(n: number | null, idioma: string): string {
  return n === null ? "—" : new Intl.NumberFormat(idioma).format(n);
}

function reais(cents: number | null, idioma: string, moeda = "BRL"): string {
  if (cents === null) return "—";
  return new Intl.NumberFormat(idioma, { style: "currency", currency: moeda }).format(cents / 100);
}

function Variacao({ v, sobreDestaque, t }: { v: number | null; sobreDestaque?: boolean; t: (s: string) => string }) {
  if (v === null) return null;
  const sobe = v >= 0;
  const Icone = sobe ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-medium",
        sobreDestaque
          ? "bg-accent-foreground/20 text-accent-foreground"
          : sobe
            ? "bg-success-bg text-success"
            : "bg-error-bg text-error",
      )}
      title={t("Comparado com o mesmo trecho do mês passado")}
    >
      <Icone size={12} weight="bold" aria-hidden />
      {Math.abs(v)}%
    </span>
  );
}

function Bloco({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn("rounded-[22px] bg-surface p-5", className)}>{children}</section>;
}

function Indice({
  titulo,
  ind,
  Icone,
  destaque,
  idioma,
  t,
  valorFormatado,
}: {
  titulo: string;
  ind: Indicador;
  Icone: typeof Check;
  destaque?: boolean;
  idioma: string;
  t: (s: string) => string;
  valorFormatado?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[150px] flex-col justify-between rounded-[18px] p-5",
        destaque ? "inicio-destaque text-accent-foreground" : "bg-surface-elevated",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[15px]">{titulo}</span>
        <Icone size={20} aria-hidden />
      </div>
      <div
        className={cn(
          "leading-none font-medium tracking-[-0.02em]",
          // Dinheiro é mais comprido que contagem: menor, para caber no cartão.
          valorFormatado ? "text-[22px] break-words" : "text-[30px]",
        )}
      >
        {valorFormatado ?? numero(ind.valor, idioma)}
      </div>
      <div className="flex items-center gap-2 text-[13px]">
        <Variacao v={ind.variacao} sobreDestaque={destaque} t={t} />
        <span className={destaque ? "text-accent-foreground/80" : "text-text-muted"}>{t("este mês")}</span>
      </div>
    </div>
  );
}

const SITUACAO: Record<"open" | "won" | "lost", { rotulo: string; cor: string }> = {
  open: { rotulo: "Em andamento", cor: "text-warning" },
  won: { rotulo: "Ganho", cor: "text-success" },
  lost: { rotulo: "Perdido", cor: "text-error" },
};

export function PainelDoInicio({
  resumo,
  idioma,
  fuso,
  primeiroNome,
  saudacao,
  limiteWhats,
  nomeDoPlano,
}: PropsDoPainel) {
  const t = (s: string) => traduzir(s, idioma);
  const loc = idioma === "es" ? "es" : "pt-BR";
  const usados = resumo.numeros?.length ?? null;
  const conectados = resumo.numeros?.filter((n) => n.conectado).length ?? 0;
  const maiorMes = Math.max(1, ...(resumo.grafico ?? []).map((m) => m.ia + m.equipe));
  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-[18px]">
      <div>
        <h1 className="text-[34px] leading-tight font-medium tracking-[-0.02em]">
          {saudacao === "Bom dia" ? t("Bom dia") : saudacao === "Boa tarde" ? t("Boa tarde") : t("Boa noite")}
          {primeiroNome ? `, ${primeiroNome}` : ""}
        </h1>
        <p className="mt-1.5 text-text-muted">
          {t("Acompanhe os atendimentos, as vendas e o que os seus agentes estão fazendo.")}
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.05fr_1fr_1fr]">
        <Bloco className="flex flex-col gap-4">
          <div>
            <div className="text-[15px]">{t("Atendimentos no mês")}</div>
            <div className="mt-1 text-[34px] leading-none font-medium tracking-[-0.02em]">
              {numero(resumo.atendimentos.valor, loc)}
            </div>
            <div className="mt-2 flex items-center gap-2 text-[13px] text-text-muted">
              <Variacao v={resumo.atendimentos.variacao} t={t} />
              {resumo.atendimentos.variacao !== null ? t("que no mesmo período do mês passado") : null}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Link
              href="/app/inbox"
              className="flex h-12 items-center justify-center rounded-full bg-[var(--color-ink)] text-[15px] font-medium text-[var(--color-ink-fg)] transition-opacity hover:opacity-90"
            >
              {t("Abrir conversas")}
            </Link>
            <Link
              href="/app/pipelines"
              className="flex h-12 items-center justify-center rounded-full bg-surface-elevated text-[15px] font-medium transition-colors hover:bg-border"
            >
              {t("Ver o funil")}
            </Link>
          </div>
          <div className="rounded-[18px] bg-surface-elevated p-4">
            <div className="text-[15px]">
              {t("Números de WhatsApp")}
              {resumo.numeros ? (
                <span className="text-text-muted">
                  {" "}
                  | {conectados} {conectados === 1 ? t("conectado") : t("conectados")}
                </span>
              ) : null}
            </div>
            {resumo.numeros && resumo.numeros.length > 0 ? (
              <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-2.5">
                {resumo.numeros.map((n) => (
                  <li key={n.id} className="rounded-[14px] bg-surface p-3">
                    <div className="truncate font-medium">{n.nome}</div>
                    <div className="truncate text-[15px]">{n.telefone ?? "—"}</div>
                    <div className={cn("text-[13px]", n.conectado ? "text-success" : "text-error")}>
                      {n.conectado ? t("Conectado") : t("Desconectado")}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-text-muted">
                {resumo.numeros ? (
                  <>
                    {t("Nenhum número ainda.")}{" "}
                    <Link href="/app/connections" className="text-accent underline-offset-2 hover:underline">
                      {t("Conectar um WhatsApp")}
                    </Link>
                  </>
                ) : (
                  "—"
                )}
              </p>
            )}
          </div>
        </Bloco>

        <Bloco className="grid grid-cols-2 gap-3 p-4">
          <Indice titulo={t("Negócios novos")} ind={resumo.leadsNovos} Icone={UserPlus} destaque idioma={loc} t={t} />
          <Indice titulo={t("Vendas fechadas")} ind={resumo.vendas} Icone={Check} idioma={loc} t={t} />
          <Indice titulo={t("Respostas da IA")} ind={resumo.respostasDaIa} Icone={Robot} idioma={loc} t={t} />
          <Indice
            titulo={t("Vendido no mês")}
            ind={{ valor: null, variacao: null }}
            valorFormatado={reais(resumo.vendidoNoMesCents, loc)}
            Icone={TrendUp}
            idioma={loc}
            t={t}
          />
        </Bloco>

        <Bloco className="flex flex-col">
          <h2 className="text-[22px] font-medium tracking-[-0.02em]">{t("Conversas por mês")}</h2>
          <p className="text-[15px] text-text-muted">{t("Quem respondeu: o agente de IA ou a equipe")}</p>
          <div className="mt-4 flex flex-1 flex-col rounded-[18px] bg-surface-elevated p-4">
            <div className="flex items-center justify-between gap-2 text-[15px]">
              <span>{t("Respostas")}</span>
              <span className="flex items-center gap-3 text-[13px]">
                <span className="flex items-center gap-1.5">
                  <span className="inicio-barra-ia size-2.5 rounded-[3px]" aria-hidden />
                  {t("IA")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inicio-barra-equipe size-2.5 rounded-[3px]" aria-hidden />
                  {t("Equipe")}
                </span>
              </span>
            </div>
            {resumo.grafico ? (
              <ol className="mt-4 grid min-h-[190px] flex-1 grid-cols-6 items-end gap-2">
                {resumo.grafico.map((m) => {
                  const total = m.ia + m.equipe;
                  const altura = Math.round((total / maiorMes) * 100);
                  const rotulo = rotuloDoMes(new Date(m.inicio), fuso, loc);
                  return (
                    <li key={m.inicio} className="flex h-full flex-col items-center justify-end gap-2">
                      <div
                        className="flex w-full flex-col justify-end gap-1"
                        style={{ height: `${Math.max(altura, 4)}%` }}
                        title={`${rotulo}: ${m.ia} ${t("da IA")} · ${m.equipe} ${t("da equipe")}`}
                      >
                        {m.ia > 0 ? (
                          <div className="inicio-barra-ia w-full rounded-[8px]" style={{ flexGrow: m.ia }} />
                        ) : null}
                        {m.equipe > 0 ? (
                          <div className="inicio-barra-equipe w-full rounded-[8px]" style={{ flexGrow: m.equipe }} />
                        ) : null}
                        {total === 0 ? <div className="h-1 w-full rounded-full bg-border" /> : null}
                      </div>
                      <span className="text-[13px] text-text-muted">{rotulo}</span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="mt-4 text-sm text-text-muted">—</p>
            )}
          </div>
        </Bloco>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Bloco>
            <h2 className="text-[17px] font-medium">{t("Uso do plano")}</h2>
            {usados !== null && typeof limiteWhats === "number" && limiteWhats > 0 ? (
              <>
                <div className="inicio-trilho-de-uso mt-3 h-2.5 overflow-hidden rounded-full">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${Math.min(100, Math.round((usados / limiteWhats) * 100))}%` }}
                  />
                </div>
                <p className="mt-3 text-[15px]">
                  <strong className="font-medium">{usados}</strong>{" "}
                  <span className="text-text-muted">
                    {t("de")} {limiteWhats} {limiteWhats === 1 ? t("número de WhatsApp") : t("números de WhatsApp")}
                  </span>
                  {nomeDoPlano ? <span className="font-medium"> · {nomeDoPlano}</span> : null}
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-text-muted">
                {usados !== null
                  ? `${usados} ${usados === 1 ? t("número de WhatsApp") : t("números de WhatsApp")}`
                  : "—"}
              </p>
            )}
          </Bloco>

          <Bloco>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[17px] font-medium">{t("Seus agentes")}</h2>
              <Link
                href="/app/ai/agents"
                className="rounded-full bg-surface-elevated px-4 py-1.5 text-[14px] transition-colors hover:bg-border"
              >
                {t("Ver agentes")}
              </Link>
            </div>
            {resumo.agentes && resumo.agentes.length > 0 ? (
              <ul className="mt-4 grid grid-cols-2 gap-3">
                {resumo.agentes.slice(0, 4).map((a, i) => (
                  <li key={a.id}>
                    <Link
                      href={`/app/ai/agents/${a.id}`}
                      className={cn(
                        "flex min-h-[120px] flex-col justify-between rounded-[18px] p-4 transition-opacity hover:opacity-90",
                        i === 1 ? "inicio-destaque text-accent-foreground" : "bg-surface-elevated",
                      )}
                    >
                      <span
                        className={cn(
                          "w-fit rounded-full px-2.5 py-0.5 text-[12px]",
                          i === 1 ? "bg-accent-foreground text-accent" : "bg-surface text-text",
                        )}
                      >
                        {a.ativo ? t("Ativo") : t("Pausado")}
                      </span>
                      <span className="line-clamp-2 text-[15px] font-medium">{a.nome}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-text-muted">{resumo.agentes ? t("Nenhum agente ainda.") : "—"}</p>
            )}
          </Bloco>
        </div>

        <Bloco className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[22px] font-medium tracking-[-0.02em]">{t("Atividades recentes")}</h2>
            <Link
              href="/app/pipelines"
              className="rounded-full border border-border px-4 py-1.5 text-[14px] transition-colors hover:bg-surface-elevated"
            >
              {t("Ver o funil")}
            </Link>
          </div>
          {resumo.atividades && resumo.atividades.length > 0 ? (
            <div className="mt-4 overflow-x-auto rounded-[16px] border border-border">
              <table className="w-full min-w-[620px] text-left text-[15px]">
                <thead className="bg-surface-elevated text-text-muted">
                  <tr>
                    <th className="px-4 py-3 font-normal">{t("Negócio")}</th>
                    <th className="px-4 py-3 font-normal">{t("Atividade")}</th>
                    <th className="px-4 py-3 font-normal">{t("Valor")}</th>
                    <th className="px-4 py-3 font-normal">{t("Situação")}</th>
                    <th className="px-4 py-3 font-normal">{t("Data")}</th>
                  </tr>
                </thead>
                <tbody>
                  {resumo.atividades.map((a) => (
                    <tr key={a.id} className="border-t border-border">
                      <td className="max-w-[220px] truncate px-4 py-3">{a.negocio}</td>
                      <td className="px-4 py-3">{t(a.atividade)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {a.valorCents !== null ? reais(a.valorCents, loc, a.moeda ?? "BRL") : "—"}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {a.situacao ? (
                          <span className={SITUACAO[a.situacao].cor}>● {t(SITUACAO[a.situacao].rotulo)}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {new Intl.DateTimeFormat(loc, {
                          timeZone: fuso,
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        }).format(new Date(a.quando))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-3 text-sm text-text-muted">
              {resumo.atividades ? t("Nada aconteceu no funil ainda.") : "—"}
            </p>
          )}
        </Bloco>
      </div>
    </div>
  );
}
