/**
 * Cobrança pelo agente — o que é COMUM a todo banco (desenho em
 * docs/superpowers/specs/2026-12-15-cobranca-pelo-agente-design.md).
 *
 *  - criar: a linha nasce ANTES de ir ao banco, e o id dela vai como referência
 *    externa — é assim que o aviso volta para o lead certo;
 *  - mudar de estado: só por transição permitida e com o estado anterior no
 *    `where` (o mesmo aviso chega mais de uma vez, e o aviso e a conferência
 *    podem correr juntos);
 *  - o negócio anda pelas etapas que JÁ existem: link criado → "Aguardando
 *    pagamento" (é onde o follow-up de recuperação se arma, em todos os planos);
 *    pago → "Pago" (a saída da etapa cancela o follow-up sozinha).
 *
 * Tudo pelo service role, sempre com `organization_id` no filtro — a
 * organização vem da conversa do turno ou do token do aviso, nunca do corpo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { moveLeadHandler, updateLeadHandler } from "@/app/api/v1/leads/_handler";
import type { Actor } from "@/lib/api/handlers/types";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { etapaDoEvento, emReais, type EventoDaVenda } from "@/lib/webhooks/plataformas-de-venda";
import { etapasDoFunil, EVENTOS_DE_POS_VENDA } from "@/lib/webhooks/negocio-da-venda";

import { conferirNoBanco, criarNoBanco, type Buscar } from "./bancos";
import {
  avisoDaConexao,
  conexaoDaOrganizacao,
  conexaoDoAgente,
  credencialDaConexao,
  type ConexaoDePagamento,
} from "./conexao";
import { ErroDoBanco } from "./erro";
import { ehProvedorDePagamento, NOME_DO_BANCO, type EstadoDaCobranca } from "./tipos";

/** Abaixo disto o banco recusa ou a taxa come a venda. */
export const VALOR_MINIMO_CENTS = 500;
/** O link vale 24 h — o máximo do checkout do Asaas. */
export const VALIDADE_MINUTOS = 1440;

export type RecusaDaCobranca =
  | "sem_banco"
  | "banco_com_problema"
  | "valor_baixo"
  | "valor_acima_do_teto"
  | "valor_abaixo_do_negocio"
  | "conversa_nao_encontrada"
  | "banco_recusou"
  | "banco_indisponivel"
  | "erro_interno";

export class CobrancaRecusada extends Error {
  constructor(
    readonly codigo: RecusaDaCobranca,
    readonly detalhe: string | null = null,
  ) {
    super(codigo);
    this.name = "CobrancaRecusada";
  }
}

export interface CobrancaParaOAgente {
  id: string;
  link: string;
  valorCents: number;
  descricao: string;
  estado: EstadoDaCobranca;
  expiraEm: string | null;
  pagaEm: string | null;
  reaproveitada: boolean;
}

/** A página para onde o pagador volta depois do checkout. */
export function paginaDeRetorno(): string {
  return `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/pagamento/concluido`;
}

type LinhaDaCobranca = {
  id: string;
  organization_id: string;
  connection_id: string | null;
  provider: string;
  provider_checkout_id: string | null;
  link: string | null;
  amount_cents: number | string;
  description: string;
  contact_id: string | null;
  lead_id: string | null;
  conversation_id: string | null;
  agent_id: string | null;
  status: EstadoDaCobranca;
  paid_at: string | null;
  expires_at: string | null;
  created_at: string;
  recovery_started_at: string | null;
};

const COLUNAS_DA_COBRANCA =
  "id, organization_id, connection_id, provider, provider_checkout_id, link, amount_cents, description, contact_id, lead_id, conversation_id, agent_id, status, paid_at, expires_at, created_at, recovery_started_at";

function paraOAgente(l: LinhaDaCobranca, reaproveitada = false): CobrancaParaOAgente {
  return {
    id: l.id,
    link: l.link ?? "",
    valorCents: Number(l.amount_cents),
    descricao: l.description,
    estado: l.status,
    expiraEm: l.expires_at,
    pagaEm: l.paid_at,
    reaproveitada,
  };
}

/**
 * O piso da cobrança: o MAIOR valor entre os negócios abertos do contato, e não o do
 * mais recente — o agente também abre negócio, e um segundo de R$ 5 virava a régua.
 * Falha de leitura recusa: sem saber o piso, não se cobra.
 */
async function maiorValorAberto(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
): Promise<number> {
  const { data, error } = await admin
    .from("crm_leads")
    .select("value_cents")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("status", "open")
    .order("value_cents", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new CobrancaRecusada("erro_interno");
  return Number((data as { value_cents: number | string | null } | null)?.value_cents ?? 0);
}

/** O negócio aberto mais recente do contato (o que a cobrança acompanha). */
async function negocioDoContato(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
): Promise<{ id: string; pipeline_id: string; stage_id: string; status: string; value_cents: number | null } | null> {
  const { data } = await admin
    .from("crm_leads")
    .select("id, pipeline_id, stage_id, status, value_cents")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("status", "open")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const n = data as {
    id: string;
    pipeline_id: string;
    stage_id: string;
    status: string;
    value_cents: number | string | null;
  } | null;
  return n ? { ...n, value_cents: n.value_cents === null ? null : Number(n.value_cents) } : null;
}

/**
 * Leva o negócio à etapa do evento ("Aguardando pagamento", "Pago"...) e grava
 * os campos que o follow-up e o chatbot usam como variáveis. Falha aqui nunca
 * desfaz a cobrança — só vai para o log.
 */
async function andarComONegocio(
  admin: SupabaseClient,
  p: {
    organizationId: string;
    leadId: string;
    evento: EventoDaVenda;
    actor: Actor;
    campos: Record<string, string>;
    valorCents?: number;
    motivo: string;
  },
): Promise<void> {
  try {
    const { data } = await admin
      .from("crm_leads")
      .select("pipeline_id, stage_id, status, value_cents")
      .eq("organization_id", p.organizationId)
      .eq("id", p.leadId)
      .maybeSingle();
    const negocio = data as {
      pipeline_id: string;
      stage_id: string;
      status: string;
      value_cents: number | string | null;
    } | null;
    if (!negocio) return;
    // O valor que a EQUIPE pôs no negócio não é trocado pelo valor que o agente
    // cobrou (auditoria de 15/12/2026): sobrescrever escondia a diferença quando
    // o cliente convencia o agente a cobrar menos. Só preenche o que está vazio.
    const semValor = negocio.value_cents === null || Number(negocio.value_cents) <= 0;
    // Mesma guarda da captação: negócio ganho só ouve o que é de pós-venda.
    if (negocio.status === "won" && !EVENTOS_DE_POS_VENDA.has(p.evento)) return;
    const ctx = { organization_id: p.organizationId, actor: p.actor, requestId: crypto.randomUUID() };
    await updateLeadHandler(admin, ctx, p.leadId, {
      custom_fields: { ...p.campos, evento_da_venda: p.evento },
      ...(p.valorCents && semValor ? { value_cents: p.valorCents } : {}),
    });
    const etapas = await etapasDoFunil(admin, p.organizationId, negocio.pipeline_id);
    const destino = etapaDoEvento(p.evento, etapas);
    if (!destino || destino === negocio.stage_id) return;
    await moveLeadHandler(admin, ctx, p.leadId, { to_stage_id: destino, reason: p.motivo });
  } catch (err) {
    logger.warn("[pagamentos] negócio não acompanhou a cobrança", {
      organizationId: p.organizationId,
      leadId: p.leadId,
      evento: p.evento,
      erro: err instanceof Error ? err.message.slice(0, 160) : String(err),
    });
  }
}

/**
 * O agente pede um link de pagamento para a conversa em que está.
 *
 * Se já existe link PENDENTE e válido desta conversa com o mesmo valor, devolve
 * ele em vez de criar outro: o modelo às vezes chama a ferramenta duas vezes, e
 * dois links abertos para a mesma compra confundem o cliente.
 */
export async function criarCobrancaParaConversa(
  admin: SupabaseClient,
  p: {
    organizationId: string;
    conversationId: string;
    agentId: string | null;
    valorCents: number;
    descricao: string;
  },
  buscar?: Buscar,
): Promise<CobrancaParaOAgente> {
  const conexao = await conexaoDoAgente(admin, p.organizationId).catch(() => null);
  if (!conexao) throw new CobrancaRecusada("sem_banco");
  if (conexao.estado !== "active") throw new CobrancaRecusada("banco_com_problema", conexao.motivo);
  if (!Number.isInteger(p.valorCents) || p.valorCents < VALOR_MINIMO_CENTS)
    throw new CobrancaRecusada("valor_baixo");
  if (conexao.tetoCents !== null && p.valorCents > conexao.tetoCents)
    throw new CobrancaRecusada("valor_acima_do_teto", emReais(conexao.tetoCents));

  const { data: conversa } = await admin
    .from("conversations")
    .select("id, contact_id")
    .eq("organization_id", p.organizationId)
    .eq("id", p.conversationId)
    .maybeSingle();
  if (!conversa) throw new CobrancaRecusada("conversa_nao_encontrada");
  const contactId = (conversa as { contact_id: string }).contact_id;

  const agora = new Date();
  const { data: aberta } = await admin
    .from("payment_charges")
    .select(COLUNAS_DA_COBRANCA)
    .eq("organization_id", p.organizationId)
    .eq("conversation_id", p.conversationId)
    // Só o link desta CONEXÃO. Depois de trocar a chave (outra conta) ou
    // desconectar e ligar outro banco, o link pendente da conta antiga mandaria
    // o dinheiro para onde a empresa já não recebe — e o CRM nunca confirmaria
    // (auditoria run-6, C1). Desconectar deixa `connection_id` nulo (FK `set null`).
    .eq("connection_id", conexao.id)
    .eq("status", "pending")
    .eq("amount_cents", p.valorCents)
    .gt("expires_at", new Date(agora.getTime() + 30 * 60_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (aberta && (aberta as LinhaDaCobranca).link) return paraOAgente(aberta as LinhaDaCobranca, true);

  const cred = await credencialDaConexao(admin, conexao);
  if (!cred) throw new CobrancaRecusada("banco_com_problema", "chave indisponível");

  const negocio = await negocioDoContato(admin, p.organizationId, contactId);
  const piso = await maiorValorAberto(admin, p.organizationId, contactId);
  // Cobrar MENOS que o valor do negócio não é decisão do agente (auditoria de
  // 15/12/2026): o cliente pode convencer o modelo a gerar um link barato, pagar,
  // e o negócio iria sozinho para "Pago". Desconto passa por uma pessoa.
  if (piso > 0 && p.valorCents < piso) throw new CobrancaRecusada("valor_abaixo_do_negocio", emReais(piso));
  const descricao = p.descricao.trim().slice(0, 200) || "Pagamento";

  const { data: criada, error: erroAoCriar } = await admin
    .from("payment_charges")
    .insert({
      organization_id: p.organizationId,
      connection_id: conexao.id,
      provider: conexao.provedor,
      amount_cents: p.valorCents,
      description: descricao,
      contact_id: contactId,
      lead_id: negocio?.id ?? null,
      conversation_id: p.conversationId,
      agent_id: p.agentId,
      status: "pending",
    })
    .select("id")
    .single();
  if (erroAoCriar || !criada) throw new CobrancaRecusada("erro_interno");
  const id = (criada as { id: string }).id;

  let noBanco: { idNoBanco: string; link: string };
  try {
    noBanco = await criarNoBanco(
      conexao.provedor,
      cred,
      { referencia: id, valorCents: p.valorCents, descricao, validadeMinutos: VALIDADE_MINUTOS },
      paginaDeRetorno(),
      await avisoDaConexao(admin, conexao),
      buscar,
    );
  } catch (err) {
    // A cobrança não existe no banco: a linha some, para não virar pendência fantasma.
    await admin.from("payment_charges").delete().eq("organization_id", p.organizationId).eq("id", id);
    if (err instanceof ErroDoBanco) {
      if (err.codigo === "chave_recusada" || err.codigo === "sem_permissao") {
        await admin
          .from("payment_connections")
          .update({
            status: "error",
            status_reason:
              err.codigo === "chave_recusada"
                ? "O banco recusou a chave da API."
                : "A chave não tem permissão para criar cobrança.",
          })
          .eq("organization_id", p.organizationId)
          .eq("id", conexao.id)
          // Só se a chave ainda é a que foi usada: trocada no meio, a recusa
          // era da antiga, e a conexão nova não pode virar "com problema".
          .eq("api_key_encrypted", cred.versao ?? "");
        throw new CobrancaRecusada("banco_com_problema", err.detalhe);
      }
      if (err.codigo === "indisponivel") throw new CobrancaRecusada("banco_indisponivel");
      throw new CobrancaRecusada("banco_recusou", err.detalhe);
    }
    throw new CobrancaRecusada("erro_interno");
  }

  const expiraEm = new Date(agora.getTime() + VALIDADE_MINUTOS * 60_000).toISOString();
  const { data: gravada } = await admin
    .from("payment_charges")
    .update({ provider_checkout_id: noBanco.idNoBanco, link: noBanco.link, expires_at: expiraEm })
    .eq("organization_id", p.organizationId)
    .eq("id", id)
    .select(COLUNAS_DA_COBRANCA)
    .single();

  void audit({
    action: "pagamento.cobranca_criada",
    organizationId: p.organizationId,
    bypassedRls: true,
    metadata: {
      charge_id: id,
      provider: conexao.provedor,
      amount_cents: p.valorCents,
      lead_id: negocio?.id ?? null,
      conversation_id: p.conversationId,
      agent_id: p.agentId,
    },
  });

  if (negocio) {
    await andarComONegocio(admin, {
      organizationId: p.organizationId,
      leadId: negocio.id,
      evento: "aguardando_pagamento",
      actor: p.agentId
        ? { type: "ai_agent", id: p.agentId, agent_id: p.agentId, role: "ai_operator" }
        : { type: "webhook_source", id: conexao.id },
      campos: {
        plataforma: conexao.provedor,
        link_checkout: noBanco.link,
        valor: emReais(p.valorCents),
        produto: descricao,
      },
      valorCents: p.valorCents,
      motivo: "Link de pagamento enviado pelo agente",
    });
  }

  return paraOAgente(
    (gravada as LinhaDaCobranca | null) ?? {
      id,
      organization_id: p.organizationId,
      connection_id: conexao.id,
      provider: conexao.provedor,
      provider_checkout_id: noBanco.idNoBanco,
      link: noBanco.link,
      amount_cents: p.valorCents,
      description: descricao,
      contact_id: contactId,
      lead_id: negocio?.id ?? null,
      conversation_id: p.conversationId,
      agent_id: p.agentId,
      status: "pending",
      paid_at: null,
      expires_at: expiraEm,
      created_at: agora.toISOString(),
      recovery_started_at: null,
    },
  );
}

/**
 * O agente mandou o link de checkout de um PRODUTO (Kiwify, Cakto, Hotmart,
 * Kirvano — 0592). Não há cobrança no banco: o preço e o link são da empresa. O
 * negócio aberto do contato vai para "Aguardando pagamento" (onde o follow-up de
 * recuperação se arma), e a confirmação chega pelo aviso de venda da plataforma.
 * Devolve `false` quando a conversa não é da organização.
 */
export async function acompanharLinkDeProduto(
  admin: SupabaseClient,
  p: {
    organizationId: string;
    conversationId: string;
    agentId: string | null;
    produto: { id: string; plataforma: string; nome: string; precoCents: number; link: string };
  },
): Promise<boolean> {
  const { data: conversa } = await admin
    .from("conversations")
    .select("id, contact_id")
    .eq("organization_id", p.organizationId)
    .eq("id", p.conversationId)
    .maybeSingle();
  if (!conversa) return false;
  const negocio = await negocioDoContato(admin, p.organizationId, (conversa as { contact_id: string }).contact_id);

  void audit({
    action: "pagamento.link_de_produto_enviado",
    organizationId: p.organizationId,
    bypassedRls: true,
    metadata: {
      produto_id: p.produto.id,
      plataforma: p.produto.plataforma,
      price_cents: p.produto.precoCents,
      lead_id: negocio?.id ?? null,
      conversation_id: p.conversationId,
      agent_id: p.agentId,
    },
  });

  if (negocio) {
    await andarComONegocio(admin, {
      organizationId: p.organizationId,
      leadId: negocio.id,
      evento: "aguardando_pagamento",
      actor: p.agentId
        ? { type: "ai_agent", id: p.agentId, agent_id: p.agentId, role: "ai_operator" }
        : { type: "webhook_source", id: p.produto.id },
      campos: {
        plataforma: p.produto.plataforma,
        link_checkout: p.produto.link,
        valor: emReais(p.produto.precoCents),
        produto: p.produto.nome,
      },
      valorCents: p.produto.precoCents,
      motivo: "Link do produto enviado pelo agente",
    });
  }
  return true;
}

/** Para onde cada estado pode ir. Pago só volta como estorno. */
const TRANSICOES: Record<EstadoDaCobranca, readonly EstadoDaCobranca[]> = {
  pending: ["paid", "expired", "canceled", "refunded"],
  // Aviso fora de ordem: o pagamento pode chegar depois do "venceu".
  expired: ["paid"],
  canceled: ["paid"],
  paid: ["refunded"],
  refunded: [],
};

export function transicaoPermitida(de: EstadoDaCobranca, para: EstadoDaCobranca): boolean {
  return TRANSICOES[de].includes(para);
}

const EVENTO_DO_ESTADO: Partial<Record<EstadoDaCobranca, EventoDaVenda>> = {
  paid: "compra_aprovada",
  refunded: "reembolso",
};

/**
 * Muda o estado de uma cobrança, se a transição vale. Devolve `true` quando
 * mudou. Idempotente: aviso repetido não muda nada a partir do segundo.
 */
export async function aplicarEstado(
  admin: SupabaseClient,
  cobranca: Pick<
    LinhaDaCobranca,
    "id" | "organization_id" | "status" | "lead_id" | "provider" | "amount_cents" | "connection_id"
  >,
  novo: EstadoDaCobranca,
  p: { origem: "aviso" | "conferencia"; idDoPagamento?: string | null },
): Promise<boolean> {
  if (!transicaoPermitida(cobranca.status, novo)) return false;
  const agora = new Date().toISOString();
  const { data, error } = await admin
    .from("payment_charges")
    .update({
      status: novo,
      ...(novo === "paid" ? { paid_at: agora } : {}),
      ...(p.idDoPagamento ? { provider_payment_id: p.idDoPagamento } : {}),
      last_checked_at: agora,
    })
    .eq("organization_id", cobranca.organization_id)
    .eq("id", cobranca.id)
    .eq("status", cobranca.status)
    .select("id");
  if (error || !data || data.length === 0) return false;

  void audit({
    action: "pagamento.cobranca_atualizada",
    organizationId: cobranca.organization_id,
    bypassedRls: true,
    metadata: { charge_id: cobranca.id, de: cobranca.status, para: novo, origem: p.origem },
  });

  const evento = EVENTO_DO_ESTADO[novo];
  if (evento && cobranca.lead_id) {
    await andarComONegocio(admin, {
      organizationId: cobranca.organization_id,
      leadId: cobranca.lead_id,
      evento,
      actor: { type: "webhook_source", id: cobranca.connection_id ?? cobranca.id },
      campos: { plataforma: cobranca.provider },
      motivo:
        novo === "paid"
          ? `Pagamento confirmado pelo ${ehProvedorDePagamento(cobranca.provider) ? NOME_DO_BANCO[cobranca.provider] : "banco"}`
          : "Pagamento estornado",
    });
  }
  return true;
}

/** A cobrança mais recente da conversa, para o agente responder "já caiu?". */
export async function ultimaCobrancaDaConversa(
  admin: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<CobrancaParaOAgente | null> {
  const { data } = await admin
    .from("payment_charges")
    .select(COLUNAS_DA_COBRANCA)
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? paraOAgente(data as LinhaDaCobranca) : null;
}

/**
 * Confere UMA cobrança pendente no banco agora (o agente pergunta, ou o cron).
 * Devolve a cobrança com o estado depois da conferência.
 */
export async function conferirAgora(
  admin: SupabaseClient,
  cobranca: LinhaDaCobranca,
  conexao: ConexaoDePagamento,
  buscar?: Buscar,
): Promise<EstadoDaCobranca> {
  if (cobranca.status !== "pending" || !cobranca.provider_checkout_id) return cobranca.status;
  const cred = await credencialDaConexao(admin, conexao);
  if (!cred) return cobranca.status;
  const r = await conferirNoBanco(
    conexao.provedor,
    cred,
    { idNoBanco: cobranca.provider_checkout_id, referencia: cobranca.id, valorCents: Number(cobranca.amount_cents) },
    buscar,
  );
  const agora = new Date();
  if (r.estado === "paid" || r.estado === "refunded") {
    const mudou = await aplicarEstado(admin, cobranca, r.estado, {
      origem: "conferencia",
      idDoPagamento: r.idDoPagamento,
    });
    return mudou ? r.estado : cobranca.status;
  }
  if (r.estado === "pending" && cobranca.expires_at && Date.parse(cobranca.expires_at) < agora.getTime()) {
    const mudou = await aplicarEstado(admin, cobranca, "expired", { origem: "conferencia" });
    return mudou ? "expired" : cobranca.status;
  }
  await admin
    .from("payment_charges")
    .update({ last_checked_at: agora.toISOString() })
    .eq("organization_id", cobranca.organization_id)
    .eq("id", cobranca.id);
  return cobranca.status;
}

/** Usado pela ferramenta do agente: a última cobrança, conferida no banco se ainda pendente. */
export async function consultarCobrancaDaConversa(
  admin: SupabaseClient,
  organizationId: string,
  conversationId: string,
  buscar?: Buscar,
): Promise<CobrancaParaOAgente | null> {
  const { data } = await admin
    .from("payment_charges")
    .select(COLUNAS_DA_COBRANCA)
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const linha = data as LinhaDaCobranca;
  if (linha.status === "pending" && ehProvedorDePagamento(linha.provider)) {
    // A cobrança é conferida no banco DELA — que pode não ser mais o do agente.
    const conexao = await conexaoDaOrganizacao(admin, organizationId, linha.provider).catch(() => null);
    if (conexao) {
      const estado = await conferirAgora(admin, linha, conexao, buscar);
      return paraOAgente({ ...linha, status: estado, paid_at: estado === "paid" ? new Date().toISOString() : linha.paid_at });
    }
  }
  return paraOAgente(linha);
}

export { COLUNAS_DA_COBRANCA, type LinhaDaCobranca };
