import {sendWithLedger,supabaseSendLedger} from "@/lib/agent-engine/edge/crm/send-ledger";
import { randomUUID } from "node:crypto";
import { assertAgendaEffectSupabase } from "@/lib/agenda/efeito";
import { AgendaPuladoError, MOTIVO_DO_PULO } from "@/lib/agenda/escolha-no-envio";
import { escolhaDoFluxo, followupPublicadoSupabase } from "@/lib/agenda/escolha-no-envio-leitura";
import { AgendaDeferredError } from "@/lib/agenda/protecao-followup";
import { parseServiceBoundary, StaleServiceBoundaryError } from "@/lib/atendimento/fronteira";
import { assertServiceBoundarySupabase } from "@/lib/atendimento/origem";
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { ApiError } from "@/lib/api/types";
import { decidirElegibilidadeDaConversaViaSupabase } from "@/lib/ai/elegibilidade/consulta-supabase";
import { ttlDaAutorizacaoMs } from "@/lib/ai/elegibilidade/gate";
import { createSupabaseAdminClient, type FollowupJobRequest } from "@/lib/followup/engine";
import type { EnrollmentRow } from "@/lib/followup/node-handlers";
import { proximaAberturaDoFollowup } from "@/lib/agent-engine/agent/janela-de-followup";
import { adiarAteAJanelaAbrir } from "@/lib/automation/janela-do-canal";
import { canalAceitaTextoLivreAgora } from "@/lib/channels/janela";
import { completeTurnForEnrollment, type TurnBridgeAdminClient, type TurnResult } from "@/lib/followup/turn-bridge";
import { logger } from "@/lib/logger";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { depsDoRitmo, registrarEnvioPorToken, segurarEnvioPorToken } from "@/lib/messaging/ritmo-do-envio-por-token";
import { classificarMidiaComLegenda, type TipoDeMidiaComLegenda } from "@/lib/messaging/media/midia-com-legenda";
import { recusaDeMidiaForaDaJanela } from "@/lib/messaging/media/recusa-de-midia-fora-da-janela";

/** O que a fila mostra a quem pergunta por que a mensagem não saiu. */
export const MOTIVO_NAO_ELEGIVEL =
  "A conversa está com uma pessoa da equipe ou fora do atendimento automático.";
export const MOTIVO_JANELA_24H =
  "A janela de 24 horas deste canal está fechada: fora dela só um modelo aprovado pode sair.";

function ponteSupabase(admin: SupabaseClient): TurnBridgeAdminClient {
  const base = createSupabaseAdminClient(admin);
  return {
    ...base,
    async assertFollowupJob(orgId,jobId,enrollmentId,nodeId,claim){
      if(!claim)throw new StaleServiceBoundaryError();
      const held=await admin.rpc("fn_followup_claim_current",{p_org:orgId,p_job:jobId,p_worker:claim.worker_id,p_acquired_at:claim.acquired_at});
      if(held.error)throw held.error;if(!held.data)throw new StaleServiceBoundaryError();
      const {data,error}=await admin.rpc("fn_followup_job_current",{p_org:orgId,p_job:jobId,p_enrollment:enrollmentId,p_node:nodeId});
      if(error) throw error;
      if(!data) throw new StaleServiceBoundaryError();
    },
    async loadEnrollmentById(orgId, id) {
      const { data, error } = await admin
        .from("followup_enrollments")
        .select("*")
        .eq("id", id)
        .eq("organization_id", orgId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      return data as EnrollmentRow;
    },
  };
}

/**
 * `run_after` é gravado pelo banco em MICROssegundos (`now()`); o relógio do JS só
 * tem MILIssegundos. `lte(run_after, new Date())` trunca o instante atual e deixa
 * invisível o job vencido há menos de 1 ms — medido: 62–80% de perda num
 * `update ... run_after=now()` seguido do filtro, e é o vermelho intermitente de
 * `agenda-presenca-recuperacao.spec.ts:872`. O instante do JS cobre o
 * milissegundo inteiro, então "vencido" é `run_after` antes do FIM dele.
 */
function fimDoMilissegundoCorrente(): string {
  return new Date(Date.now() + 1).toISOString();
}

/**
 * QUANDO ESTE ENVIO PODE SAIR — `null` = agora; ISO = a próxima hora em que pode.
 *
 * ⚠️ O ATALHO NÃO É EXCEÇÃO À "PROTEÇÃO DE ENVIO" (auditoria run-11, F2). O
 * worker consulta a faixa do agente e a janela, o teto e o espaçamento do número
 * antes de falar com o cliente; este caminho não consultava nada disso e, por
 * rodar colado ao tique que cria o job, costumava chegar primeiro: o lembrete
 * saía às 3h da manhã com "7h às 22h" configurado na tela.
 *
 * Nenhuma regra nova: a faixa do agente é `proximaAberturaDoFollowup`, a janela
 * é `adiarAteAJanelaAbrir` (a mesma da automação) e o ritmo é o de
 * `ritmo-do-envio-por-token.ts`, que lê e escreve o `pacing_ledger` do agente.
 */
async function horaPermitida(
  admin: SupabaseClient,
  alvo: { organizationId: string; enrollmentId: string; channelSessionId: string },
  agora: Date,
): Promise<string | null> {
  const [followup, { data: org, error }] = await Promise.all([
    followupPublicadoSupabase(admin, alvo.organizationId, alvo.enrollmentId),
    admin.from("organizations").select("timezone").eq("id", alvo.organizationId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const fuso = fusoUtilizavel((org as { timezone?: string | null } | null)?.timezone);
  const doAgente = proximaAberturaDoFollowup(followup, fuso, agora);
  if (doAgente) return doAgente.toISOString();
  return adiarAteAJanelaAbrir(admin, alvo.organizationId, alvo.channelSessionId, agora);
}

/**
 * Guarda o envio para `quando`: um job novo com a mesma carga, como o worker faz
 * (`rescheduleReentry`). Job novo, e não o mesmo adiado, porque o registro do
 * adiamento na inscrição é único POR JOB. Idempotente pelo job de origem.
 */
async function reagendar(
  admin: SupabaseClient,
  job: { id: string; organization_id: string; contact_id: string; payload: unknown },
  quando: string,
): Promise<void> {
  const { data: ja, error: jaErr } = await admin
    .from("job_queue")
    .select("id")
    .eq("organization_id", job.organization_id)
    .eq("kind", "followup_turn")
    .eq("payload->>reschedule_of", job.id)
    .limit(1)
    .maybeSingle();
  if (jaErr) throw new Error(jaErr.message);
  if (ja) return;
  const { error } = await admin.from("job_queue").insert({
    organization_id: job.organization_id,
    contact_id: job.contact_id,
    kind: "followup_turn",
    run_after: quando,
    payload: { ...((job.payload ?? {}) as Record<string, unknown>), reschedule_of: job.id },
  });
  if (error) throw new Error(error.message);
}

/** Envia o texto fixo do fluxo neste request — sem cron e sem agent-worker. */
export async function enviarTextoFixoPendente(
  admin: SupabaseClient,
  somenteContactIds?: string[],
): Promise<number> {
  const { data: jobs, error } = await admin
    .from("job_queue")
    .select("id, organization_id, contact_id, payload, attempts, max_attempts")
    .eq("kind", "followup_turn")
    .eq("status", "pending")
    .lt("run_after",fimDoMilissegundoCorrente())
    .order("created_at", { ascending: true })
    .limit(5);
  if (error) throw new Error(error.message);

  const workerId=`inline-followup:${randomUUID()}`;
  async function settle(org:string,id:string,acquiredAt:string,done:boolean,error?:string,deferred?:AgendaDeferredError){
    const {data:held,error:failure}=await admin.rpc("fn_followup_inline_settle",{p_org:org,p_id:id,p_worker:workerId,p_acquired_at:acquiredAt,p_done:done,p_error:error??null,p_retry_at:deferred?.protection.reavaliar_em??null,p_hold:!!deferred&&deferred.protection.motivo!=="leitura_indisponivel"});
    if(failure) throw failure;
    if(!held) throw new StaleServiceBoundaryError();
  }
  let enviados = 0;
  const ponte = ponteSupabase(admin);
  for (const job of jobs ?? []) {
    const payload = (job.payload ?? {}) as FollowupJobRequest["payload"];
    const body = payload.fixed_body;
    const enrollmentId = payload.followup_enrollment_id;
    const nodeId = payload.node_id;
    const contactId = job.contact_id as string | null;
    if (typeof body !== "string" || !body || !enrollmentId || !nodeId || !contactId) continue;
    if (somenteContactIds && !somenteContactIds.includes(contactId)) continue;

    const { data: claimed, error: claimErr } = await admin
      .from("job_queue")
      .update({ status: "running",attempts:Number(job.attempts??0)+1,locked_by:workerId,locked_at:new Date().toISOString() })
      .eq("id", job.id)
      .eq("organization_id",job.organization_id)
      .eq("status", "pending")
      .lt("run_after",fimDoMilissegundoCorrente())
      .select("id,locked_by,locked_at")
      .maybeSingle();
    if (claimErr) throw new Error(claimErr.message);
    if (!claimed) continue;
    const jobClaim={worker_id:claimed.locked_by as string,acquired_at:claimed.locked_at as string};
    // PULAR É UM DESFECHO, e volta para a inscrição. Só fechar o job deixava o
    // fluxo esperando um turno que ninguém ia concluir: horas depois ele virava
    // `dead` e a Central avisava "parou de tentar", com tudo funcionando.
    const concluir = (result: TurnResult) =>
      completeTurnForEnrollment(ponte, job.organization_id, enrollmentId, nodeId, result, undefined, job.id, jobClaim);
    const pular = async (motivo: string) => {
      await concluir({ kind: "skipped", reason: motivo });
      await settle(job.organization_id, job.id, jobClaim.acquired_at, true, motivo);
    };
    const adiar = async (quando: string, motivo: string) => {
      await reagendar(admin, { id: job.id, organization_id: job.organization_id, contact_id: contactId, payload: job.payload }, quando);
      await concluir({ kind: "deferred", until: new Date(quando), reason: motivo });
      await settle(job.organization_id, job.id, jobClaim.acquired_at, true, motivo);
    };

    try {
      const { data: enr } = await admin
        .from("followup_enrollments")
        .select("current_node_id,status,revision")
        .eq("id", enrollmentId)
        .eq("organization_id", job.organization_id as string)
        .maybeSingle();
      if (!enr || enr.current_node_id !== nodeId || !["active","waiting_reply"].includes(enr.status)) {
        await settle(job.organization_id,job.id,jobClaim.acquired_at,true);
        continue;
      }
      const boundary = parseServiceBoundary((job.payload as Record<string, unknown>).service_boundary);
      await assertServiceBoundarySupabase(admin, boundary);
      const conversationId = boundary!.conversation_id;
      // MÍDIA DO PASSO, quando o nó a declara: o `fixed_body` vira a LEGENDA.
      // Arquivo sem tipo identificável é CONFIGURAÇÃO — retry não conserta, o job
      // fecha com o motivo.
      const mediaUrl =
        typeof payload.fixed_media_url === "string" && payload.fixed_media_url.trim()
          ? payload.fixed_media_url.trim()
          : null;
      let midia: { type: TipoDeMidiaComLegenda; mime: string } | null = null;
      if (mediaUrl) {
        const classificada = classificarMidiaComLegenda(mediaUrl);
        if (!classificada.ok) {
          logger.warn("[followup] texto fixo com mídia recusada", {
            organization_id: job.organization_id,
            enrollment_id: enrollmentId,
            motivo: classificada.motivo,
          });
          await pular(classificada.motivo);
          continue;
        }
        midia = { type: classificada.type, mime: classificada.mime };
      }
      // GATE DE ELEGIBILIDADE — este envio inline BYPASSA `executarTurnoDoAgente`
      // (é o atalho "sem cron e sem agent-worker"), então precisa da checagem
      // por conta própria. Mesma regra pura do drain/turno. Canal 'open' → passa.
      // Bloqueio definitivo → o follow-up NÃO sai e o job vira `done`. Erro de
      // leitura → job volta pra `pending` (pode ser transitório) — fail-closed:
      // não envia sem confirmar.
      const elegib = await decidirElegibilidadeDaConversaViaSupabase(admin, {
        organizationId: job.organization_id as string,
        conversationId,
        agora: new Date(),
        ttlMs: ttlDaAutorizacaoMs(process.env),
      });
      if (elegib !== null && !elegib.permite) {
        logger.info("[followup] texto fixo não enviado — conversa não elegível para IA", {
          organization_id: job.organization_id,
          conversation_id: conversationId,
          motivo: elegib.motivo,
        });
        await pular(MOTIVO_NAO_ELEGIVEL);
        continue;
      }

      // "Quando o contato tiver horário marcado" é escolha do FLUXO, lida da
      // configuração publicada do follow-up (ao lado de `send_window`). Ausente =
      // `adiar`, o comportamento de sempre. A escolha viaja NO contexto: o handler
      // de envio repete a guarda, e sem ela leria `adiar` e desfaria o `enviar`.
      const escolhaDaAgenda = await escolhaDoFluxo(admin, job.organization_id as string, enrollmentId);
      const proactiveContext={organizationId:job.organization_id as string,contactId,enrollmentId,nodeId,jobId:job.id,jobClaim,escolhaNoEnvio:escolhaDaAgenda};
      try {
        await assertAgendaEffectSupabase(admin,proactiveContext);
      } catch (err) {
        // `nao_enviar`: o pulo tem MOTIVO e volta para o enrollment como `skipped`,
        // não como falha que o dead-man leria como worker morto.
        if (!(err instanceof AgendaPuladoError)) throw err;
        logger.info("[followup] texto fixo pulado — contato com horário marcado", {
          organization_id: job.organization_id,
          conversation_id: conversationId,
          enrollment_id: enrollmentId,
          motivo: MOTIVO_DO_PULO,
          appointment_id: err.protection.appointment_id,
        });
        await pular(MOTIVO_DO_PULO);
        continue;
      }
      // CANAL OFICIAL, JANELA FECHADA: a mídia não sai, e o texto NÃO sai sozinho.
      if (midia) {
        const recusa = await recusaDeMidiaForaDaJanela(admin, {
          organizationId: job.organization_id as string,
          conversationId,
          agora: new Date(),
        });
        if (recusa) {
          await pular(recusa);
          continue;
        }
      }
      const { data: conversa, error: erroDaConversa } = await admin
        .from("conversations")
        .select("last_inbound_at, channel_session_id, channel_sessions:channel_session_id(provider)")
        .eq("organization_id", job.organization_id as string)
        .eq("id", conversationId)
        .maybeSingle();
      if (erroDaConversa) throw new Error(erroDaConversa.message);
      const canal = conversa as unknown as {
        last_inbound_at: string | null;
        channel_session_id: string;
        channel_sessions: { provider: string | null } | null;
      } | null;
      if (!canal) throw new Error("conversation_not_found");
      const agora = new Date();
      // Canal oficial com a janela de 24 h fechada recusa texto livre: o worker
      // pula com motivo; aqui a mensagem "saía" e o cliente nunca recebia.
      if (!canalAceitaTextoLivreAgora(canal.channel_sessions?.provider, canal.last_inbound_at, agora)) {
        await pular(MOTIVO_JANELA_24H);
        continue;
      }
      const espera = await horaPermitida(
        admin,
        { organizationId: job.organization_id as string, enrollmentId, channelSessionId: canal.channel_session_id },
        agora,
      );
      if (espera) {
        await adiar(espera, "outside_window");
        continue;
      }
      // Espaçamento e teto diário do número (aquecimento incluído). Espera curta
      // é feita aqui; teto atingido adia para quando o número puder.
      const ritmo = await depsDoRitmo(admin);
      let segurado;
      try {
        segurado = await segurarEnvioPorToken(ritmo, {
          organizationId: job.organization_id as string,
          channelSessionId: canal.channel_session_id,
          requestId: job.id as string,
        });
      } catch (err) {
        const liberaEm =
          err instanceof ApiError && err.code === "rate_limited"
            ? (err.details as { libera_em?: unknown } | undefined)?.libera_em
            : undefined;
        if (typeof liberaEm !== "string") throw err;
        // O teto zera à meia-noite, que quase nunca é hora de mandar mensagem.
        const abre = await horaPermitida(
          admin,
          { organizationId: job.organization_id as string, enrollmentId, channelSessionId: canal.channel_session_id },
          new Date(liberaEm),
        );
        await adiar(abre ?? liberaEm, "daily_cap");
        continue;
      }
      const resultado=await sendWithLedger(supabaseSendLedger(admin),{tenantId:job.organization_id,leadId:contactId,jobId:job.id,seq:1,body},async(key,messageId)=>sendMessageHandler(
        admin,
        {organization_id:job.organization_id,actor:{type:"webhook_source",id:enrollmentId},serviceBoundary:boundary,proactiveContext,internalMessageId:messageId,requestId:key},
        (midia
          ? {conversation_id:conversationId,type:midia.type,body,media_url:mediaUrl,media_mime:midia.mime,metadata:{idempotency_key:key}}
          : {conversation_id:conversationId,type:"text",body,metadata:{idempotency_key:key}}) as Parameters<typeof sendMessageHandler>[2],
      ));
      if(resultado.kind!=="sent" && resultado.kind!=="already_sent") throw new Error(`message_${resultado.kind}`);
      if (resultado.kind === "sent") await registrarEnvioPorToken(ritmo, job.organization_id as string, segurado, "sent");
      enviados++;
      await concluir({ kind: "sent" });
      await settle(job.organization_id,job.id,jobClaim.acquired_at,true);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
      logger.warn("[dev.pipeline] envio inline falhou", { error: message });
      await settle(job.organization_id,job.id,jobClaim.acquired_at,err instanceof StaleServiceBoundaryError,message,err instanceof AgendaDeferredError?err:undefined);
    }
  }
  return enviados;
}
