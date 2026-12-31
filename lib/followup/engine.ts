import { verificarGrafoDoPlano } from "@/lib/billing/grafo";
import { preencherCamposDoNegocio } from "./campos-no-texto";
import { GATILHO_DE_RECUPERACAO, gatilhoParaOPlano } from "@/lib/billing/followup-pelo-chatbot";
import { MOTIVO_JA_PAGOU, recuperacaoJaPaga } from "@/lib/vendas/compra-paga";
import { enviosJaFeitos, redacoesDoPasso, redacoesNaOrdemDaVez } from "./variacoes-do-passo";
import type { JobClaim } from "@/lib/agent-engine/queue/claim";
import { assertAgendaEffectSupabase } from "@/lib/agenda/efeito";
import { AgendaPuladoError } from "@/lib/agenda/escolha-no-envio";
import { escolhaDoFluxo } from "@/lib/agenda/escolha-no-envio-leitura";
import { AgendaDeferredError } from "@/lib/agenda/protecao-followup";
import type { ServiceBoundary } from "@/lib/atendimento/fronteira";
import { isFollowupCasRecusado, StaleServiceBoundaryError } from "@/lib/atendimento/fronteira";
import { assertServiceBoundarySupabase } from "@/lib/atendimento/origem";
/**
 * Follow-up flow engine — worker tick (Task 4.1). Orchestrates DB access
 * around the pure decisions in `node-handlers.ts`: claim due enrollments,
 * load the pinned graph + lead facts, run `processNode`, persist the result.
 *
 * `AdminClient` is a narrow interface (not `SupabaseClient` directly) so this
 * file is testable against the bare-Postgres harness used by
 * `tests/invariants/**` (no PostgREST there — see `pg-admin-client.ts` for
 * the pg-backed adapter used by the DB test) as well as production, where
 * `createSupabaseAdminClient` below adapts the real service-role client.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { idsDoContatoEGemeos } from "@/lib/channels/contato-por-telefone";
import { logger } from "@/lib/logger";

import { flowGraphSchema, type FlowGraph, type FlowNode, type ReplySaveTo } from "./graph-schema";
import {
  ACTION_RECHECK_MS,
  BACKOFF_MS,
  ehConfirmacao,
  latestRepeatIndex,
  occupancyEventCount,
  pisoDoInboundDaEspera,
  rechecksOciososDaAcao,
  actionTurnCompleted,
  processNode,
  repeatTakenFromEvents,
  repeatTotalFromEvents,
  resolveWaitPhase,
  selectEdge,
  ultimoDesfechoDe,
  type EnrollmentEventRef,
  type EnrollmentOutcome,
  type EnrollmentRow,
  type EnrollmentStatus,
  type LeadFacts,
  type NodeResult,
} from "./node-handlers";
import { coletarEsperasAdaptativas, type EsperaAdaptativa, type TimingPlan } from "./timing-plan";
import {
  avisoDeRecuperacaoEsgotada,
  type AvisoRecuperacaoEsgotada,
} from "./no-show-recuperacao-esgotada";
import { interpolarDestino, persistirRespostaFollowupSupabase } from "./persistir-resposta";
import { criarTarefaInterna as criarTarefaNoCrm } from "@/lib/tarefas/criar-tarefa";
import { moveLeadHandler } from "@/app/api/v1/leads/_handler";
import { quandoDoRetornoVivo, reavaliarDepoisDoRetorno } from "./retorno-segura-o-fluxo";
import { triggerConfigSchema } from "./api-schemas";

/**
 * Quanto esperar quando a leitura do plano falhou (banco ou rede fora). NÃO é
 * backoff: não conta tentativa, porque a falha não é deste follow-up.
 */
export const ADIAMENTO_SEM_PLANO_MS = 5 * 60_000;

const MAX_STEPS = 80;
const CLAIM_LEASE_SECONDS = 120;
const DEFAULT_CLAIM_LIMIT = 20;
const MAX_ERROR_LEN = 300;

export interface EnrollmentPatch {
  status?: EnrollmentStatus;
  current_node_id?: string;
  next_eval_at?: string | null;
  claimed_until?: string | null;
  attempts?: number;
  last_error?: string | null;
  steps_taken?: number;
  outcome?: EnrollmentOutcome | null;
  cancel_reason?: string | null;
  completed_at?: string | null;
  updated_at?: string;
  /** Plano de tempo decidido no acionamento (migration 0144) — escrito uma vez, pela ponte. */
  timing_plan?: TimingPlan;
}

export interface FollowupJobRequest {
  organization_id: string;
  contact_id: string;
  payload: {
    service_boundary?: ServiceBoundary | null;
    followup_enrollment_id: string;
    node_id: string;
    source_step_key?: string;
    purpose: "send_message" | "classify" | "plan_timing";
    /** action (mode 'ai_message') — Task 5.1: repassado ao turno pra virar o bloco de orientação. */
    prompt_hint?: string;
    /**
     * action (mode 'ai_message') — modelo APROVADO do canal (`meta_templates.id`) que
     * sai no lugar da IA quando a janela de 24 h da conversa já fechou. Sem ele, fora
     * da janela o canal recusa o texto livre e o passo não manda nada.
     */
    fallback_template_id?: string;
    /** action (mode 'text') — corpo pronto; o turno envia sem chamar o modelo. */
    fixed_body?: string;
    /** action (mode 'text') — mídia OPCIONAL por URL; presente, o `fixed_body` vira a LEGENDA. */
    fixed_media_url?: string;
    /**
     * action (mode 'template') — id em `message_templates` (texto pronto) OU em
     * `meta_templates` (modelo aprovado do canal, o único que sai com a janela de 24 h
     * fechada). O turno resolve qual dos dois é e envia sem modelo de IA.
     */
    template_id?: string;
    volta_index?: number;
    volta_total?: number;
    /** ai_classify — Task 5.1: classes possíveis + dica opcional pro classificador. */
    classes?: string[];
    hint?: string;
    /** trigger (purpose 'plan_timing'): TODAS as esperas adaptativas do fluxo, com o
     *  intervalo e a orientação de cada uma. O planejador precisa ver a sequência
     *  inteira — decidir bem a 1ª espera e mal a 3ª não é um plano. */
    waits?: EsperaAdaptativa[];
  };
}

/** DB surface the engine needs — see file header for why this isn't `SupabaseClient` directly. */
export interface AdminClient {
  assertServiceBoundary?(enrollment: EnrollmentRow): Promise<void>;
  assertAgenda?(enrollment:EnrollmentRow):Promise<void>;
  /**
   * Até quando um retorno agendado segura esta inscrição (ISO), ou `null` quando
   * nada a segura. Só fluxo de silêncio — ver `retorno-segura-o-fluxo.ts`.
   */
  retornoQueSeguraOFluxo?(enrollment: EnrollmentRow): Promise<string | null>;
  claimDueEnrollments(limit: number, leaseSeconds: number): Promise<EnrollmentRow[]>;
  loadFlowGraph(orgId: string, versionId: string): Promise<FlowGraph | null>;
  /**
   * O `trigger_config.kind` do fluxo da inscrição. Com ele, o "follow-up só
   * pelo chatbot" (`lib/billing/followup-pelo-chatbot.ts`) roda em qualquer
   * plano. Ausente (dublês de teste antigos) = a régua de sempre.
   */
  gatilhoDoFluxo?(enrollment: EnrollmentRow): Promise<string | null>;
  /**
   * Esta inscrição é lembrete de carrinho ou de Pix de uma compra que o contato
   * JÁ PAGOU (talvez por outro pedido)? Ver `lib/vendas/compra-paga.ts`.
   */
  recuperacaoJaPaga?(enrollment: EnrollmentRow): Promise<boolean>;
  /**
   * Fuso da organização (`organizations.timezone`), lido só quando o grafo tem
   * espera com horário. Ausente (dublês antigos) = padrão do produto.
   */
  loadFusoDaOrganizacao?(orgId: string): Promise<string | null>;
  loadLeadFacts(orgId: string, contactId: string): Promise<{
    lead_stage: string | null;
    tags: string[];
    contact_name?: string | null;
    custom_fields?: Record<string, unknown>;
  }>;
  loadEnrollmentEvents(enrollmentId: string): Promise<EnrollmentEventRef[]>;
  /** Latest inbound `messages.body` for the contact (optionally scoped to the enrollment conversation). */
  loadLastInboundBody(
    orgId: string,
    contactId: string,
    conversationId: string | null,
    /** Só mensagens deste instante em diante — senão o SIM da pergunta anterior casa no próximo `match_reply`. */
    naoAntesDe?: string | null,
  ): Promise<string | null>;
  /** Inserts the step's audit event; `inserted:false` means idempotency_key already existed (23505 replay). */
  insertEnrollmentEvent(event: {
    organization_id: string;
    enrollment_id: string;
    node_id: string;
    event_type: string;
    payload: Record<string, unknown>;
    idempotency_key: string;
  }): Promise<{ inserted: boolean }>;
  applyEnrollmentStep?(id:string,orgId:string,patch:EnrollmentPatch,event:{job_claim?:JobClaim;job_id?:string;node_id:string;event_type:string;payload:Record<string,unknown>;idempotency_key:string}):Promise<void>;
  updateEnrollment(id: string, orgId: string, patch: EnrollmentPatch): Promise<void>;
  loadFlowPointerName(orgId: string, pointerId: string): Promise<string | null>;
  insertDeadInboxItem(item: { organization_id: string; title: string; body: string; ref_id: string }): Promise<void>;
  /**
   * Nó `internal_task` (#1540): grava a tarefa no CRM para o contato da
   * inscrição. Opcional como os demais avisos deste adaptador — só a produção
   * e os testes que exercitam o nó precisam dela; omitida, o nó AVANÇA sem
   * criar tarefa (nunca trava o tick), e é isso que um teste de engine puro
   * deve poder observar.
   */
  /**
   * Nó `crm_update`: move o negócio do contato e/ou mexe nas etiquetas. Opcional
   * pelo mesmo motivo de `criarTarefaInterna`.
   */
  atualizarCard?(item: {
    organization_id: string;
    contact_id: string;
    enrollment_id: string;
    config: Extract<FlowNode, { type: "crm_update" }>["config"];
  }): Promise<void>;
  criarTarefaInterna?(item: {
    organization_id: string;
    contact_id: string;
    enrollment_id: string;
    /** O config do nó, já validado pelo `flowGraphSchema.parse`. */
    config: Extract<FlowNode, { type: "internal_task" }>["config"];
  }): Promise<void>;
  /**
   * Régua de recuperação de falta esgotada sem resposta — abre um item na
   * Central referenciando o COMPROMISSO. Opcional: só a produção precisa; os
   * adaptadores de teste que não exercitam no-show podem omitir. Ver
   * `no-show-recuperacao-esgotada.ts`.
   */
  abrirAvisoRecuperacaoEsgotada?(item: AvisoRecuperacaoEsgotada): Promise<void>;
  persistirRespostaFollowup(input: {
    organization_id: string;
    contact_id: string;
    save_to: ReplySaveTo;
    value: string;
  }): Promise<void>;
}

export interface TickDeps {
  db: AdminClient;
  clock: () => Date;
  enqueueJob: (job: FollowupJobRequest) => Promise<void>;
}

export interface TickSummary {
  /**
   * Distingue "o claim falhou" de "nada vencido" — os dois produzem
   * `claimed: 0`, e sem esta marca o segundo esconde o primeiro para sempre.
   */
  claim_falhou?: boolean;
  claimed: number;
  advanced: number;
  scheduled: number;
  failed: number;
  dead: number;
}

function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // last_error nunca carrega PII — mensagens são strings de código controladas
  // pelo próprio engine; o truncamento é só cinto de segurança contra erro
  // inesperado de driver/DB verboso.
  return raw.slice(0, MAX_ERROR_LEN);
}

function eventTypeFor(result: NodeResult): string {
  switch (result.kind) {
    case "advance":
      // O trigger desistiu de esperar o plano de tempo. Evento PRÓPRIO porque a
      // consequência é visível pro operador (as esperas do fluxo saem no máximo);
      // enterrá-lo como mais um `node_advanced` esconderia o motivo.
      return result.reason === "plan_timeout" ? "timing_plan_desistido" : "node_advanced";
    case "wait":
      return "wait_started";
    case "enqueue_turn":
      return result.purpose === "classify" ? "classify_enqueued" : "turn_enqueued";
    case "recheck":
      return "action_recheck";
    case "complete":
      return "flow_completed";
    // `dead`/`fail` never reach the event-insert (handled at the top of applyResult) — cases
    // present only for switch exhaustiveness, mirroring how `fail` is already listed here.
    case "dead":
      return "flow_dead";
    case "fail":
      return "node_failed";
  }
}

function eventPayload(result: NodeResult): Record<string, unknown> {
  switch (result.kind) {
    case "advance":
      return {
        next_node_id: result.next_node_id,
        ...(result.reason !== undefined ? { reason: result.reason } : {}),
        ...(result.repeat !== undefined
          ? { repeat_index: result.repeat.index, repeat_total: result.repeat.total }
          : {}),
      };
    case "wait":
      return {
        next_eval_at: result.next_eval_at.toISOString(),
        ...(result.wake_status !== undefined ? { wake_status: result.wake_status } : {}),
      };
    case "recheck":
      return { next_eval_at: result.next_eval_at.toISOString() };
    case "enqueue_turn":
      return { purpose: result.purpose, wake_status: result.wake_status };
    case "complete":
      return { outcome: result.outcome, cancel_reason: result.cancel_reason ?? null };
    case "dead":
      return { reason: result.reason };
    case "fail":
      return { error: result.error };
  }
}

/**
 * Campos extras do payload do job por tipo de nó (Task 5.1) — o turno do
 * agent-engine precisa da orientação do PRÓPRIO nó pinado (prompt_hint da
 * action, classes/hint do ai_classify, guidance do wait smart) pra saber o que
 * fazer; sem isso o job só teria os 3 campos genéricos (enrollment/node/purpose).
 */
function interpolarVolta(texto: string, events: EnrollmentEventRef[]): string {
  const volta = latestRepeatIndex(events);
  if (!volta) return texto;
  return texto.replaceAll("{{volta}}", String(volta.index)).replaceAll("{{voltas}}", String(volta.total));
}

function turnPayloadExtras(
  node: FlowNode,
  smartWaits: EsperaAdaptativa[],
  events: EnrollmentEventRef[] = [],
  /** O contato: semente estável do ponto de partida da rotação de redações. */
  semente?: string,
  /** O negócio: `{{produto}}`, `{{link_checkout}}`… no texto (`campos-no-texto.ts`). */
  lead?: LeadFacts,
): Partial<FollowupJobRequest["payload"]> {
  if (node.type === "action" && node.config.mode === "ai_message") {
    return {
      prompt_hint: interpolarVolta(node.config.prompt_hint, events),
      ...(node.config.fallback_template_id ? { fallback_template_id: node.config.fallback_template_id } : {}),
    };
  }
  if (node.type === "action" && node.config.mode === "text") {
    // QUAL REDAÇÃO SAI: a rotação anda um passo por mensagem já enviada nesta
    // inscrição, partindo de um ponto diferente por contato. Passo com uma
    // redação só — o de hoje — sai exatamente o `body`.
    const redacoes = redacoesDoPasso(node.config);
    const ordem = redacoesNaOrdemDaVez(redacoes, semente ?? "", enviosJaFeitos(events));
    return {
      fixed_body: preencherCamposDoNegocio(interpolarVolta(ordem[0]!, events), lead),
      ...(node.config.media_url ? { fixed_media_url: node.config.media_url } : {}),
    };
  }
  if (node.type === "action" && node.config.mode === "template") {
    const volta = latestRepeatIndex(events);
    return {
      template_id: node.config.template_id,
      ...(volta ? { volta_index: volta.index, volta_total: volta.total } : {}),
    };
  }
  if (node.type === "ai_classify") {
    return { classes: node.config.classes, ...(node.config.hint !== undefined ? { hint: node.config.hint } : {}) };
  }
  if (node.type === "trigger") {
    // As esperas vêm do GRAFO PINADO, não do nó — o trigger não as conhece, e é
    // o grafo que manda (o payload do modelo nunca decide o intervalo).
    return { waits: smartWaits };
  }
  return {};
}

async function markDead(
  db: AdminClient,
  clock: () => Date,
  enrollment: EnrollmentRow,
  reason: string,
  attempts?: number,
): Promise<void> {
  const sanitized = errorMessage(reason);

  // Ordem deliberada: inbox ANTES do status='dead'. Se cair no meio (crash /
  // DB soluço entre as duas escritas), o enrollment continua com status
  // active/waiting_reply — ainda claimable — então um tick futuro re-executa
  // markDead do zero. Pior caso é um item de inbox duplicado (visível, o
  // usuário só vê o aviso 2x); a ordem inversa arriscaria o pior caso real:
  // status='dead' gravado e o aviso NUNCA sair — enrollment morto em
  // silêncio. Duplicata visível > perda silenciosa.
  const flowName = (await db.loadFlowPointerName(enrollment.organization_id, enrollment.pointer_id)) ?? enrollment.pointer_id;
  await db.insertDeadInboxItem({
    organization_id: enrollment.organization_id,
    title: "Um fluxo de follow-up parou de tentar",
    body: `O fluxo "${flowName}" (enrollment ${enrollment.id}) foi marcado como "dead": ${sanitized}`,
    ref_id: enrollment.id,
  });

  await db.updateEnrollment(enrollment.id, enrollment.organization_id, {
    ...(attempts !== undefined ? { attempts } : {}),
    status: "dead",
    cancel_reason: sanitized,
    last_error: sanitized,
    next_eval_at: null,
    claimed_until: null,
    completed_at: clock().toISOString(),
    updated_at: clock().toISOString(),
  });
}

async function applyHandlerFailure(
  deps: Pick<TickDeps, "db" | "clock">,
  enrollment: EnrollmentRow,
  rawError: string,
  summary: TickSummary,
): Promise<void> {
  const { db, clock } = deps;
  summary.failed++;

  const attempts = enrollment.attempts + 1;
  if (attempts > enrollment.max_attempts) {
    await markDead(db, clock, enrollment, rawError, attempts);
    summary.dead++;
    return;
  }

  const backoffMs = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]!;
  await db.updateEnrollment(enrollment.id, enrollment.organization_id, {
    attempts,
    last_error: errorMessage(rawError),
    next_eval_at: new Date(clock().getTime() + backoffMs).toISOString(),
    claimed_until: null,
    updated_at: clock().toISOString(),
  });
}

function tallyOutcome(result: NodeResult, summary: TickSummary): void {
  if (result.kind === "advance" || result.kind === "complete") {
    summary.advanced++;
  } else if (result.kind === "wait" || result.kind === "enqueue_turn" || result.kind === "recheck") {
    summary.scheduled++;
  }
}

async function applyResult(
  deps: TickDeps,
  enrollment: EnrollmentRow,
  node: FlowNode,
  result: NodeResult,
  summary: TickSummary,
  smartWaits: EsperaAdaptativa[] = [],
  events: EnrollmentEventRef[] = [],
  respostaParaGravar: string | null = null,
  lead?: LeadFacts,
): Promise<void> {
  const { db, clock, enqueueJob } = deps;
  await db.assertServiceBoundary?.(enrollment);

  if (result.kind === "fail") {
    await applyHandlerFailure(deps, enrollment, result.error, summary);
    return;
  }

  if (result.kind === "dead") {
    // Action dead-man: turn never completed after MAX_ACTION_RECHECKS. Reuse the shared
    // markDead path (status='dead' + agent_inbox_items kind 'followup_dead') — same as
    // max_steps/exhausted-backoff — so the operator sees exactly one dead-letter notice.
    await markDead(db, clock, enrollment, result.reason);
    summary.dead++;
    return;
  }

  const idemKey = `${node.id}:${enrollment.steps_taken}`;
  const wantedType = eventTypeFor(result);
  const { inserted } = await db.insertEnrollmentEvent({
    organization_id: enrollment.organization_id,
    enrollment_id: enrollment.id,
    node_id: node.id,
    event_type: wantedType,
    payload: eventPayload(result),
    idempotency_key: idemKey,
  });
  const isReplay = !inserted;

  // Nó `internal_task` (#1540): a tarefa nasce AQUI, depois do evento do passo
  // ter sido gravado — o idempotency_key é a trava. Sem `isReplay`, o tick que
  // reprocessa a inscrição criaria a segunda tarefa para o mesmo silêncio, e a
  // diferença não se vê na tela (é só mais uma linha na lista).
  if (result.kind === "advance" && !isReplay && node.type === "internal_task") {
    try {
      await db.criarTarefaInterna?.({
        organization_id: enrollment.organization_id,
        contact_id: enrollment.contact_id,
        enrollment_id: enrollment.id,
        config: node.config,
      });
    } catch (err) {
      // Falha de gravação não pode reverter o avanço (o enrollment avançaria
      // de novo no tick seguinte e tentaria a MESMA tarefa — a trava é o
      // evento, que já está gravado). O warn é o que o suporte lê.
      logger.warn("followup_internal_task_failed", {
        organization_id: enrollment.organization_id,
        enrollment_id: enrollment.id,
        node_id: node.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Nó `crm_update`: mesma trava do lembrete interno (evento já gravado).
  if (result.kind === "advance" && !isReplay && node.type === "crm_update") {
    try {
      await db.atualizarCard?.({
        organization_id: enrollment.organization_id,
        contact_id: enrollment.contact_id,
        enrollment_id: enrollment.id,
        config: node.config,
      });
    } catch (err) {
      logger.warn("followup_crm_update_failed", {
        organization_id: enrollment.organization_id,
        enrollment_id: enrollment.id,
        node_id: node.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Corrida clássica: completeTurn grava `action_sent` com a chave N:steps e
  // avança; um tick/inbound paralelo tenta `action_recheck` com a MESMA chave,
  // perde o insert (replay) e AINDA assim reescrevia current_node_id pro action.
  // Se o evento que já existe é de OUTRO tipo, não aplicar o patch deste result.
  if (isReplay) {
    const frescos = await db.loadEnrollmentEvents(enrollment.id);
    const prior = frescos.find((e) => e.idempotency_key === idemKey);
    if (prior?.event_type && prior.event_type !== wantedType) {
      // Evento do passo gravado; o update da inscrição pode ter se perdido.
      // `wait_started` é o irmão do `action_sent`: o insert ocupa `${nó}:${passo}`
      // e o tick seguinte (resposta do lead) tenta `node_advanced` com a MESMA
      // chave. Sem este resgate o match_reply fica preso para sempre — a
      // mensagem de resposta nunca é enfileirada.
      if (
        result.kind === "advance" &&
        (prior.event_type === "action_sent" || prior.event_type === "wait_started")
      ) {
        await db.updateEnrollment(enrollment.id, enrollment.organization_id, {
          current_node_id: result.next_node_id,
          status: "active",
          next_eval_at: result.next_eval_at.toISOString(),
          steps_taken: enrollment.steps_taken + 1,
          claimed_until: null,
          updated_at: clock().toISOString(),
        });
        tallyOutcome(result, summary);
      }
      return;
    }
  }

  const patch: EnrollmentPatch = {
    steps_taken: enrollment.steps_taken + 1,
    claimed_until: null,
    updated_at: clock().toISOString(),
  };

  switch (result.kind) {
    case "advance":
      patch.current_node_id = result.next_node_id;
      patch.status = "active";
      patch.next_eval_at = result.next_eval_at.toISOString();
      break;
    case "wait":
      patch.current_node_id = enrollment.current_node_id;
      patch.status = result.wake_status ?? "active";
      patch.next_eval_at = result.next_eval_at.toISOString();
      break;
    case "recheck":
      // recheck = action turn in flight: stay on the node, stay active, look again after the
      // recheck delay. No enqueueJob (the whole point) — the in-flight turn owns the send.
      patch.current_node_id = enrollment.current_node_id;
      patch.status = "active";
      patch.next_eval_at = result.next_eval_at.toISOString();
      break;
    case "enqueue_turn": {
      patch.current_node_id = enrollment.current_node_id;
      patch.status = result.wake_status;
      // node.type narrado (union discriminada de FlowNode) — sem cast: dentro
      // do `if`, node.config já é o config do ai_classify de verdade.
      const graceMs =
        node.type === "ai_classify" || node.type === "match_reply"
          ? node.config.grace_timeout_ms
          : ACTION_RECHECK_MS;
      patch.next_eval_at = new Date(clock().getTime() + graceMs).toISOString();
      if (!isReplay) {
        await db.assertServiceBoundary?.(enrollment);
        await enqueueJob({
          organization_id: enrollment.organization_id,
          contact_id: enrollment.contact_id,
          payload: {
            service_boundary: enrollment.service_boundary ?? null,
            followup_enrollment_id: enrollment.id,
            node_id: node.id,
            source_step_key: idemKey,
            purpose: result.purpose,
            ...turnPayloadExtras(node, smartWaits, events, enrollment.contact_id, lead),
            ...(result.fixed_body ? { fixed_body: result.fixed_body } : {}),
          },
        });
      }
      break;
    }
    case "complete":
      patch.current_node_id = enrollment.current_node_id;
      patch.status = "completed";
      patch.next_eval_at = null;
      patch.completed_at = clock().toISOString();
      patch.outcome = result.outcome;
      if (result.cancel_reason) patch.cancel_reason = result.cancel_reason;
      break;
  }

  // Aviso ANTES do `status='completed'`, mesma ordem (e mesma razão) de
  // `markDead`: se cair entre as duas escritas, o enrollment continua
  // claimable e um tick futuro re-executa `complete` → re-tenta o aviso (o
  // índice único da 0224 torna a repetição um no-op). A ordem inversa
  // arriscaria o aviso NUNCA sair.
  const avisoEsgotada = avisoDeRecuperacaoEsgotada(enrollment, result, isReplay);
  if (avisoEsgotada) {
    await db.abrirAvisoRecuperacaoEsgotada?.(avisoEsgotada);
  }

  await db.updateEnrollment(enrollment.id, enrollment.organization_id, patch);

  if (
    result.kind === "advance" &&
    !isReplay &&
    respostaParaGravar &&
    node.type === "match_reply" &&
    node.config.save_to &&
    (node.config.if_exists ?? "overwrite") !== "skip" &&
    !((node.config.if_exists ?? "overwrite") === "confirm" && ehConfirmacao(respostaParaGravar))
  ) {
    try {
      await db.assertServiceBoundary?.(enrollment);
      await db.persistirRespostaFollowup({
        organization_id: enrollment.organization_id,
        contact_id: enrollment.contact_id,
        save_to: interpolarDestino(node.config.save_to, events),
        value: respostaParaGravar,
      });
    } catch (err) {
      logger.warn("followup: gravar resposta falhou; o fluxo já avançou", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (!isReplay) tallyOutcome(result, summary);
}

/**
 * Resposta do WhatsApp neste request — não espera claim/cron.
 * `inboundBody` é o texto desta mensagem (substitui nome já gravado na captação).
 */
export async function aplicarRespostaInbound(
  deps: TickDeps,
  enrollment: EnrollmentRow,
  inboundBody: string,
): Promise<void> {
  const summary: TickSummary = { claimed: 0, advanced: 0, scheduled: 0, failed: 0, dead: 0 };
  await processEnrollment(deps, enrollment, summary, inboundBody);
}

/** Um passo do grafo sem claim global — captação arranca o fluxo novo sem
 *  tratar `waiting_reply` de outro lead como timeout. */
export async function avancarEnrollmentAtivo(
  deps: TickDeps,
  enrollment: EnrollmentRow,
): Promise<void> {
  const summary: TickSummary = { claimed: 0, advanced: 0, scheduled: 0, failed: 0, dead: 0 };
  await processEnrollment(deps, enrollment, summary);
}

async function processEnrollment(
  deps: TickDeps,
  enrollment: EnrollmentRow,
  summary: TickSummary,
  inboundBodyOverride?: string,
): Promise<void> {
  const { db, clock } = deps;
  try {
    await db.assertServiceBoundary?.(enrollment);
    try {
      await db.assertAgenda?.(enrollment);
    } catch (agendaErr) {
      // Escolha do FLUXO em `nao_enviar`: a agenda não segura o PASSO. Quem pula
      // é o ENVIO, que registra `skipped` com o motivo (texto fixo / turno do
      // worker). Reagendar aqui mandaria a mensagem depois do compromisso — o
      // oposto do que a escolha pediu. A guarda de moeda continua valendo: só o
      // pulo por compromisso chega como `AgendaPuladoError`.
      if (!(agendaErr instanceof AgendaPuladoError)) throw agendaErr;
    }
  }
  catch (error) {
    if(error instanceof AgendaDeferredError){
      if(error.protection.motivo === "leitura_indisponivel") throw error;
      await db.updateEnrollment(enrollment.id,enrollment.organization_id,{next_eval_at:error.protection.reavaliar_em,claimed_until:null,last_error:error.message});
      return;
    }
    if (!(error instanceof StaleServiceBoundaryError)) throw error;
    // ⚠️ A ESPERA LONGA MORRE AQUI, E NÃO PODE MORRER CALADA.
    //
    // A fronteira é congelada quando a inscrição nasce, e fica stale quando a
    // conversa fecha, a demanda fecha ou `service_revision` muda — o que, num
    // retorno de semanas, é provável e é justamente o que caracteriza um
    // retorno: o atendimento que o originou ACABOU. Quem espera dias volta e
    // encontra a inscrição cancelada com um motivo que parece rotina.
    //
    // Reancorar aqui não é opção: `beginServiceAtOrigin` é explícito em
    // "nunca usado por job/tick/retry", e fronteira nula é recusada de
    // propósito (`assertCurrentServiceBoundary`, e o teste que a vigia). Enquanto
    // a decisão de arquitetura não vem, o dever é tornar a perda VISÍVEL — um
    // acompanhamento que some sem aviso é a ilha que a doutrina proíbe.
    if (enrollment.status === "dormente") {
      const nome =
        (await db.loadFlowPointerName(enrollment.organization_id, enrollment.pointer_id)) ??
        enrollment.pointer_id;
      await db.insertDeadInboxItem({
        organization_id: enrollment.organization_id,
        title: "Um retorno programado não pôde ser enviado",
        body:
          `O fluxo "${nome}" esperava a data do retorno, mas o atendimento que o originou ` +
          `foi encerrado ou substituído no meio da espera, e o envio foi cancelado ` +
          `(enrollment ${enrollment.id}). Fale com o contato por outro caminho se ainda fizer sentido.`,
        ref_id: enrollment.id,
      });
    }
    await db.updateEnrollment(enrollment.id, enrollment.organization_id, { status: "cancelled", cancel_reason: "Atendimento encerrado ou substituído", claimed_until: null, completed_at: clock().toISOString() });
    return;
  }

  // O RETORNO AGENDADO FALA PRIMEIRO. Com um "te escrevo no dia 30" a caminho, o
  // fluxo de silêncio não insiste por cima: fica segurado até um dia depois do
  // retorno. Resposta do cliente passa (quem reage ao que ele disse não é
  // insistência) — e, no fluxo de silêncio, é o `cancel_on_reply` que decide.
  if (inboundBodyOverride === undefined) {
    const seguraAte = await db.retornoQueSeguraOFluxo?.(enrollment);
    if (seguraAte) {
      await db.insertEnrollmentEvent({
        organization_id: enrollment.organization_id,
        enrollment_id: enrollment.id,
        node_id: enrollment.current_node_id,
        event_type: "held_by_return",
        payload: { next_eval_at: seguraAte },
        idempotency_key: `${enrollment.current_node_id}:${enrollment.steps_taken}:retorno:${seguraAte}`,
      });
      await db.updateEnrollment(enrollment.id, enrollment.organization_id, { next_eval_at: seguraAte, claimed_until: null });
      return;
    }
  }


  if (enrollment.steps_taken > MAX_STEPS) {
    await markDead(db, clock, enrollment, "max_steps");
    summary.dead++;
    return;
  }

  const graph = await db.loadFlowGraph(enrollment.organization_id, enrollment.version_id);
  if (!graph) throw new Error("flow_version_not_found");
  const gatilho = db.gatilhoDoFluxo ? await db.gatilhoDoFluxo(enrollment) : null;
  if (gatilho === GATILHO_DE_RECUPERACAO && (await db.recuperacaoJaPaga?.(enrollment))) {
    await db.updateEnrollment(enrollment.id, enrollment.organization_id, {
      status: "cancelled",
      cancel_reason: MOTIVO_JA_PAGOU,
      next_eval_at: null,
      claimed_until: null,
      completed_at: clock().toISOString(),
    });
    return;
  }
  const acesso = await verificarGrafoDoPlano(enrollment.organization_id, graph, { gatilho });
  if (!acesso.ok) {
    // LEITURA DO PLANO INDISPONÍVEL não é falha DESTE follow-up. Lançar aqui
    // caía em `applyHandlerFailure`: gastava uma tentativa e, passado
    // `max_attempts`, matava o enrollment — um banco fora do ar por uma hora
    // apagava os follow-ups de cliente que paga. Adia sem gastar tentativa; a
    // trava de plano é reavaliada no próximo tick, como no ramo do 403 abaixo.
    if (acesso.status === 503) {
      logger.warn("followup: plano indisponível — adiado sem gastar tentativa", {
        organization_id: enrollment.organization_id,
        enrollment_id: enrollment.id,
      });
      await db.updateEnrollment(enrollment.id, enrollment.organization_id, {
        last_error: "billing_unavailable",
        next_eval_at: new Date(clock().getTime() + ADIAMENTO_SEM_PLANO_MS).toISOString(),
        claimed_until: null,
      });
      return;
    }
    const aviso = `Plano: ${acesso.message}`;
    if (enrollment.last_error !== aviso) await db.insertDeadInboxItem({ organization_id: enrollment.organization_id,
      title: "Um processo aguarda a revisão do plano", body: acesso.message, ref_id: enrollment.id });
    await db.updateEnrollment(enrollment.id, enrollment.organization_id, {
      last_error: aviso, next_eval_at: new Date(clock().getTime() + 86400000).toISOString(), claimed_until: null,
    });
    return;
  }

  const node = graph.nodes.find((n) => n.id === enrollment.current_node_id);
  if (!node) throw new Error("node_not_found");
  if (inboundBodyOverride !== undefined && node.type !== "match_reply" && node.type !== "wait") {
    return;
  }

  const leadRow = await db.loadLeadFacts(enrollment.organization_id, enrollment.contact_id);
  // A espera com horário (`ate_o_horario`) pergunta pelo relógio da organização:
  // "9h às 18h" sem fuso seria em UTC, e o toque sairia cedo demais.
  const temEsperaComHorario = graph.nodes.some(
    (n) => n.type === "wait" && n.config.mode === "fixed" && n.config.ate_o_horario !== undefined,
  );
  const fusoDaOrg =
    temEsperaComHorario && db.loadFusoDaOrganizacao
      ? await db.loadFusoDaOrganizacao(enrollment.organization_id)
      : null;
  const lead: LeadFacts = {
    fuso: fusoDaOrg,
    lead_stage: leadRow.lead_stage,
    tags: leadRow.tags,
    steps_taken: enrollment.steps_taken,
    // Preenchido LOGO ABAIXO, depois que os eventos forem lidos: o desfecho do
    // passo anterior é dado que mora nos eventos, não na linha do lead.
    last_outcome: null,
    contact_name: leadRow.contact_name ?? null,
    custom_fields: leadRow.custom_fields,
  };

  let waitElapsed: boolean | undefined;
  let wokeEarly: boolean | undefined;
  let actionEnqueued: boolean | undefined;
  let actionRecheckCount: number | undefined;
  let actionCompleted: boolean | undefined;
  let planEnqueued: boolean | undefined;
  let planRecheckCount: number | undefined;
  let repeatTaken: number | undefined;
  let repeatTotal: number | null | undefined;
  let matchReplyOcupado = false;
  let events: EnrollmentEventRef[] = [];

  const smartWaits = node.type === "trigger" ? coletarEsperasAdaptativas(graph.nodes) : [];
  const vaiPlanejar = smartWaits.length > 0 && (enrollment.timing_plan ?? null) === null;
  const precisaEventos =
    vaiPlanejar ||
    node.type === "wait" ||
    node.type === "ai_classify" ||
    node.type === "match_reply" ||
    node.type === "action" ||
    node.type === "repeat" ||
    // O `condition` só entra aqui por causa de `last_outcome`: o desfecho do
    // passo anterior mora nos eventos (evento `ai_classified`), e sem lê-los o
    // motor avaliava a condição contra `null` fixo — controle decorativo.
    node.type === "condition";

  if (precisaEventos) {
    events = await db.loadEnrollmentEvents(enrollment.id);
  }

  if (node.type === "condition") {
    lead.last_outcome = ultimoDesfechoDe(events);
  }

  if (vaiPlanejar) {
    planEnqueued = resolveWaitPhase(events, node.id, enrollment.steps_taken);
    planRecheckCount = events.filter((e) => e.node_id === node.id).length;
  }

  if (node.type === "wait" || node.type === "ai_classify" || node.type === "match_reply" || node.type === "action") {
    waitElapsed = resolveWaitPhase(events, node.id, enrollment.steps_taken);
    // match_reply de captação: a confirmação já enfileirou um evento neste nó.
    // O claim seguinte às vezes chega com steps_taken desalinhado da chave
    // `${node}:${steps-1}` — sem o sufixo de ocupação o motor não lê o SIM.
    // Occupancy NÃO implica timeout: wait_started recém-gravado no mesmo
    // request (ALWAYS → menu → espera de novo) faria no_reply/ALWAYS em
    // cadeia e dispararia o fluxo inteiro de uma vez.
    if (node.type === "match_reply") {
      matchReplyOcupado = occupancyEventCount(events, node.id) > 0;
    }
    if (node.type === "ai_classify" || node.type === "match_reply" || node.type === "wait") {
      const wakeKey = `${node.id}:${enrollment.steps_taken}:wake`;
      wokeEarly = events.some((e) => e.node_id === node.id && e.idempotency_key === wakeKey);
    }
    if (node.type === "action") {
      actionEnqueued = waitElapsed;
      // NÃO é `occupancyEventCount`: o dead-man mede ociosidade DESDE A ÚLTIMA
      // prova de vida do turno, e um adiamento de janela é prova de vida. Ver
      // `rechecksOciososDaAcao` / `EVENTO_ACAO_ADIADA` em node-handlers.ts.
      actionRecheckCount = rechecksOciososDaAcao(events, node.id);
      actionCompleted = actionTurnCompleted(events, node.id);
    }
  }
  const textoInbound = inboundBodyOverride?.trim() ?? "";
  if (textoInbound && (node.type === "match_reply" || node.type === "wait")) {
    wokeEarly = true;
  }

  if (node.type === "repeat") {
    repeatTaken = repeatTakenFromEvents(events, node.id);
    repeatTotal = repeatTotalFromEvents(events, node.id);
  }

  let lastInboundBody: string | undefined;
  if (textoInbound && node.type === "match_reply") {
    lastInboundBody = textoInbound;
  } else if (
    (node.type === "match_reply" && (wokeEarly || waitElapsed || matchReplyOcupado)) ||
    (node.type === "repeat" && repeatTotal == null)
  ) {
    // Sempre no contato inteiro: a captação e o WhatsApp podem ser conversas
    // diferentes, e filtrar pela conversation_id do enrollment esconde o SIM.
    lastInboundBody =
      (await db.loadLastInboundBody(
        enrollment.organization_id,
        enrollment.contact_id,
        null,
        node.type === "match_reply"
          ? pisoDoInboundDaEspera(node, events, enrollment.updated_at)
          : enrollment.updated_at,
      )) ?? "";
    if (node.type === "match_reply" && lastInboundBody.trim()) {
      wokeEarly = true;
    }
  }

  const nextAlways = selectEdge(graph.edges, node.id, { type: "always" });
  const proximo = nextAlways ? (graph.nodes.find((n) => n.id === nextAlways.target) ?? null) : null;

  const result = processNode({
    node,
    edges: graph.edges,
    enrollment,
    lead,
    clock,
    waitElapsed,
    wokeEarly,
    lastInboundBody,
    actionEnqueued,
    actionRecheckCount,
    actionCompleted,
    smartWaits,
    planEnqueued,
    planRecheckCount,
    repeatTaken,
    repeatTotal,
    proximo,
  });
  await applyResult(
    deps,
    enrollment,
    node,
    result,
    summary,
    smartWaits,
    events,
    node.type === "match_reply" && wokeEarly ? (lastInboundBody ?? "").trim() || null : null,
    lead,
  );
}

export async function runFollowupTick(deps: TickDeps, opts?: { limit?: number }): Promise<TickSummary> {
  const summary: TickSummary = { claimed: 0, advanced: 0, scheduled: 0, failed: 0, dead: 0 };

  let claimed: EnrollmentRow[];
  try {
    claimed = await deps.db.claimDueEnrollments(opts?.limit ?? DEFAULT_CLAIM_LIMIT, CLAIM_LEASE_SECONDS);
  } catch (err) {
    // Claim falhando é infra (DB fora do ar) — o tick seguinte tenta de novo, e
    // NUNCA lança: derrubar o worker por isso pararia todos os follow-ups.
    //
    // Mas silenciar é o defeito: `claimed: 0` aqui é indistinguível de "nada
    // vencido", que é o estado normal. Se o claim falhar SEMPRE, o follow-up
    // morre inteiro e o sintoma é a ausência de sintoma — ninguém descobre.
    // A doutrina já tem a regra escrita para o audit (`CLAUDE.md`: falha de
    // write gera alerta, não bloqueia); aqui ela vale igual.
    logger.error("followup: claim falhou — tick sem enrollments, NAO e 'nada vencido'", {
      erro: err instanceof Error ? err.message : String(err),
    });
    summary.claim_falhou = true;
    return summary;
  }
  summary.claimed = claimed.length;

  for (const enrollment of claimed) {
    try {
      await processEnrollment(deps, enrollment, summary);
    } catch (err) {
      try {
        // Nunca deixa uma falha de UM enrollment derrubar o tick inteiro.
        await applyHandlerFailure(deps, enrollment, errorMessage(err), summary);
      } catch {
        // Até a escrita de falha falhou (DB fora do ar no meio do tick) — o
        // enrollment fica com o claim até o lease expirar e um tick futuro
        // tenta de novo; nunca deixa isso derrubar os OUTROS enrollments do lote.
      }
    }
  }

  return summary;
}

/** Production adapter: `AdminClient` backed by the real Supabase service-role client. */
export function createSupabaseAdminClient(admin: SupabaseClient): AdminClient {
  const revisions=new Map<string,number>();
  return {
    async assertServiceBoundary(enrollment) { if(!revisions.has(enrollment.id) && enrollment.revision!==undefined) revisions.set(enrollment.id,enrollment.revision); await assertServiceBoundarySupabase(admin, enrollment.service_boundary ?? null); },
    async retornoQueSeguraOFluxo(enrollment) {
      const quando = await quandoDoRetornoVivo(admin, enrollment.organization_id, enrollment.contact_id);
      if (quando === null) return null;
      const { data, error } = await admin
        .from("followup_flow_pointers")
        .select("trigger_config")
        .eq("organization_id", enrollment.organization_id)
        .eq("id", enrollment.pointer_id)
        .maybeSingle();
      if (error) throw new Error(`pointer_query_failed: ${error.message}`);
      const gatilho = triggerConfigSchema.safeParse((data as { trigger_config?: unknown } | null)?.trigger_config);
      if (!gatilho.success || gatilho.data.kind !== "silence") return null;
      return reavaliarDepoisDoRetorno(quando);
    },
    async assertAgenda(enrollment){
      // A escolha do fluxo vale também no tick: sem ela o motor usava `adiar` e
      // segurava todo passo de quem tem horário marcado, mesmo em `enviar`.
      const escolha = await escolhaDoFluxo(admin, enrollment.organization_id, enrollment.id);
      await assertAgendaEffectSupabase(admin,{organizationId:enrollment.organization_id,contactId:enrollment.contact_id,enrollmentId:enrollment.id,nodeId:enrollment.current_node_id,escolhaNoEnvio:escolha});
    },
    async claimDueEnrollments(limit, leaseSeconds) {
      const { data, error } = await admin.rpc("fn_claim_due_followup_enrollments", {
        p_limit: limit,
        p_lease_seconds: leaseSeconds,
      });
      if (error) throw new Error(error.message);
      for(const row of data??[]) revisions.set(row.id,Number(row.revision));
      return (data ?? []) as EnrollmentRow[];
    },
    async gatilhoDoFluxo(enrollment) {
      const { data, error } = await admin
        .from("followup_flow_pointers")
        .select("trigger_config, surface")
        .eq("organization_id", enrollment.organization_id)
        .eq("id", enrollment.pointer_id)
        .maybeSingle();
      if (error) throw new Error(`pointer_query_failed: ${error.message}`);
      // Roteiro de atendimento não é follow-up: a régua dele é a de sempre
      // (`verificarGrafoDoPlano` sem gatilho), como na publicação.
      if ((data as { surface?: unknown } | null)?.surface === "atendimento") return null;
      const config = (data as { trigger_config?: { kind?: unknown; params?: { stage_id?: unknown } } } | null)
        ?.trigger_config;
      const kind = typeof config?.kind === "string" ? config.kind : "manual";
      // Etapa de recuperação de venda vale em todos os planos: o nome decide.
      if (kind !== "stage_change" || typeof config?.params?.stage_id !== "string") return kind;
      const { data: etapa, error: etapaErr } = await admin
        .from("crm_stages")
        .select("name, is_won")
        .eq("organization_id", enrollment.organization_id)
        .eq("id", config.params.stage_id)
        .maybeSingle();
      if (etapaErr) throw new Error(`stage_query_failed: ${etapaErr.message}`);
      const lida = etapa as { name?: string; is_won?: boolean } | null;
      return gatilhoParaOPlano(kind, lida?.name ? { name: lida.name, is_won: lida.is_won === true } : null);
    },
    async recuperacaoJaPaga(enrollment) {
      return recuperacaoJaPaga(admin, enrollment.organization_id, enrollment);
    },
    async loadFlowGraph(orgId, versionId) {
      const { data, error } = await admin
        .from("followup_flow_versions")
        .select("graph")
        .eq("organization_id", orgId)
        .eq("id", versionId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      return flowGraphSchema.parse(data.graph);
    },
    async loadFusoDaOrganizacao(orgId) {
      const { data } = await admin.from("organizations").select("timezone").eq("id", orgId).maybeSingle();
      return (data as { timezone?: string | null } | null)?.timezone ?? null;
    },
    async loadLeadFacts(orgId, contactId) {
      const [{ data: lead, error: leadErr }, { data: contact, error: contactErr }] = await Promise.all([
        admin
          .from("crm_leads")
          .select("stage_id, tags, custom_fields")
          .eq("organization_id", orgId)
          .eq("contact_id", contactId)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin.from("contacts").select("name").eq("organization_id", orgId).eq("id", contactId).maybeSingle(),
      ]);
      if (leadErr) throw new Error(leadErr.message);
      if (contactErr) throw new Error(contactErr.message);
      const custom =
        lead?.custom_fields && typeof lead.custom_fields === "object" && !Array.isArray(lead.custom_fields)
          ? (lead.custom_fields as Record<string, unknown>)
          : {};
      return {
        lead_stage: lead?.stage_id ?? null,
        tags: lead?.tags ?? [],
        contact_name: contact?.name ?? null,
        custom_fields: custom,
      };
    },
    async loadLastInboundBody(orgId, contactId, conversationId, naoAntesDe) {
      const ids = await idsDoContatoEGemeos(admin, orgId, contactId);
      let q = admin
        .from("messages")
        .select("body")
        .eq("organization_id", orgId)
        .in("contact_id", ids)
        .eq("direction", "inbound")
        // A reação (👍) é inbound sem `body` — se contasse, esconderia o "SIM" que ela segue.
        .neq("type", "reaction");
      if (conversationId) q = q.eq("conversation_id", conversationId);
      if (naoAntesDe) q = q.gte("sent_at", naoAntesDe);
      const { data, error } = await q.order("sent_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      return typeof data?.body === "string" ? data.body : null;
    },
    async loadEnrollmentEvents(enrollmentId) {
      const { data, error } = await admin
        .from("followup_enrollment_events")
        .select("node_id, idempotency_key, event_type, payload")
        .eq("enrollment_id", enrollmentId)
        .order("created_at", { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => ({
        node_id: row.node_id,
        idempotency_key: row.idempotency_key,
        event_type: row.event_type,
        payload:
          row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
            ? (row.payload as Record<string, unknown>)
            : null,
      }));
    },
    async insertEnrollmentEvent(event) {
      const { error } = await admin.from("followup_enrollment_events").insert(event);
      if (error) {
        if (error.code === "23505") return { inserted: false };
        throw new Error(error.message);
      }
      return { inserted: true };
    },
    async applyEnrollmentStep(id,orgId,patch,event){
      const revision=revisions.get(id);if(revision===undefined) throw new StaleServiceBoundaryError();
      const {data,error}=await admin.rpc("fn_followup_apply_step",{p_org:orgId,p_id:id,p_revision:revision,p_patch:patch,p_event:event});
      if(error?.code==="23505") return;
      if(isFollowupCasRecusado(error)) throw new StaleServiceBoundaryError();
      if(error) throw error;revisions.set(id,Number(data));
    },
    async updateEnrollment(id, orgId, patch) {
      const revision=revisions.get(id);
      if(revision===undefined) throw new StaleServiceBoundaryError();
      const {data,error}=await admin.rpc("fn_followup_patch",{p_org:orgId,p_id:id,p_revision:revision,p_patch:patch});
      if(isFollowupCasRecusado(error)) throw new StaleServiceBoundaryError();
      if(error) throw new Error(error.message);
      revisions.set(id,Number(data));
    },
    async loadFlowPointerName(orgId, pointerId) {
      const { data, error } = await admin
        .from("followup_flow_pointers")
        .select("name")
        .eq("organization_id", orgId)
        .eq("id", pointerId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data?.name ?? null;
    },
    async insertDeadInboxItem(item) {
      const { error } = await admin.from("agent_inbox_items").insert({
        organization_id: item.organization_id,
        kind: "followup_dead",
        severity: "warn",
        title: item.title,
        body: item.body,
        ref_kind: "followup_enrollment",
        ref_id: item.ref_id,
      });
      if (error) throw new Error(error.message);
    },
    async atualizarCard(item) {
      // Mesmo negócio que o lembrete interno resolve: o mais recente do contato.
      const { data: lead, error: leadErr } = await admin
        .from("crm_leads")
        .select("id, pipeline_id, stage_id, tags")
        .eq("organization_id", item.organization_id)
        .eq("contact_id", item.contact_id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (leadErr) throw new Error(leadErr.message);
      const card = lead as { id: string; pipeline_id: string; stage_id: string; tags: string[] | null } | null;
      if (!card) {
        logger.warn("followup_crm_update_skipped", {
          organization_id: item.organization_id,
          enrollment_id: item.enrollment_id,
          motivo: "sem_negocio",
        });
        return;
      }

      // 1) Etiquetas. Tirar usa a função do banco (a lista é refeita dentro do
      //    UPDATE); pôr junta com o que está gravado agora.
      if (item.config.remover_etiquetas.length) {
        const { error } = await admin.rpc("fn_lead_remover_etiquetas", {
          p_org: item.organization_id,
          p_lead: card.id,
          p_etiquetas: item.config.remover_etiquetas,
        });
        if (error) throw new Error(error.message);
      }
      if (item.config.adicionar_etiquetas.length) {
        const { data: atual, error: tagsErr } = await admin
          .from("crm_leads")
          .select("tags")
          .eq("id", card.id)
          .eq("organization_id", item.organization_id)
          .maybeSingle();
        if (tagsErr) throw new Error(tagsErr.message);
        const tags = ((atual as { tags: string[] | null } | null)?.tags ?? []).map(String);
        const chaves = new Set(tags.map((t) => t.trim().toLowerCase()));
        const novas = item.config.adicionar_etiquetas.filter((t) => !chaves.has(t.trim().toLowerCase()));
        if (novas.length) {
          const { error } = await admin
            .from("crm_leads")
            .update({ tags: [...tags, ...novas], updated_at: new Date().toISOString() })
            .eq("id", card.id)
            .eq("organization_id", item.organization_id);
          if (error) throw new Error(error.message);
        }
      }

      // 2) Etapa. Só dentro do mesmo funil: levar o card a outro funil é
      //    decisão de outra ação (clonar), não de um passo de follow-up.
      if (item.config.etapa_id && item.config.etapa_id !== card.stage_id) {
        const { data: etapa, error: etapaErr } = await admin
          .from("crm_stages")
          .select("id, pipeline_id")
          .eq("id", item.config.etapa_id)
          .eq("organization_id", item.organization_id)
          .maybeSingle();
        if (etapaErr) throw new Error(etapaErr.message);
        const destino = etapa as { id: string; pipeline_id: string } | null;
        if (!destino || destino.pipeline_id !== card.pipeline_id) {
          logger.warn("followup_crm_update_skipped", {
            organization_id: item.organization_id,
            enrollment_id: item.enrollment_id,
            motivo: destino ? "outro_funil" : "etapa_inexistente",
          });
          return;
        }
        await moveLeadHandler(
          admin,
          {
            organization_id: item.organization_id,
            actor: { type: "webhook_source", id: item.enrollment_id },
            requestId: `followup:${item.enrollment_id}`,
          },
          card.id,
          { to_stage_id: destino.id },
        );
      }
    },
    async criarTarefaInterna(item) {
      // O negócio NÃO vem na inscrição (migration 0054 guarda o contato), então
      // ele é resolvido aqui do mesmo jeito que `loadLeadFacts` resolve: o
      // negócio mais recente do contato. Sem negócio a tarefa nasce só com o
      // contato — e `dono_do_lead` sem dono é `sem_dono`, recusa registrada,
      // nunca tarefa órfã na lista.
      const { data: lead, error: leadErr } = await admin
        .from("crm_leads")
        .select("id")
        .eq("organization_id", item.organization_id)
        .eq("contact_id", item.contact_id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (leadErr) throw new Error(leadErr.message);

      const resultado = await criarTarefaNoCrm(admin, {
        organizationId: item.organization_id,
        titulo: item.config.titulo,
        venceEmDias: item.config.vence_em_dias,
        atribuirA: item.config.atribuir_a,
        prioridade: item.config.prioridade,
        leadId: (lead as { id: string } | null)?.id ?? null,
        contactId: item.contact_id,
        descricao: null,
        origem: `followup:${item.enrollment_id}`,
      });
      if (!resultado.ok) {
        logger.warn("followup_internal_task_skipped", {
          organization_id: item.organization_id,
          enrollment_id: item.enrollment_id,
          motivo: resultado.codigo,
        });
      }
    },
    async abrirAvisoRecuperacaoEsgotada(item) {
      // ── A GUARDA DE ANONIMIZAÇÃO DESTA PORTA (issue #701) ──
      //
      // Esta é a QUARTA porta para `appointment_recovery_review`, e era a única
      // sem guarda: as outras três moram em SQL — `fn_meet_redact_contact`
      // resolve os avisos abertos, `fn_appointment_recover` recusa contato
      // anonimizado, e há um bloco de cura no histórico — e quem escreve este
      // `kind` pelo TypeScript não as encontra.
      //
      // Sem guarda, a régua de um contato anonimizado chega ao fim e abre um
      // aviso apontando para o compromisso que a anonimização tinha desligado:
      // o aviso ressuscitando o vínculo que a LGPD mandou cortar.
      //
      // A checagem vem ANTES do insert porque o PostgREST não expressa
      // `insert ... select` — é por isso que o adaptador pg de `turn-bridge.ts`
      // guarda dentro da escrita, e este não pode. O que sustenta esta versão é
      // a CASCATA: desde esta issue ela cancela `followup_enrollments` do mesmo
      // contato, então uma régua viva aqui é uma régua que existia ANTES da
      // redação (a corrida de um turno já reivindicado é o que a guarda cobre).
      //
      // Ler em duas consultas simples, e não com `contacts!inner(is_anonymized)`
      // num join embutido, pelo mesmo motivo declarado em `lib/lgpd/cascata.ts`:
      // o join embutido depende do nome da FK e nenhum teste local o exercita.
      const { data: compromisso, error: compromissoErr } = await admin
        .from("calendar_appointments")
        .select("contact_id")
        .eq("organization_id", item.organization_id)
        .eq("id", item.appointment_id)
        .maybeSingle();
      if (compromissoErr) throw new Error(compromissoErr.message);

      const contatoId = (compromisso as { contact_id: string | null } | null)?.contact_id ?? null;
      if (contatoId) {
        const { data: contato, error: contatoErr } = await admin
          .from("contacts")
          .select("is_anonymized")
          .eq("organization_id", item.organization_id)
          .eq("id", contatoId)
          .maybeSingle();
        // Leitura que falha não vira aviso: a dúvida não pode ser respondida com
        // uma escrita que ressuscita vínculo cortado.
        if (contatoErr) throw new Error(contatoErr.message);
        if ((contato as { is_anonymized: boolean | null } | null)?.is_anonymized === true) return;
      }

      const { error } = await admin.from("agent_inbox_items").insert({
        organization_id: item.organization_id,
        // Reusa o kind da 0224 (mesma família: "a recuperação desta falta
        // precisa de olhar humano") — evita migration só para um rótulo, e a
        // Central já sabe renderizar `ref_kind='appointment'`.
        kind: "appointment_recovery_review",
        severity: "warn",
        title: "Cliente faltou e não respondeu à recuperação",
        body:
          "As mensagens de reengajamento pós-falta foram enviadas e o cliente não respondeu. " +
          "Decida o próximo passo e mova o card no funil.",
        ref_kind: "appointment",
        ref_id: item.appointment_id,
        appointment_revision: item.appointment_revision,
      });
      // 23505 = já há aviso para esta (compromisso, revisão): o índice único
      // `inbox_appointment_revision_unique` (0224) garante um por revisão,
      // inclusive depois de resolvido. Repetição é no-op, não erro.
      if (error && error.code !== "23505") throw new Error(error.message);
    },
    async persistirRespostaFollowup(input) {
      await persistirRespostaFollowupSupabase(admin, input);
    },
  };
}
