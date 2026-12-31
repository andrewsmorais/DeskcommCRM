/**
 * GET/POST /api/v1/cron/avisos-do-cliente — os e-mails que dependem do tempo
 * (regra em `lib/emails-transacionais/avisos-do-cliente.ts`): Pix não pago,
 * e-mail não confirmado, WhatsApp não conectado, teste acabando, pagamento
 * recebido e pagamento em atraso.
 *
 * Auth: mesmo contrato dos demais crons. Audita SÓ quando enviou ou falhou.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { get } from "@/lib/admin/asaas-leitura";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { faturaEmAberto } from "@/lib/billing/fatura-em-aberto";
import {
  enviarAvisosDoCliente,
  type AssinaturaDoAviso,
} from "@/lib/emails-transacionais/avisos-do-cliente";
import { criarDepsDosEmails } from "@/lib/emails-transacionais/handler";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const DIA_MS = 86_400_000;

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  const admin = createAdminClient();
  const agora = Date.now();
  // Todas as organizações, de propósito: rodada da instalação. O corte pega quem
  // mexeu na assinatura há pouco (Pix, atraso, recibo) ou está em teste.
  const { data, error } = await admin
    .from("subscriptions")
    .select(
      "organization_id, plan_type, status, billing_type, billing_cycle, contracted_amount_cents, contracted_at, current_period_start, current_period_end, updated_at, canceled_at, asaas_subscription_id, asaas_payment_id, troca_tipo, troca_plano, troca_efetiva_em",
    )
    .in("status", ["pending", "trialing", "active", "past_due"])
    .is("canceled_at", null)
    .not("asaas_subscription_id", "is", null)
    .or(
      `updated_at.gte.${new Date(agora - 6 * DIA_MS).toISOString()},contracted_at.gte.${new Date(agora - 8 * DIA_MS).toISOString()}`,
    )
    .order("updated_at", { ascending: false })
    .limit(1000);
  if (error) {
    logger.error("[avisos-do-cliente] leitura falhou", { error: error.message, requestId });
    return fail("internal_error", "Failed to scan subscriptions.", 500, { requestId });
  }

  const resultado = await enviarAvisosDoCliente(
    criarDepsDosEmails(),
    (data ?? []) as AssinaturaDoAviso[],
    {
      fatura: faturaEmAberto,
      async valorPago(id) {
        if (!/^pay_[A-Za-z0-9_]+$/.test(id)) return null;
        const r = await get<{ value?: unknown }>(`/v3/payments/${id}`);
        const v = r.ok ? r.dados.value : null;
        return typeof v === "number" && v > 0 ? Math.round(v * 100) : null;
      },
      async jaConectouWhatsapp(org) {
        const r = await admin
          .from("channel_sessions")
          .select("id")
          .eq("organization_id", org)
          .or("status.eq.WORKING,phone_number.not.is.null")
          .limit(1);
        if (r.error) throw new Error(r.error.message);
        if ((r.data ?? []).length > 0) return true;
        // Número que caiu agora, mas já conversou: não é "ainda não conectou".
        const c = await admin
          .from("conversations")
          .select("id")
          .eq("organization_id", org)
          .limit(1);
        if (c.error) throw new Error(c.error.message);
        return (c.data ?? []).length > 0;
      },
      async emailDePlanoDesde(org, desde) {
        const r = await admin
          .from("transactional_email_log")
          .select("dedupe_key")
          .eq("organization_id", org)
          .in("tipo", ["boas_vindas", "plano_contratado", "escala_ativo"])
          .gte("created_at", desde)
          .limit(1);
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []).length > 0;
      },
    },
  );
  if (resultado.enviados > 0 || resultado.falhas > 0) {
    void audit({
      action: "billing.customer_emails_run",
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
