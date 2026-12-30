/**
 * Painel "Vendas da loja" — a leitura das funções da migration 0603 e a conta
 * que a tela mostra.
 *
 * O banco decide a situação de cada pedido; aqui ficam os nomes de gente, a
 * ordem dos cartões, o período e a paginação que vêm da URL. A organização é
 * sempre a da sessão, passada pela página — nunca da URL.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** Na ordem em que o dono da loja quer ver: o dinheiro que falta, o que entrou, o resto. */
export const SITUACOES = [
  "carrinho",
  "aguardando",
  "pago",
  "nao_pago",
  "devolvido",
  "assinatura",
] as const;
export type Situacao = (typeof SITUACOES)[number];

export const NOME_DA_SITUACAO: Record<Situacao, string> = {
  carrinho: "Abandonou o carrinho",
  aguardando: "Gerou Pix ou boleto e não pagou",
  pago: "Pagou",
  nao_pago: "Recusado, vencido ou perdido",
  devolvido: "Reembolso ou contestação",
  assinatura: "Assinatura atrasada ou cancelada",
};

/** Cartões que só aparecem quando há algum pedido neles. */
const SO_COM_PEDIDO: ReadonlySet<Situacao> = new Set(["devolvido", "assinatura"]);

const NOME_DA_LOJA: Record<string, string> = {
  kiwify: "Kiwify",
  cakto: "Cakto",
  hotmart: "Hotmart",
  kirvano: "Kirvano",
  shopify: "Shopify",
  woocommerce: "WooCommerce",
  yampi: "Yampi",
  cartpanda: "CartPanda",
  nuvemshop: "Nuvemshop",
  loja: "Loja",
};

export function nomeDaLoja(plataforma: string | null): string | null {
  if (!plataforma) return null;
  return NOME_DA_LOJA[plataforma.toLowerCase()] ?? plataforma;
}

export const PERIODOS_DO_PAINEL = [7, 30, 90] as const;
export type PeriodoDoPainel = (typeof PERIODOS_DO_PAINEL)[number];
export const PEDIDOS_POR_PAGINA = 50;
/** Teto da URL: além disto o OFFSET só custa banco, e ninguém pagina até lá. */
const PAGINA_MAXIMA = 1000;

const primeiro = (v: unknown) => (Array.isArray(v) ? v[0] : v);

export function periodoDoPainel(valor: unknown): PeriodoDoPainel {
  const n = Number(primeiro(valor));
  return (PERIODOS_DO_PAINEL as readonly number[]).includes(n) ? (n as PeriodoDoPainel) : 30;
}

export function situacaoDaUrl(valor: unknown): Situacao | null {
  const v = primeiro(valor);
  return (SITUACOES as readonly unknown[]).includes(v) ? (v as Situacao) : null;
}

export function paginaDaUrl(valor: unknown): number {
  const n = Number(primeiro(valor));
  return Number.isInteger(n) && n >= 1 ? Math.min(n, PAGINA_MAXIMA) : 1;
}

export interface CartaoDaSituacao {
  situacao: Situacao;
  pedidos: number;
  valorCents: number;
  semValor: number;
}

export interface ResumoDaLoja {
  cartoes: CartaoDaSituacao[];
  total: number;
  semValor: number;
  recuperados: number;
  recuperadoCents: number;
}

type LinhaDoResumo = {
  situacao: string;
  pedidos: number | string;
  valor_cents: number | string;
  sem_valor: number | string;
  recuperados: number | string;
  recuperado_cents: number | string;
};

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;

export function montarResumo(linhas: LinhaDoResumo[]): ResumoDaLoja {
  const por = new Map(linhas.map((l) => [l.situacao, l]));
  const todos = SITUACOES.map((situacao) => {
    const l = por.get(situacao);
    return {
      situacao,
      pedidos: num(l?.pedidos),
      valorCents: num(l?.valor_cents),
      semValor: num(l?.sem_valor),
    };
  });
  return {
    cartoes: todos.filter((c) => c.pedidos > 0 || !SO_COM_PEDIDO.has(c.situacao)),
    total: todos.reduce((t, c) => t + c.pedidos, 0),
    semValor: todos.reduce((t, c) => t + c.semValor, 0),
    recuperados: num(por.get("pago")?.recuperados),
    recuperadoCents: num(por.get("pago")?.recuperado_cents),
  };
}

export interface PedidoDaLoja {
  lead_id: string;
  contact_id: string | null;
  conversation_id: string | null;
  nome: string | null;
  telefone: string | null;
  produto: string | null;
  plataforma: string | null;
  valor_cents: number | null;
  situacao: Situacao;
  recuperado: boolean;
  pago_em: string | null;
  movimentado_em: string;
}

export async function lerPainelDaLoja(
  admin: SupabaseClient,
  organizationId: string,
  filtro: { dias: PeriodoDoPainel; situacao: Situacao | null; pagina: number },
  agora: Date = new Date(),
): Promise<{ resumo: ResumoDaLoja; pedidos: PedidoDaLoja[]; temMais: boolean }> {
  const args = {
    p_org: organizationId,
    p_desde: new Date(agora.getTime() - filtro.dias * 86_400_000).toISOString(),
    p_ate: agora.toISOString(),
  };
  const inicio = (filtro.pagina - 1) * PEDIDOS_POR_PAGINA;
  let lista = admin.rpc("fn_vendas_da_loja" as never, args as never);
  if (filtro.situacao) lista = lista.eq("situacao" as never, filtro.situacao as never);
  // Um a mais que a página: é como se sabe que existe a próxima sem contar tudo.
  const [resumo, pedidos] = await Promise.all([
    admin.rpc("fn_vendas_da_loja_resumo" as never, args as never),
    lista
      .order("movimentado_em" as never, { ascending: false })
      .order("lead_id" as never, { ascending: true })
      .range(inicio, inicio + PEDIDOS_POR_PAGINA),
  ]);
  const erro = (resumo.error ?? pedidos.error) as { message: string } | null;
  if (erro) throw new Error(`fn_vendas_da_loja: ${erro.message}`);
  const linhas = (pedidos.data ?? []) as unknown as PedidoDaLoja[];
  return {
    resumo: montarResumo((resumo.data ?? []) as unknown as LinhaDoResumo[]),
    pedidos: linhas.slice(0, PEDIDOS_POR_PAGINA),
    temMais: linhas.length > PEDIDOS_POR_PAGINA,
  };
}
