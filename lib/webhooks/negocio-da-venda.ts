/**
 * O negócio de um pedido da Kiwify/Cakto anda de etapa a cada aviso — um
 * negócio por pedido (decisão do dono do produto, 23/10/2026).
 *
 * A rota de captação chama isto quando o aviso é de um pedido que JÁ tem
 * negócio (mesma chave `plataforma:pedido`, ou o carrinho abandonado da mesma
 * pessoa e produto que virou compra). Pelos mesmos handlers da tela:
 *   - `updateLeadHandler` mescla os campos do aviso (evento, produto, link,
 *     valor) — é o que o chatbot recebe como variáveis;
 *   - `moveLeadHandler` leva o negócio à etapa com o nome do evento ("Pago",
 *     "Aguardando pagamento"...), e emite `lead.stage_changed` — o gatilho das
 *     automações que mandam o chatbot ("Iniciar chatbot").
 *
 * Mover que o funil recusa (negócio encerrado num funil que não reabre) não
 * derruba a captação: os campos já foram gravados, e o motivo vai para o log.
 *
 * NEGÓCIO GANHO SÓ OUVE AVISO DE PÓS-VENDA (auditoria de 21/11/2026). Antes,
 * todo aviso era aplicado sem olhar o estado: um carrinho abandonado da mesma
 * pessoa e produto (no formato do Wix sem número de pedido a chave é a mesma)
 * mesclava campos e movia o negócio ganho para a etapa do carrinho — e o
 * gatilho de etapa o reabria. Agora, com o negócio ganho, só reembolso,
 * chargeback, eventos de assinatura e a própria compra aprovada mexem nele.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { moveLeadHandler, updateLeadHandler } from "@/app/api/v1/leads/_handler";
import { ApiError } from "@/lib/api/types";
import { logger } from "@/lib/logger";
import { negocioJaPago } from "@/lib/vendas/compra-paga";
import { etapaDoEvento, type AvisoDeVenda, type EventoDaVenda } from "./plataformas-de-venda";

/** O que ainda vale para um negócio já ganho: o que acontece DEPOIS da venda. */
export const EVENTOS_DE_POS_VENDA: ReadonlySet<EventoDaVenda> = new Set<EventoDaVenda>([
  "compra_aprovada",
  "reembolso",
  "chargeback",
  "assinatura_cancelada",
  "assinatura_atrasada",
  "assinatura_renovada",
]);

export type Etapa = { id: string; name: string; is_won?: boolean; is_archived?: boolean };

export async function etapasDoFunil(
  admin: SupabaseClient,
  organizationId: string,
  pipelineId: string | null,
): Promise<Etapa[]> {
  if (!pipelineId) return [];
  const { data } = await admin
    .from("crm_stages")
    .select("id, name, is_won, is_archived")
    .eq("organization_id", organizationId)
    .eq("pipeline_id", pipelineId);
  return ((data ?? []) as Etapa[]).map((e) => ({
    id: String(e.id),
    name: String(e.name),
    is_won: e.is_won === true,
    is_archived: e.is_archived === true,
  }));
}

/** Quantas vezes o aviso relê o negócio quando outra escrita passou na frente. */
const TENTATIVAS = 3;

/** Recusa por corrida: outra escrita mudou o negócio entre a leitura e o mover. */
function perdeuACorrida(err: unknown): boolean {
  return err instanceof ApiError && err.code === "lead_stage_changed_concurrent";
}

/**
 * `falhou` = o aviso NÃO foi aplicado por motivo passageiro: a rota responde 503
 * e a loja reenvia. Antes o conflito de escrita era engolido com 200, e uma
 * "compra aprovada" que chegasse junto de outro aviso se perdia para sempre
 * (run-11, F5). Recusa de regra do funil (4xx) segue sem reenvio: repetir não
 * muda a resposta.
 */
export async function atualizarNegocioDaVenda(
  admin: SupabaseClient,
  ctx: { organizationId: string; webhookSourceId: string; requestId: string },
  leadId: string,
  venda: AvisoDeVenda,
  etapas: Etapa[],
): Promise<{ movido: boolean; falhou?: true }> {
  const handlerCtx = {
    organization_id: ctx.organizationId,
    actor: { type: "webhook_source" as const, id: ctx.webhookSourceId },
    requestId: ctx.requestId,
  };
  for (let tentativa = 1; ; tentativa++) {
    const { data: atual, error: erroDaLeitura } = await admin
      .from("crm_leads")
      .select("stage_id, status, custom_fields")
      .eq("organization_id", ctx.organizationId)
      .eq("id", leadId)
      .maybeSingle();
    // Sem saber o estado do negócio, não mexe nele (falha fechada): mesclar
    // campos num negócio ganho é justamente o defeito que esta guarda fecha.
    if (erroDaLeitura) return { movido: false, falhou: true };
    if (!atual) return { movido: false };
    const negocio = atual as {
      stage_id?: string;
      status?: string;
      custom_fields?: Record<string, unknown> | null;
    };
    // PAGO vale como ganho mesmo quando a etapa "Pago" do funil não está marcada
    // como de ganho: um aviso de Pix atrasado devolvia o negócio pago para
    // "Aguardando pagamento" e o lembrete cobrava quem pagou (run-11, F3).
    if (
      negocioJaPago(negocio) &&
      (venda.evento === null || !EVENTOS_DE_POS_VENDA.has(venda.evento))
    ) {
      logger.info("[webhooks.venda] aviso ignorado: o negócio já foi pago", {
        organizationId: ctx.organizationId,
        leadId,
        evento: venda.evento,
      });
      return { movido: false };
    }
    await updateLeadHandler(admin, handlerCtx, leadId, {
      custom_fields: venda.custom_fields,
      ...(venda.valorEmCentavos !== null ? { value_cents: venda.valorEmCentavos } : {}),
    });

    const destino = etapaDoEvento(venda.evento, etapas);
    if (!destino || negocio.stage_id === destino) return { movido: false };
    try {
      await moveLeadHandler(admin, handlerCtx, leadId, {
        to_stage_id: destino,
        reason: `Aviso da ${venda.plataforma}: ${venda.evento ?? "evento"}`,
      });
      return { movido: true };
    } catch (err) {
      if (perdeuACorrida(err) && tentativa < TENTATIVAS) continue;
      const passageiro =
        perdeuACorrida(err) || !(err instanceof ApiError) || err.status >= 500;
      logger.warn("[webhooks.venda] negócio não mudou de etapa", {
        organizationId: ctx.organizationId,
        leadId,
        evento: venda.evento,
        vai_ser_reenviado: passageiro,
        erro: err instanceof Error ? err.message.slice(0, 160) : String(err),
      });
      return passageiro ? { movido: false, falhou: true } : { movido: false };
    }
  }
}
