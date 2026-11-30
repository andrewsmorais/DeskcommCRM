/**
 * O aviso de mudança de etapa é uma PISTA; o negócio gravado é a VERDADE.
 *
 * Reforço da auditoria de segurança de 21/11/2026. A 0570 fechou a porta do
 * `emit_event` para quem não pode mover negócio, e a 0572 recusa o aviso
 * repetido. Os consumidores de `lead.stage_changed` — conversão de etapa do
 * Google Ads, follow-up de etapa (entrada e saída), aviso na Central, regras de
 * automação — ainda agiam pelo payload sem perguntar ao banco. Este módulo é a
 * pergunta, num lugar só, para os cinco fazerem a MESMA conferência.
 *
 * ─── A régua ────────────────────────────────────────────────────────────────
 *
 * O aviso é aceito quando o negócio está onde o aviso diz, OU quando a etapa do
 * negócio mudou DEPOIS do aviso. A segunda metade existe para não punir o
 * movimento legítimo e rápido: arrastar o card de A para B e de B para C antes
 * de o dreno processar o aviso de B deixa o negócio em C — e o aviso de B era
 * verdade quando nasceu. O que a régua recusa é o aviso que nenhum momento
 * sustenta: o negócio está em outra etapa e não se mexeu desde que o aviso
 * nasceu.
 *
 * `stage_changed_at` é carimbado pelo gatilho `trg_stamp_stage_changed_at`
 * quando `stage_id` muda, com o relógio do banco — o mesmo do `created_at` do
 * `event_log` — e desde a 0573 a sessão não consegue gravá-lo à mão. As rotas
 * emitem o aviso DEPOIS do próprio UPDATE, então o aviso verdadeiro nasce
 * sempre depois do carimbo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** O que a conferência precisa saber do negócio. */
export interface EtapaDoNegocio {
  stage_id: string | null;
  stage_changed_at: string | null;
}

/**
 * Folga da comparação "mudou depois do aviso".
 *
 * `stage_changed_at` é o relógio do INÍCIO da transação que moveu o card, e o
 * aviso nasce numa chamada separada, depois de a rota gravar a atividade e reler
 * o negócio (no lote, depois de N atividades). Se outra mão move o card para a
 * etapa seguinte NESSA janela, o carimbo dela fica um pouco ANTES do aviso
 * verdadeiro — e sem folga a conversão, o follow-up e a regra dessa etapa se
 * perderiam (achado da revisão independente). Trinta segundos cobrem a janela
 * com sobra; o aviso inventado, que a régua existe para recusar, descreve um
 * negócio parado há mais tempo que isso.
 */
export const FOLGA_DA_CONFERENCIA_MS = 30_000;

function mudouDepoisDoAviso(negocio: EtapaDoNegocio, avisoEm: string | null | undefined): boolean {
  const mudou = Date.parse(negocio.stage_changed_at ?? "");
  const aviso = Date.parse(avisoEm ?? "");
  // Sem uma das duas datas não há como provar que o negócio passou pela etapa
  // depois: a conferência fica com o que o banco diz agora.
  if (!Number.isFinite(mudou) || !Number.isFinite(aviso)) return false;
  return mudou > aviso - FOLGA_DA_CONFERENCIA_MS;
}

/** O negócio ENTROU na etapa que o aviso diz? */
export function entradaNaEtapaConfere(
  negocio: EtapaDoNegocio,
  etapaDeDestino: string,
  avisoEm: string | null | undefined,
): boolean {
  if (negocio.stage_id === etapaDeDestino) return true;
  return mudouDepoisDoAviso(negocio, avisoEm);
}

/** O negócio SAIU da etapa que o aviso diz? */
export function saidaDaEtapaConfere(
  negocio: EtapaDoNegocio,
  etapaDeOrigem: string,
  avisoEm: string | null | undefined,
): boolean {
  if (negocio.stage_id !== etapaDeOrigem) return true;
  return mudouDepoisDoAviso(negocio, avisoEm);
}

/**
 * Lê a etapa do negócio. `null` = o negócio não existe nesta organização.
 * Erro de leitura LANÇA: o consumidor decide se é nova tentativa ou falha, e
 * nunca trata "não consegui ler" como "não confere".
 */
export async function lerEtapaDoNegocio(
  admin: SupabaseClient,
  organizationId: string,
  leadId: string,
): Promise<EtapaDoNegocio | null> {
  // ⚠️ Organização junto do id: o client é service-role e ignora a RLS.
  const { data, error } = await admin
    .from("crm_leads")
    .select("stage_id, stage_changed_at")
    .eq("organization_id", organizationId)
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw new Error(`leitura da etapa do negócio falhou: ${error.message}`);
  if (!data) return null;
  const linha = data as { stage_id?: unknown; stage_changed_at?: unknown };
  return {
    stage_id: typeof linha.stage_id === "string" ? linha.stage_id : null,
    stage_changed_at: typeof linha.stage_changed_at === "string" ? linha.stage_changed_at : null,
  };
}
