/**
 * GET/POST /api/v1/cron/conferir-pagamentos — a CONFERÊNCIA das cobranças do
 * agente (0589), a cada 15 minutos.
 *
 * Duas coisas, nesta ordem, por cobrança pendente:
 *
 * 1. Pergunta ao banco se foi paga. O aviso do banco é o caminho rápido, mas
 *    pode falhar (servidor fora do ar na hora, fila pausada do lado do banco);
 *    sem esta rodada, uma cobrança paga ficaria "aguardando" para sempre e o
 *    cliente que já pagou receberia recuperação. Passada a validade do link sem
 *    pagamento, a cobrança vira `expired`.
 * 2. Se a organização escolheu um AGENTE DE RECUPERAÇÃO e a espera passou sem
 *    pagamento (conferido no passo 1, nunca presumido), a conversa passa para
 *    ele (`transferirAgenteDaConversa`, motivo `regra_de_automacao`). Uma vez
 *    só por cobrança (`recovery_started_at`).
 *
 * O follow-up de recuperação (a sequência de mensagens com tempo) não mora
 * aqui: ele nasce sozinho quando o negócio entra em "Aguardando pagamento" e
 * para sozinho quando sai — ver `lib/billing/followup-pelo-chatbot.ts`.
 *
 * Auth: mesmo contrato dos demais crons. Audita SÓ quando mudou algo.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import {
  transferirAgenteDaConversa,
  TransferenciaDeAgenteRecusada,
} from "@/lib/agent-engine/agent/transferir-agente";
import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import {
  COLUNAS_DA_COBRANCA,
  conferirAgora,
  type LinhaDaCobranca,
} from "@/lib/pagamentos/cobrancas";
import { conexaoDaOrganizacao, type ConexaoDePagamento } from "@/lib/pagamentos/conexao";
import { ehProvedorDePagamento } from "@/lib/pagamentos/tipos";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Cobrança nova demais: o aviso ainda deve chegar sozinho. */
const IDADE_MINIMA_MINUTOS = 10;
/** Não pergunta de novo ao banco antes disto. */
const INTERVALO_MINUTOS = 30;
/** Cobrança mais velha que isto não é mais conferida. */
const IDADE_MAXIMA_DIAS = 7;
const LOTE = 100;

export interface ResultadoDaConferencia {
  conferidas: number;
  pagas: number;
  vencidas: number;
  passadasAoAgente: number;
  falhas: number;
}

/** A cobrança está na hora de ir para o agente de recuperação? PURO. */
export function horaDaRecuperacao(
  cobranca: Pick<LinhaDaCobranca, "status" | "created_at" | "recovery_started_at" | "conversation_id">,
  conexao: Pick<ConexaoDePagamento, "agenteDeRecuperacaoId" | "esperaMinutos">,
  agora: number,
): boolean {
  if (!conexao.agenteDeRecuperacaoId || !cobranca.conversation_id) return false;
  if (cobranca.recovery_started_at) return false;
  if (cobranca.status !== "pending" && cobranca.status !== "expired") return false;
  return agora - Date.parse(cobranca.created_at) >= conexao.esperaMinutos * 60_000;
}

/** Marca a cobrança como olhada agora — ela vai para o fim da fila da rodada. */
async function tocar(admin: SupabaseClient, c: LinhaDaCobranca, agora: number): Promise<void> {
  await admin
    .from("payment_charges")
    .update({ last_checked_at: new Date(agora).toISOString() })
    .eq("organization_id", c.organization_id)
    .eq("id", c.id);
}

/**
 * Há, na MESMA conversa, uma cobrança paga (ou estornada depois de paga) criada
 * no mesmo instante ou depois desta? Então o cliente pagou o link mais novo, e
 * esta não é dívida a recuperar. Erro de leitura → `false` (segue a regra antiga:
 * recuperar quem pode não ter pago é melhor do que esquecer quem não pagou).
 */
async function clienteJaPagouDepois(
  admin: ReturnType<typeof createAdminClient>,
  c: { id: string; organization_id: string; conversation_id: string | null; created_at: string },
): Promise<boolean> {
  if (!c.conversation_id) return false;
  const { data, error } = await admin
    .from("payment_charges")
    .select("id")
    .eq("organization_id", c.organization_id)
    .eq("conversation_id", c.conversation_id)
    .in("status", ["paid", "refunded"])
    .gte("created_at", c.created_at)
    .neq("id", c.id)
    .limit(1);
  return !error && Array.isArray(data) && data.length > 0;
}

export async function conferirPagamentos(
  admin: SupabaseClient,
  agora: number = Date.now(),
): Promise<ResultadoDaConferencia> {
  const total: ResultadoDaConferencia = {
    conferidas: 0,
    pagas: 0,
    vencidas: 0,
    passadasAoAgente: 0,
    falhas: 0,
  };
  const limiteNovo = new Date(agora - IDADE_MINIMA_MINUTOS * 60_000).toISOString();
  const limiteVelho = new Date(agora - IDADE_MAXIMA_DIAS * 86_400_000).toISOString();
  const limiteDeConferencia = new Date(agora - INTERVALO_MINUTOS * 60_000).toISOString();

  // Pendentes (para conferir) e vencidas sem recuperação iniciada (para o agente).
  const { data, error } = await admin
    .from("payment_charges")
    .select(COLUNAS_DA_COBRANCA + ", last_checked_at")
    .or("status.eq.pending,and(status.eq.expired,recovery_started_at.is.null)")
    .lt("created_at", limiteNovo)
    .gt("created_at", limiteVelho)
    // A menos conferida primeiro: a rodada gira por todas, sem prender nas mesmas.
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(LOTE);
  if (error) throw new Error(`leitura das cobranças falhou: ${error.message}`);
  const cobrancas = (data ?? []) as unknown as (LinhaDaCobranca & { last_checked_at: string | null })[];

  // Por organização E banco: cada cobrança é conferida no banco que a criou, mesmo
  // que a empresa tenha escolhido outro banco para o agente depois.
  const conexoes = new Map<string, ConexaoDePagamento | null>();
  for (const c of cobrancas) {
    try {
      const chave = `${c.organization_id}:${c.provider}`;
      if (!conexoes.has(chave)) {
        conexoes.set(
          chave,
          ehProvedorDePagamento(c.provider)
            ? await conexaoDaOrganizacao(admin, c.organization_id, c.provider)
            : null,
        );
      }
      const conexao = conexoes.get(chave);
      if (!conexao) {
        await tocar(admin, c, agora);
        continue;
      }

      let estado = c.status;
      if (estado === "pending" && (!c.last_checked_at || c.last_checked_at < limiteDeConferencia)) {
        estado = await conferirAgora(admin, c, conexao);
        total.conferidas++;
        if (estado === "paid") total.pagas++;
        if (estado === "expired") total.vencidas++;
      }

      if (!horaDaRecuperacao({ ...c, status: estado }, conexao, agora)) {
        // Vencida que não vai a agente nenhum: anda na fila, para não prender o lote.
        if (estado === "expired" && c.status === "expired") await tocar(admin, c, agora);
      } else if (await clienteJaPagouDepois(admin, c)) {
        // Auditoria run-5 (16/12/2026): o cliente pagou OUTRA cobrança desta
        // conversa, criada depois desta (link novo por vencimento ou troca de
        // valor). Não vai para recuperação — e esta sai da fila de vez.
        const marca = new Date(agora).toISOString();
        await admin
          .from("payment_charges")
          .update({ recovery_started_at: marca, last_checked_at: marca })
          .eq("organization_id", c.organization_id)
          .eq("id", c.id)
          .is("recovery_started_at", null);
      } else {
        // Marca antes de passar: duas rodadas sobrepostas não passam duas vezes.
        const { data: marcada } = await admin
          .from("payment_charges")
          .update({ recovery_started_at: new Date(agora).toISOString() })
          .eq("organization_id", c.organization_id)
          .eq("id", c.id)
          .is("recovery_started_at", null)
          .in("status", ["pending", "expired"])
          .select("id");
        if (!marcada || marcada.length === 0) continue;
        try {
          await transferirAgenteDaConversa(getRequestPool(), {
            organizationId: c.organization_id,
            conversationId: c.conversation_id!,
            agenteDestinoId: conexao.agenteDeRecuperacaoId!,
            motivo: "regra_de_automacao",
          });
          total.passadasAoAgente++;
        } catch (err) {
          // Já está com o agente, ou a conversa é de campanha: não é falha nossa.
          if (!(err instanceof TransferenciaDeAgenteRecusada)) throw err;
          logger.info("[conferir-pagamentos] passagem ao agente de recuperação recusada", {
            organizationId: c.organization_id,
            codigo: err.codigo,
          });
        }
      }
    } catch (err) {
      total.falhas++;
      logger.error("[conferir-pagamentos] cobrança falhou", {
        organizationId: c.organization_id,
        chargeId: c.id,
        error: err instanceof Error ? err.message.slice(0, 200) : String(err),
      });
    }
  }
  return total;
}

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  let resultado: ResultadoDaConferencia;
  try {
    resultado = await conferirPagamentos(createAdminClient());
  } catch (err) {
    logger.error("[conferir-pagamentos] rodada falhou", {
      error: err instanceof Error ? err.message : String(err),
      requestId,
    });
    return fail("internal_error", "Failed to check payments.", 500, { requestId });
  }
  if (resultado.pagas > 0 || resultado.vencidas > 0 || resultado.passadasAoAgente > 0 || resultado.falhas > 0) {
    void audit({
      action: "pagamento.conferencia_run",
      organizationId: null,
      bypassedRls: true,
      metadata: { ...resultado },
      requestId,
    });
  }
  return ok(resultado, { requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
