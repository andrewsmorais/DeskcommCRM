/**
 * GET/POST /api/v1/cron/lembrete-vencimento-pix — os avisos de vencimento de quem
 * paga por Pix (regra em `lib/emails-transacionais/lembrete-pix.ts`). Cartão não
 * entra: a cobrança é automática.
 *
 * Auth: mesmo contrato dos demais crons. Audita SÓ quando enviou ou falhou.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { get } from "@/lib/admin/asaas-leitura";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { linkDoAsaas } from "@/lib/billing/fatura-em-aberto";
import { criarDepsDosEmails } from "@/lib/emails-transacionais/handler";
import {
  enviarLembretesDePix,
  type AssinaturaNoPix,
  type CobrancaDoCiclo,
} from "@/lib/emails-transacionais/lembrete-pix";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const PAGAS = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);
const DIA_MS = 86_400_000;

/** A fatura daquele vencimento. Sem chave ou Asaas fora do ar: `null`. */
async function cobrancaDoCiclo(id: string, vencimento: string): Promise<CobrancaDoCiclo | null> {
  if (!/^sub_[A-Za-z0-9_]+$/.test(id)) return null;
  const r = await get<{ data?: Record<string, unknown>[] }>(`/v3/subscriptions/${id}/payments`);
  if (!r.ok) return null;
  const c = (r.dados.data ?? []).find((p) => p.dueDate === vencimento);
  if (!c) return null;
  return {
    paga: PAGAS.has(String(c.status)),
    url: linkDoAsaas(c.invoiceUrl),
    valorEmCentavos: typeof c.value === "number" ? Math.round(c.value * 100) : null,
  };
}

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  const agora = Date.now();
  // Todas as organizações, de propósito: rodada da instalação.
  const { data, error } = await createAdminClient()
    .from("subscriptions")
    .select(
      "organization_id, plan_type, contracted_amount_cents, current_period_end, asaas_subscription_id",
    )
    .eq("billing_type", "PIX")
    .eq("status", "active")
    .is("canceled_at", null)
    // Plano combinado sem Asaas não tem Pix a pagar.
    .not("asaas_subscription_id", "is", null)
    .gte("current_period_end", new Date(agora - DIA_MS).toISOString())
    .lte("current_period_end", new Date(agora + 8 * DIA_MS).toISOString())
    .order("current_period_end", { ascending: true })
    .limit(500);
  if (error) {
    logger.error("[lembrete-vencimento-pix] leitura falhou", { error: error.message, requestId });
    return fail("internal_error", "Failed to scan subscriptions.", 500, { requestId });
  }
  const resultado = await enviarLembretesDePix(
    criarDepsDosEmails(),
    (data ?? []) as AssinaturaNoPix[],
    cobrancaDoCiclo,
  );
  if (resultado.enviados > 0 || resultado.falhas > 0) {
    void audit({
      action: "billing.pix_reminder_run",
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
