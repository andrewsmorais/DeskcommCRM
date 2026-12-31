/**
 * QUEM JÁ PAGOU NÃO RECEBE LEMBRETE DE PAGAMENTO (auditoria run-11, F1 e F3).
 *
 * A saída da etapa (`lib/followup/saida-da-etapa.ts`) cancela o lembrete do
 * PRÓPRIO negócio. Não basta: a pessoa gera o Pix (pedido A, lembrete armado),
 * desiste e paga no cartão (pedido B). Para a loja são dois pedidos, para o CRM
 * dois negócios, e A continua em "Aguardando pagamento" — cobrando quem pagou.
 *
 * Duas portas, a mesma régua:
 *   - `encerrarRecuperacaoDeQuemPagou`: na hora em que o aviso de compra
 *     aprovada chega. Libera a vaga de follow-up do contato (há um vivo por
 *     contato), senão a mensagem de "pagamento confirmado" não entraria;
 *   - `recuperacaoJaPaga`: no motor, antes de CADA passo do lembrete. É a
 *     garantia: cobre o aviso fora de ordem e a corrida entre os dois.
 *
 * NA DÚVIDA, NÃO COBRA. Perder um lembrete é uma venda a menos; cobrar quem
 * pagou é um cliente a menos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ehEtapaDeRecuperacao } from "@/lib/billing/followup-pelo-chatbot";
import { normalizar } from "@/lib/webhooks/plataformas-de-venda";

/** O que a fila mostra ao operador. */
export const MOTIVO_JA_PAGOU = "O cliente já pagou esta compra";

/**
 * Pagamento feito até este tempo ANTES de o lembrete nascer ainda o cancela: é
 * o aviso de Pix que a loja reenviou tarde. Acima disso, é compra nova.
 */
export const FOLGA_DO_AVISO_ATRASADO_MS = 6 * 3_600_000;

/** Vendem um produto por checkout; as demais são lojas, com cesta. */
const PLATAFORMAS_DE_PRODUTO = new Set(["kiwify", "cakto", "hotmart", "kirvano"]);

export interface Compra {
  plataforma: string | null;
  produto: string | null;
}

const base = (produto: string) => normalizar(produto).replace(/ e mais \d+$/, "");

/**
 * A compra paga cobre este carrinho/Pix? Na loja, a cesta paga substitui a
 * abandonada mesmo com itens diferentes. Em plataforma de curso, cada produto é
 * uma venda. Sem o nome do produto num dos lados, cobre.
 */
export function mesmaCompra(pendente: Compra, paga: Compra): boolean {
  if (!pendente.produto || !paga.produto) return true;
  if (
    pendente.plataforma &&
    pendente.plataforma === paga.plataforma &&
    !PLATAFORMAS_DE_PRODUTO.has(pendente.plataforma)
  )
    return true;
  return base(pendente.produto) === base(paga.produto);
}

const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export function compraDosCampos(campos: Record<string, unknown> | null | undefined): Compra {
  return { plataforma: texto(campos?.plataforma), produto: texto(campos?.produto) };
}

/** O negócio foi pago, pelo estado ou pelo último aviso da loja? */
export function negocioJaPago(negocio: {
  status?: string | null;
  custom_fields?: Record<string, unknown> | null;
}): boolean {
  if (negocio.status === "won") return true;
  const evento = negocio.custom_fields?.evento_da_venda;
  return evento === "compra_aprovada" || evento === "assinatura_renovada";
}

interface Pendente {
  leadId: string;
  contactId: string | null;
  /** Quando o negócio entrou na etapa atual. */
  desde: string | null;
  pago: boolean;
  compra: Compra;
}

/**
 * O negócio de loja que armou esta inscrição, ou `null` quando ela não é
 * lembrete de carrinho/Pix. Erro de leitura LANÇA.
 */
async function pendenteDaInscricao(
  admin: SupabaseClient,
  organizationId: string,
  inscricao: { id: string; pointer_id: string },
): Promise<Pendente | null> {
  const { data: pointer, error: pErr } = await admin
    .from("followup_flow_pointers")
    .select("trigger_config")
    .eq("organization_id", organizationId)
    .eq("id", inscricao.pointer_id)
    .maybeSingle();
  if (pErr) throw new Error(pErr.message);
  const gatilho = (pointer as { trigger_config?: { kind?: unknown; params?: { stage_id?: unknown } } } | null)
    ?.trigger_config;
  if (gatilho?.kind !== "stage_change" || typeof gatilho.params?.stage_id !== "string") return null;

  const { data: etapa, error: eErr } = await admin
    .from("crm_stages")
    .select("name")
    .eq("organization_id", organizationId)
    .eq("id", gatilho.params.stage_id)
    .maybeSingle();
  if (eErr) throw new Error(eErr.message);
  if (!ehEtapaDeRecuperacao((etapa as { name?: string } | null)?.name)) return null;

  const { data: origem, error: oErr } = await admin
    .from("followup_enrollment_events")
    .select("payload")
    .eq("organization_id", organizationId)
    .eq("enrollment_id", inscricao.id)
    .eq("event_type", "enrolled_by_stage_change")
    .limit(1)
    .maybeSingle();
  if (oErr) throw new Error(oErr.message);
  const leadId = (origem as { payload?: { lead_id?: unknown } } | null)?.payload?.lead_id;
  if (typeof leadId !== "string") return null;

  const { data: lead, error: lErr } = await admin
    .from("crm_leads")
    .select("id, contact_id, status, stage_changed_at, custom_fields")
    .eq("organization_id", organizationId)
    .eq("id", leadId)
    .maybeSingle();
  if (lErr) throw new Error(lErr.message);
  const l = lead as {
    contact_id: string | null;
    status: string | null;
    stage_changed_at: string | null;
    custom_fields: Record<string, unknown> | null;
  } | null;
  // Só negócio que veio de aviso de venda: card movido à mão pela equipe para
  // "Aguardando pagamento" não é compra que a loja possa ter confirmado.
  if (!l || typeof l.custom_fields?.evento_da_venda !== "string") return null;
  return {
    leadId,
    contactId: l.contact_id,
    desde: l.stage_changed_at,
    pago: negocioJaPago(l),
    compra: compraDosCampos(l.custom_fields),
  };
}

/** Antes de cada passo: este lembrete cobra uma compra que já foi paga? */
export async function recuperacaoJaPaga(
  admin: SupabaseClient,
  organizationId: string,
  inscricao: { id: string; pointer_id: string },
): Promise<boolean> {
  const pendente = await pendenteDaInscricao(admin, organizationId, inscricao);
  if (!pendente) return false;
  if (pendente.pago) return true;
  if (!pendente.contactId) return false;

  const { data, error } = await admin
    .from("crm_leads")
    .select("id, stage_changed_at, custom_fields")
    .eq("organization_id", organizationId)
    .eq("contact_id", pendente.contactId)
    .eq("custom_fields->>evento_da_venda", "compra_aprovada")
    .order("stage_changed_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const desde = Date.parse(pendente.desde ?? "");
  return ((data ?? []) as Array<{
    stage_changed_at: string | null;
    custom_fields: Record<string, unknown> | null;
  }>).some((paga) => {
    if (!mesmaCompra(pendente.compra, compraDosCampos(paga.custom_fields))) return false;
    const quando = Date.parse(paga.stage_changed_at ?? "");
    // Sem uma das datas não dá para provar que a compra paga é a antiga.
    if (!Number.isFinite(quando) || !Number.isFinite(desde)) return true;
    return quando >= desde - FOLGA_DO_AVISO_ATRASADO_MS;
  });
}

const STATUS_VIVOS = ["active", "waiting_reply", "dormente"];

/** O aviso de compra aprovada chegou: os lembretes desta compra param. Devolve quantos. */
export async function encerrarRecuperacaoDeQuemPagou(
  admin: SupabaseClient,
  p: {
    organizationId: string;
    contactId: string;
    compra: Compra;
    /**
     * O negócio que o aviso atualiza, quando já existe. Se ele JÁ estava pago, o
     * aviso é repetição (a loja reavisa o pedido a cada entrega), e não pode
     * calar o lembrete de um carrinho novo da mesma pessoa.
     */
    negocioId?: string;
  },
): Promise<number> {
  if (p.negocioId) {
    const { data: negocio, error: nErr } = await admin
      .from("crm_leads")
      .select("status, custom_fields")
      .eq("organization_id", p.organizationId)
      .eq("id", p.negocioId)
      .maybeSingle();
    if (nErr) throw new Error(nErr.message);
    if (negocio && negocioJaPago(negocio as Parameters<typeof negocioJaPago>[0])) return 0;
  }
  const { data, error } = await admin
    .from("followup_enrollments")
    .select("id, pointer_id")
    .eq("organization_id", p.organizationId)
    .eq("contact_id", p.contactId)
    .in("status", STATUS_VIVOS);
  if (error) throw new Error(error.message);
  let encerradas = 0;
  for (const inscricao of (data ?? []) as Array<{ id: string; pointer_id: string }>) {
    const pendente = await pendenteDaInscricao(admin, p.organizationId, inscricao);
    if (!pendente || !mesmaCompra(pendente.compra, p.compra)) continue;
    const agora = new Date().toISOString();
    const { data: tocadas, error: uErr } = await admin
      .from("followup_enrollments")
      .update({
        status: "cancelled",
        cancel_reason: MOTIVO_JA_PAGOU,
        next_eval_at: null,
        claimed_until: null,
        completed_at: agora,
        updated_at: agora,
      })
      .eq("organization_id", p.organizationId)
      .eq("id", inscricao.id)
      .in("status", STATUS_VIVOS)
      .select("id");
    if (uErr) throw new Error(uErr.message);
    encerradas += (tocadas ?? []).length;
  }
  return encerradas;
}
