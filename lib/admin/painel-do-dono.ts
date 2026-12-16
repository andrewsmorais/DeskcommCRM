/**
 * Painel do dono — a leitura que a TELA de /admin e a PORTA DE LEITURA do
 * assistente do dono (`/api/plataforma/mcp`) compartilham. Uma fonte só: o que
 * o dono vê na tela é o que o assistente responde no Telegram.
 *
 * Quem chama já provou ser dono da plataforma (`requirePlatformAdmin` na tela,
 * `validarChaveDeLeitura` na porta) e é quem AUDITA a consulta — aqui só se lê.
 *
 * Fontes (migration 0590, DIRC — nada copiado):
 *   · busca e histórico: `fn_admin_buscar_pessoa`, `fn_admin_historico_da_empresa`;
 *   · números do topo: `fn_admin_metricas_clientes`, `fn_admin_usuarios_ativos`,
 *     `fn_admin_metricas_crescimento` (lib/admin/metricas.ts);
 *   · dinheiro que entrou: a API do Asaas, ao vivo (lib/admin/asaas-leitura.ts) —
 *     o CRM não guarda cópia das cobranças da plataforma.
 */
import { get, type LeituraAsaas } from "@/lib/admin/asaas-leitura";
import {
  chamar,
  lerClientes,
  lerCrescimento,
  lerUsuariosAtivos,
  periodoEmDias,
  type Leitura,
  type Situacao,
  type UsuariosAtivos,
} from "@/lib/admin/metricas";

// ---------------------------------------------------------------- busca

export type OndeAchou = "empresa" | "documento" | "email" | "nome" | "telefone" | "pagador_asaas";

export interface PessoaEncontrada {
  organization_id: string;
  empresa: string;
  razao_social: string | null;
  documento: string | null;
  entrou_em: string;
  plano: string;
  situacao: Situacao;
  nome: string | null;
  email: string | null;
  telefone: string | null;
  onde: OndeAchou[];
}

export interface ResultadoDaBusca {
  total: number;
  resultados: PessoaEncontrada[];
}

/** Menos que isto não busca (a função do banco devolve vazio de qualquer jeito). */
export const TERMO_MINIMO = 3;
export const TERMO_MAXIMO = 120;

export function termoValido(bruto: string | null | undefined): string | null {
  const t = (bruto ?? "").trim().slice(0, TERMO_MAXIMO);
  return t.length >= TERMO_MINIMO ? t : null;
}

/**
 * Que TIPO de termo foi buscado — vai para a auditoria NO LUGAR do termo. O
 * termo é dado pessoal (CPF, e-mail, telefone) e não deve ser copiado para o
 * log; o tipo basta para saber o que foi feito.
 */
export function tipoDoTermo(termo: string): "email" | "documento" | "telefone" | "texto" {
  if (termo.includes("@")) return "email";
  const digitos = termo.replace(/\D/g, "");
  if (digitos.length >= 11 && digitos.length <= 14 && /^[\d.\-/\s]+$/.test(termo)) return "documento";
  if (digitos.length >= 8 && /^[\d()+\-\s]+$/.test(termo)) return "telefone";
  return "texto";
}

export const buscarPessoas = (termo: string, limite = 20) =>
  chamar<ResultadoDaBusca>("fn_admin_buscar_pessoa", {
    p_termo: termo,
    p_limite: Math.min(Math.max(Math.trunc(limite) || 20, 1), 100),
  });

// ---------------------------------------------------------------- histórico

export interface EventoDaLinhaDoTempo {
  quando: string;
  tipo: string;
  origem: "evento" | "auditoria";
}

export interface HistoricoDaEmpresa {
  empresa: {
    organization_id: string;
    empresa: string;
    razao_social: string | null;
    documento: string | null;
    status: string;
    entrou_em: string;
    configurou_em: string | null;
    suspensa_em: string | null;
    empresa_de_teste: boolean;
  };
  assinatura: {
    situacao: Situacao;
    status: string | null;
    plano: string;
    plano_nome: string | null;
    ciclo: string | null;
    atendentes: number | null;
    valor_contratado_cents: number | null;
    periodo_inicio: string | null;
    periodo_fim: string | null;
    assinou_em: string | null;
    cancelou_em: string | null;
    reembolsado_em: string | null;
    troca_para: string | null;
    troca_tipo: string | null;
    troca_efetiva_em: string | null;
    asaas_assinatura: string | null;
  } | null;
  situacao_sem_assinatura: Situacao | null;
  pessoas: Array<{
    nome: string | null;
    email: string | null;
    telefone: string | null;
    papel: string;
    entrou_em: string;
    ultimo_acesso: string | null;
    removido_em: string | null;
  }>;
  linha_do_tempo: EventoDaLinhaDoTempo[];
  uso: {
    contatos: number;
    agentes_de_ia: number;
    numeros_de_whatsapp: number;
    conversas_ultimos_30_dias: number;
    ia_por_mes: Array<{ mes: string; usd_cents: number }>;
  };
  clientes_no_asaas: string[];
}

export interface PagamentoDaEmpresa {
  id: string;
  valor: number | null;
  status: string | null;
  vencimento: string | null;
  pago_em: string | null;
  forma: string | null;
  descricao: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_DO_CLIENTE_ASAAS = /^cus_[A-Za-z0-9]{1,40}$/;

export async function lerHistorico(orgId: string): Promise<Leitura<HistoricoDaEmpresa | null>> {
  if (!UUID.test(orgId)) return { ok: true, dados: null };
  return chamar<HistoricoDaEmpresa | null>("fn_admin_historico_da_empresa", { p_org: orgId });
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const txt = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/**
 * As cobranças do Asaas dos clientes desta empresa (o id `cus_…` vem do banco,
 * nunca de quem pede). Até 3 clientes e 50 cobranças cada — uma empresa normal
 * tem 1 cliente e poucas dezenas de cobranças.
 */
export async function lerPagamentosDaEmpresa(
  clientes: readonly string[],
): Promise<LeituraAsaas<PagamentoDaEmpresa[]>> {
  const ids = clientes.filter((c) => ID_DO_CLIENTE_ASAAS.test(c)).slice(0, 3);
  const todos: PagamentoDaEmpresa[] = [];
  for (const customer of ids) {
    const r = await get<{ data?: unknown }>("/v3/payments", { customer, limit: 50 });
    if (!r.ok) return r;
    const lista = Array.isArray(r.dados.data) ? (r.dados.data as Record<string, unknown>[]) : [];
    for (const p of lista) {
      todos.push({
        id: txt(p.id) ?? "—",
        valor: num(p.value),
        status: txt(p.status),
        vencimento: txt(p.dueDate),
        pago_em: txt(p.paymentDate) ?? txt(p.clientPaymentDate),
        forma: txt(p.billingType),
        descricao: txt(p.description),
      });
    }
  }
  todos.sort((a, b) => (b.vencimento ?? "").localeCompare(a.vencimento ?? ""));
  return { ok: true, dados: todos };
}

// ---------------------------------------------------------------- visão geral

export interface MesDePagamentos {
  /** "AAAA-MM". */
  mes: string;
  /** Em REAIS (o Asaas fala em reais). */
  recebido: number;
  quantidade: number;
}

/** Status do Asaas que querem dizer "o dinheiro entrou". */
const PAGOS = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"] as const;
const POR_PAGINA = 100;
const PAGINAS_NO_MAXIMO = 20;

export function mesesParaTras(meses: number, agora = new Date()): string[] {
  const out: string[] = [];
  for (let i = meses - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** Soma por mês do que entrou (pela data do pagamento). Meses sem nada aparecem com zero. */
export function somarPorMes(
  pagamentos: ReadonlyArray<{ valor: number | null; pago_em: string | null }>,
  meses: readonly string[],
): MesDePagamentos[] {
  const mapa = new Map(meses.map((m) => [m, { mes: m, recebido: 0, quantidade: 0 }]));
  for (const p of pagamentos) {
    const linha = p.pago_em ? mapa.get(p.pago_em.slice(0, 7)) : undefined;
    if (!linha || p.valor === null) continue;
    linha.recebido = Math.round((linha.recebido + p.valor) * 100) / 100;
    linha.quantidade += 1;
  }
  return Array.from(mapa.values());
}

/**
 * O que entrou no Asaas nos últimos `meses` meses. Lê página a página até
 * `PAGINAS_NO_MAXIMO` por status; `completo = false` avisa que passou do teto e
 * a soma está por baixo (a tela diz isso em vez de mostrar um número errado
 * como se fosse certo).
 */
export async function lerPagamentosPorMes(
  meses = 12,
  agora = new Date(),
): Promise<LeituraAsaas<{ meses: MesDePagamentos[]; completo: boolean }>> {
  const lista = mesesParaTras(meses, agora);
  const desde = `${lista[0]}-01`;
  const pagos: Array<{ valor: number | null; pago_em: string | null }> = [];
  let completo = true;
  for (const status of PAGOS) {
    for (let pagina = 0; ; pagina++) {
      if (pagina >= PAGINAS_NO_MAXIMO) {
        completo = false;
        break;
      }
      const r = await get<{ data?: unknown; hasMore?: unknown }>("/v3/payments", {
        status,
        "paymentDate[ge]": desde,
        limit: POR_PAGINA,
        offset: pagina * POR_PAGINA,
      });
      if (!r.ok) return r;
      const itens = Array.isArray(r.dados.data) ? (r.dados.data as Record<string, unknown>[]) : [];
      for (const p of itens) {
        pagos.push({ valor: num(p.value), pago_em: txt(p.paymentDate) ?? txt(p.clientPaymentDate) });
      }
      if (r.dados.hasMore !== true || itens.length === 0) break;
    }
  }
  return { ok: true, dados: { meses: somarPorMes(pagos, lista), completo } };
}

export interface MesDeCrescimento {
  mes: string;
  novas_empresas: number;
  novas_assinaturas: number;
  cancelamentos: number;
}

/** Junta os dias de `fn_admin_metricas_crescimento` em meses. */
export function crescimentoPorMes(
  dias: ReadonlyArray<{ dia: string; novas_empresas: number; novas_assinaturas: number; cancelamentos: number }>,
  meses: readonly string[],
): MesDeCrescimento[] {
  const mapa = new Map(
    meses.map((m) => [m, { mes: m, novas_empresas: 0, novas_assinaturas: 0, cancelamentos: 0 }]),
  );
  for (const d of dias) {
    const linha = mapa.get(d.dia.slice(0, 7));
    if (!linha) continue;
    linha.novas_empresas += Number(d.novas_empresas) || 0;
    linha.novas_assinaturas += Number(d.novas_assinaturas) || 0;
    linha.cancelamentos += Number(d.cancelamentos) || 0;
  }
  return Array.from(mapa.values());
}

export interface VisaoGeral {
  usuarios: UsuariosAtivos | null;
  situacoes: Record<string, number> & { total: number; mrr_cents: number };
  por_plano: Array<{ plano: string; total: number; pagando: number; teste: number; mrr_cents: number }>;
  ia_30_dias_usd_cents: number;
  no_mes: { cadastros: number; assinaturas: number; cancelamentos: number; reembolsos: number };
  crescimento: MesDeCrescimento[] | null;
  pagamentos: { meses: MesDePagamentos[]; completo: boolean } | null;
  /** Motivo legível de cada parte que não carregou (a tela mostra o resto). */
  falhas: { usuarios?: string; crescimento?: string; pagamentos?: string };
}

/**
 * Os números do topo do painel. Só a leitura dos clientes é obrigatória; o
 * resto degrada em separado (sem Asaas configurado, o painel continua de pé).
 */
export async function lerVisaoGeral(incluirTeste = false, agora = new Date()): Promise<Leitura<VisaoGeral>> {
  const { desde, ate } = periodoEmDias(30, agora);
  const meses = mesesParaTras(12, agora);
  const [clientes, usuarios, crescimento, pagamentos] = await Promise.all([
    lerClientes({ desde, ate, plano: null, situacao: null, incluirTeste, limite: 1 }),
    lerUsuariosAtivos(incluirTeste),
    lerCrescimento(365, incluirTeste),
    lerPagamentosPorMes(12, agora),
  ]);
  if (!clientes.ok) return clientes;
  const r = clientes.dados;
  return {
    ok: true,
    dados: {
      usuarios: usuarios.ok ? usuarios.dados : null,
      situacoes: r.resumo_atual as VisaoGeral["situacoes"],
      por_plano: r.por_plano.map((l) => ({
        plano: l.plano,
        total: l.total,
        pagando: l.pagando,
        teste: l.teste,
        mrr_cents: l.mrr_cents,
      })),
      ia_30_dias_usd_cents: Number(r.no_periodo.ia_usd_cents) || 0,
      no_mes: {
        cadastros: r.no_periodo.cadastros,
        assinaturas: r.no_periodo.assinaturas,
        cancelamentos: r.no_periodo.cancelamentos,
        reembolsos: r.no_periodo.reembolsos,
      },
      crescimento: crescimento.ok ? crescimentoPorMes(crescimento.dados, meses) : null,
      pagamentos: pagamentos.ok ? pagamentos.dados : null,
      falhas: {
        ...(usuarios.ok ? {} : { usuarios: usuarios.motivo }),
        ...(crescimento.ok ? {} : { crescimento: crescimento.motivo }),
        ...(pagamentos.ok ? {} : { pagamentos: pagamentos.motivo }),
      },
    },
  };
}

// ---------------------------------------------------------------- para fora da tela

/**
 * CPF/CNPJ com o miolo escondido, para o que sai do painel (o assistente no
 * Telegram). A tela mostra inteiro; a mensagem de chat não precisa.
 * "123.456.789-09" → "***.456.789-**"; "12.345.678/0001-90" → "**.345.678/****-**".
 */
export function mascararDocumento(doc: string | null): string | null {
  if (!doc) return null;
  const d = doc.replace(/\D/g, "");
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  if (d.length === 14) return `**.${d.slice(2, 5)}.${d.slice(5, 8)}/****-**`;
  return d.length > 4 ? `${"*".repeat(d.length - 4)}${d.slice(-4)}` : "****";
}
