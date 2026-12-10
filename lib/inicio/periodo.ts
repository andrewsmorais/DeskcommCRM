/**
 * As contas puras da tela Início: onde começa cada mês NO FUSO DA ORGANIZAÇÃO e
 * quanto um número variou de um mês para o outro.
 *
 * O fuso importa: uma loja em São Paulo fecha o mês à meia-noite de lá, e o
 * servidor (UTC) viraria o mês três horas antes — as vendas das 21h às 24h do
 * último dia cairiam no mês seguinte.
 */

const FUSO_PADRAO = "America/Sao_Paulo";

function partesNoFuso(instante: Date, fuso: string): { ano: number; mes: number } {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: fuso, year: "numeric", month: "numeric" })
    .formatToParts(instante)
    .reduce<Record<string, string>>((acc, x) => ((acc[x.type] = x.value), acc), {});
  return { ano: Number(p.year), mes: Number(p.month) };
}

/** Diferença, em minutos, entre o relógio do fuso e o UTC naquele instante. */
function deslocamentoMin(instante: Date, fuso: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  })
    .formatToParts(instante)
    .reduce<Record<string, string>>((acc, x) => ((acc[x.type] = x.value), acc), {});
  const n = (k: string) => Number(p[k] ?? 0);
  const comoUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((comoUtc - instante.getTime()) / 60000);
}

function fusoValido(fuso: string | null | undefined): string {
  if (!fuso) return FUSO_PADRAO;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: fuso });
    return fuso;
  } catch {
    return FUSO_PADRAO;
  }
}

/**
 * O instante (UTC) da meia-noite do dia 1 do mês `deslocamento` meses antes do
 * mês corrente, no fuso. `deslocamento = 0` é o mês corrente; 1 é o anterior.
 */
export function inicioDoMes(agora: Date, fuso: string | null | undefined, deslocamento = 0): Date {
  const f = fusoValido(fuso);
  const { ano, mes } = partesNoFuso(agora, f);
  const total = ano * 12 + (mes - 1) - deslocamento;
  const a = Math.floor(total / 12);
  const m = total % 12;
  // Meia-noite "de parede" tratada como UTC, corrigida pelo deslocamento do
  // fuso NAQUELE instante (horário de verão muda o deslocamento).
  const ingenuo = Date.UTC(a, m, 1, 0, 0);
  const desl = deslocamentoMin(new Date(ingenuo), f);
  return new Date(ingenuo - desl * 60000);
}

/** Rótulo curto do mês ("Jul", "Ago") no idioma pedido, para o gráfico. */
export function rotuloDoMes(instante: Date, fuso: string | null | undefined, idioma = "pt-BR"): string {
  const r = new Intl.DateTimeFormat(idioma, { timeZone: fusoValido(fuso), month: "short" })
    .format(instante)
    .replace(".", "");
  return r.charAt(0).toUpperCase() + r.slice(1);
}

/**
 * Quanto o mês corrente variou sobre o anterior, em pontos percentuais inteiros.
 * `null` quando não há base (mês anterior zerado): "+∞%" não informa nada, e
 * inventar 100% mentiria.
 */
export function variacao(atual: number, anterior: number): number | null {
  if (!Number.isFinite(atual) || !Number.isFinite(anterior) || anterior <= 0) return null;
  return Math.round(((atual - anterior) / anterior) * 100);
}
