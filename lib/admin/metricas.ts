/**
 * Leitura das métricas do DONO da plataforma (`/admin/metricas`).
 *
 * Tudo vem de funções SQL `fn_admin_metricas_*` (migrations 0484/0485), executáveis
 * SÓ pelo `service_role`: nem `anon` nem `authenticated` alcançam. Quem chama
 * precisa ter passado por `requirePlatformAdmin()` antes — o layout de `/admin`
 * já faz isso, e a página repete o gate por ser a porta dos dados de todas as
 * empresas.
 *
 * "Empresa de teste" = `organizations.settings.excluir_das_metricas = true`. O MRR,
 * o churn e a aquisição a ignoram por padrão; o custo de IA NÃO, porque é dinheiro
 * real gasto.
 *
 * Moedas: receita em centavos de REAL; custo de IA vem em centavos de DÓLAR
 * (`llm_calls.cost_cents`) e só vira real dentro de `fn_admin_metricas_lucro`, com o
 * câmbio que o dono informa. Nenhuma cotação ao vivo.
 */
import { createAdminClient } from "@/lib/supabase/admin";

type RpcResultado = { data: unknown; error: { message: string } | null };
type ClienteComRpc = { rpc: (nome: string, args?: Record<string, unknown>) => Promise<RpcResultado> };

export interface LinhaPorPlano {
  plano: string;
  empresas: number;
  atendentes: number;
  mrr_cents: number;
}
export interface LinhaPorCiclo {
  ciclo: string;
  empresas: number;
  mrr_cents: number;
}
export interface MetricasReceita {
  mrr_cents: number;
  arr_cents: number;
  pagantes: number;
  atendentes_pagos: number;
  ticket_medio_cents: number;
  novas_30d: number;
  cancelamentos_30d: number;
  churn_30d_pct: number;
  por_plano: LinhaPorPlano[];
  por_ciclo: LinhaPorCiclo[];
}
export interface DiaDeCrescimento {
  dia: string;
  novas_empresas: number;
  novas_assinaturas: number;
  cancelamentos: number;
}
export interface MetricasIA {
  chamadas: number;
  /** Centavos de DÓLAR. */
  custo_cents: number;
  tokens_entrada: number;
  tokens_saida: number;
  chamadas_com_erro: number;
  latencia_media_ms: number;
  por_modelo: { modelo: string; chamadas: number; custo_cents: number }[];
  por_empresa: { organization_id: string; chamadas: number; custo_cents: number }[];
}
export interface LinhaDeAquisicao {
  origem: string;
  empresas: number;
}
export interface MetricasLucro {
  mrr_cents: number;
  custo_ia_cents_brl: number;
  cambio_usd_brl: number;
  custos_fixos_cents: number;
  taxas_percentuais_cents: number;
  lucro_liquido_cents: number;
  margem_pct: number | null;
}
export interface CustoDaPlataforma {
  id: string;
  nome: string;
  categoria: string;
  tipo: "fixo_mensal" | "percentual_receita";
  valor_cents: number;
  basis_points: number;
  ativo: boolean;
}

export const SITUACOES = [
  "teste",
  "teste_vencido",
  "pagando",
  "atrasado",
  "pendente",
  "suspenso",
  "cancelado",
  "reembolsado",
  "sem_assinatura",
] as const;
export type Situacao = (typeof SITUACOES)[number];

export const ROTULO_DA_SITUACAO: Record<Situacao, string> = {
  teste: "Em teste grátis",
  teste_vencido: "Teste vencido sem pagar",
  pagando: "Pagando",
  atrasado: "Atrasado",
  pendente: "Pagamento pendente",
  suspenso: "Suspenso (estorno ou contestação)",
  cancelado: "Cancelado",
  reembolsado: "Reembolsado",
  sem_assinatura: "Sem assinatura",
};

export interface ClienteDaMetrica {
  organization_id: string;
  empresa: string;
  nome: string | null;
  email: string | null;
  telefone: string | null;
  plano: string;
  situacao: Situacao;
  mensal_cents: number;
  entrou_em: string;
  cancelou_em: string | null;
  reembolsado_em: string | null;
  /** Gasto de IA no período, em centavos de DÓLAR (como `llm_calls.cost_cents`). */
  ia_usd_cents: number;
}
export interface MetricasClientes {
  resumo_atual: Record<Situacao | "total", number> & { mrr_cents: number };
  no_periodo: {
    cadastros: number;
    assinaturas: number;
    cancelamentos: number;
    reembolsos: number;
    ia_usd_cents: number;
  };
  por_plano: Array<{
    plano: string;
    total: number;
    teste: number;
    pagando: number;
    atrasado: number;
    cancelado: number;
    reembolsado: number;
    mrr_cents: number;
  }>;
  clientes: ClienteDaMetrica[];
  clientes_total: number;
}
export interface FiltroDeClientes {
  desde: Date;
  ate: Date;
  plano: string | null;
  situacao: Situacao | null;
  incluirTeste: boolean;
  limite?: number;
}

/** Período por número de dias (até hoje), com teto de 3 anos. */
export function periodoEmDias(dias: number, agora = new Date()): { desde: Date; ate: Date } {
  const d = Math.min(Math.max(Math.trunc(dias) || 30, 1), 1095);
  return { desde: new Date(agora.getTime() - d * 86_400_000), ate: new Date(agora.getTime() + 60_000) };
}

export function situacaoValida(bruto: string | null | undefined): Situacao | null {
  return (SITUACOES as readonly string[]).includes(bruto ?? "") ? (bruto as Situacao) : null;
}

export type Leitura<T> = { ok: true; dados: T } | { ok: false; motivo: string };

/** Chama uma função `fn_admin_*` pelo `service_role`. Quem chama já provou ser dono da plataforma. */
export async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<Leitura<T>> {
  try {
    const admin = createAdminClient() as unknown as ClienteComRpc;
    const { data, error } = await admin.rpc(nome, args);
    if (error) return { ok: false, motivo: "consulta_falhou" };
    return { ok: true, dados: data as T };
  } catch {
    return { ok: false, motivo: "consulta_indisponivel" };
  }
}

export const lerReceita = (incluirTeste = false) =>
  chamar<MetricasReceita>("fn_admin_metricas_receita", { p_incluir_teste: incluirTeste });

export const lerCrescimento = (dias = 90, incluirTeste = false) =>
  chamar<DiaDeCrescimento[]>("fn_admin_metricas_crescimento", {
    p_dias: Math.min(Math.max(Math.trunc(dias) || 90, 7), 365),
    p_incluir_teste: incluirTeste,
  });

export const lerIA = (dias = 30) =>
  chamar<MetricasIA>("fn_admin_metricas_ia", { p_dias: Math.min(Math.max(Math.trunc(dias) || 30, 1), 365) });

/** Quem usou o sistema: sessão renovada na última hora / 24 h / 7 dias. Nulo se o Auth não expõe o horário. */
export interface UsuariosAtivos {
  agora: number | null;
  hoje: number | null;
  semana: number | null;
}
export const lerUsuariosAtivos = (incluirTeste: boolean) =>
  chamar<UsuariosAtivos>("fn_admin_usuarios_ativos", { p_incluir_teste: incluirTeste });

export const lerClientes = (f: FiltroDeClientes) =>
  chamar<MetricasClientes>("fn_admin_metricas_clientes", {
    p_desde: f.desde.toISOString(),
    p_ate: f.ate.toISOString(),
    p_plano: f.plano,
    p_situacao: f.situacao,
    p_incluir_teste: f.incluirTeste,
    p_limite: f.limite ?? 500,
  });

export const lerAquisicao = (incluirTeste = false) =>
  chamar<LinhaDeAquisicao[]>("fn_admin_metricas_aquisicao", { p_incluir_teste: incluirTeste });

export const lerLucro = (cambioUsdBrl = 5.5) =>
  chamar<MetricasLucro>("fn_admin_metricas_lucro", {
    p_cambio_usd_brl: Number.isFinite(cambioUsdBrl) && cambioUsdBrl > 0 ? cambioUsdBrl : 5.5,
  });

export async function lerCustos(): Promise<Leitura<CustoDaPlataforma[]>> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("platform_custos_fixos" as never)
      .select("id, nome, categoria, tipo, valor_cents, basis_points, ativo")
      .order("created_at", { ascending: true });
    if (error) return { ok: false, motivo: "consulta_falhou" };
    return { ok: true, dados: (data ?? []) as unknown as CustoDaPlataforma[] };
  } catch {
    return { ok: false, motivo: "consulta_indisponivel" };
  }
}

/** Rótulos legíveis das origens gravadas em `org_aquisicao.origem`. */
export const ROTULO_DA_ORIGEM: Record<string, string> = {
  nao_informada: "Não informada",
  google_organico: "Google (busca)",
  anuncio: "Anúncio pago",
  whatsapp: "WhatsApp",
  indicacao: "Indicação",
  direto: "Direto",
};

export const ROTULO_DO_PLANO: Record<string, string> = {
  essencial: "Essencial",
  impulso: "Impulso",
  escala: "Escala",
  desconhecido: "Sem plano",
};

// ---------------------------------------------------------------------------
// Métricas com período exato (migration 0600) — pedido do dono, 19/12/2026:
// "tudo com filtros de data, hora". Lidas pelo Hermes (lib/admin/mcp-do-dono.ts).
// ---------------------------------------------------------------------------

/** O fuso do dono. O Brasil não tem horário de verão desde 2019: -03:00 fixo. */
export const FUSO_DO_DONO = "America/Sao_Paulo";
const DESLOCAMENTO_DO_DONO = "-03:00";
/** O mesmo teto da função do banco: um pouco mais de 3 anos. */
export const PERIODO_MAXIMO_DIAS = 1100;

export type Periodo = { desde: Date; ate: Date };
export type PedidoDePeriodo = { desde?: string | null; ate?: string | null; dias?: number | null };

const SO_DATA = /^\d{4}-\d{2}-\d{2}$/;
const DATA_E_HORA_SEM_FUSO = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
const COM_FUSO = /(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Lê uma data como o dono escreve: "2026-12-01" (o dia inteiro, no horário de
 * Brasília), "2026-12-01T08:30" (hora de Brasília) ou com fuso explícito.
 * `fimDoDia` faz "2026-12-01" como FIM valer até a meia-noite seguinte.
 */
export function lerDataDoDono(bruto: string, fimDoDia = false): Date | null {
  const t = bruto.trim();
  let iso: string;
  if (SO_DATA.test(t)) {
    iso = `${t}T00:00:00${DESLOCAMENTO_DO_DONO}`;
  } else if (DATA_E_HORA_SEM_FUSO.test(t)) {
    iso = `${t.replace(" ", "T")}${t.length === 16 ? ":00" : ""}${DESLOCAMENTO_DO_DONO}`;
  } else if (COM_FUSO.test(t) && /^\d{4}-\d{2}-\d{2}T/.test(t)) {
    iso = t;
  } else {
    return null;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  if (fimDoDia && SO_DATA.test(t)) return new Date(d.getTime() + 86_400_000);
  return d;
}

/**
 * O período que o dono pediu. Sem nada: últimos 30 dias. Com `dias`: os últimos
 * N dias até agora. Com `desde`/`ate`: exatamente isso, o início entra e o fim
 * não ("ate" só com data vale o dia inteiro). Devolve o motivo em português
 * quando o pedido não fecha.
 */
export function periodoDoPedido(
  pedido: PedidoDePeriodo,
  agora = new Date(),
): { ok: true; periodo: Periodo } | { ok: false; motivo: string } {
  const temDatas = Boolean(pedido.desde || pedido.ate);
  if (!temDatas) {
    const dias = Math.trunc(Number(pedido.dias ?? 30));
    if (!Number.isFinite(dias) || dias < 1 || dias > PERIODO_MAXIMO_DIAS) {
      return { ok: false, motivo: `Peça entre 1 e ${PERIODO_MAXIMO_DIAS} dias.` };
    }
    return { ok: true, periodo: { desde: new Date(agora.getTime() - dias * 86_400_000), ate: agora } };
  }
  const desde = pedido.desde ? lerDataDoDono(pedido.desde) : null;
  if (pedido.desde && !desde) return { ok: false, motivo: "Não entendi a data de início. Use 2026-12-01 ou 2026-12-01T08:00." };
  const ate = pedido.ate ? lerDataDoDono(pedido.ate, true) : agora;
  if (!ate) return { ok: false, motivo: "Não entendi a data de fim. Use 2026-12-31 ou 2026-12-31T18:00." };
  const inicio = desde ?? new Date(ate.getTime() - 30 * 86_400_000);
  if (ate.getTime() <= inicio.getTime()) return { ok: false, motivo: "A data de fim precisa ser depois da data de início." };
  if (ate.getTime() - inicio.getTime() > PERIODO_MAXIMO_DIAS * 86_400_000) {
    return { ok: false, motivo: `O período pode ter no máximo ${PERIODO_MAXIMO_DIAS} dias.` };
  }
  return { ok: true, periodo: { desde: inicio, ate } };
}

export const AGRUPAMENTOS = ["hora", "dia", "semana", "mes"] as const;
export type Agrupamento = (typeof AGRUPAMENTOS)[number];

export const CHAVES_DA_SERIE = [
  "cadastros",
  "assinaturas",
  "cancelamentos",
  "reembolsos",
  "ia_chamadas",
  "ia_usd_cents",
  "mensagens_recebidas",
  "mensagens_enviadas",
  "perguntas_da_ajuda",
] as const;
export type ChaveDaSerie = (typeof CHAVES_DA_SERIE)[number];

export type PontoDaSerie = { inicio: string } & Record<ChaveDaSerie, number>;
export type SerieNoTempo =
  | { fuso: string; agrupado_por: Agrupamento; totais: Record<ChaveDaSerie, number>; serie: PontoDaSerie[] }
  | { erro: string; maximo?: number };

export const lerSerie = (p: Periodo, agruparPor: Agrupamento, incluirTeste = false) =>
  chamar<SerieNoTempo>("fn_admin_serie", {
    p_desde: p.desde.toISOString(),
    p_ate: p.ate.toISOString(),
    p_agrupar_por: agruparPor,
    p_fuso: FUSO_DO_DONO,
    p_incluir_teste: incluirTeste,
  });

export interface GastoDeIANoPeriodo {
  chamadas: number;
  custo_usd_cents: number;
  chamadas_sem_preco: number;
  chamadas_com_erro: number;
  tokens_entrada: number;
  tokens_saida: number;
  tokens_cache: number;
  por_modelo: { modelo: string; chamadas: number; custo_usd_cents: number }[];
  por_finalidade: { finalidade: string; chamadas: number; custo_usd_cents: number }[];
  por_empresa: { organization_id: string; empresa: string | null; chamadas: number; custo_usd_cents: number }[];
}

export const lerGastoDeIA = (p: Periodo, incluirTeste = false) =>
  chamar<GastoDeIANoPeriodo | null>("fn_admin_metricas_ia_periodo", {
    p_desde: p.desde.toISOString(),
    p_ate: p.ate.toISOString(),
    p_incluir_teste: incluirTeste,
  });

export interface UsoNoPeriodo {
  empresas_com_conversa: number;
  mensagens_recebidas: number;
  mensagens_enviadas: number;
  mensagens_enviadas_pela_ia: number;
  mensagens_enviadas_por_pessoas: number;
  contatos_novos: number;
  conversas_novas: number;
  leads_novos: number;
  leads_ganhos: number;
  leads_perdidos: number;
  valor_ganho_cents: number;
  casos_abertos: number;
  casos_fechados: number;
  casos_esperando_agora: number;
  perguntas_da_ajuda: number;
  perguntas_da_ajuda_que_pediram_humano: number;
  numeros_whatsapp_conectados_agora: number;
  agentes_publicados_agora: number;
}

export const lerUso = (p: Periodo, incluirTeste = false) =>
  chamar<UsoNoPeriodo | null>("fn_admin_metricas_uso", {
    p_desde: p.desde.toISOString(),
    p_ate: p.ate.toISOString(),
    p_incluir_teste: incluirTeste,
  });

/** Como o período volta para o dono: no horário de Brasília, legível. */
export function periodoLegivel(p: Periodo): { desde: string; ate: string; fuso: string } {
  // Sem Intl com idioma fixo (cerca i18n-a-data-segue-o-idioma): é texto para o
  // assistente do dono, montado à mão no horário de Brasília (-03:00 fixo).
  const f = (d: Date) => {
    const b = new Date(d.getTime() - 3 * 3_600_000);
    const dois = (n: number) => String(n).padStart(2, "0");
    return `${dois(b.getUTCDate())}/${dois(b.getUTCMonth() + 1)}/${b.getUTCFullYear()}, ${dois(b.getUTCHours())}:${dois(b.getUTCMinutes())}`;
  };
  return { desde: f(p.desde), ate: f(p.ate), fuso: "horário de Brasília" };
}
