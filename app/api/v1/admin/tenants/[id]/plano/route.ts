/**
 * GET  /api/v1/admin/tenants/[id]/plano — o plano da organização e os limites em vigor
 * POST /api/v1/admin/tenants/[id]/plano — ATIVA O ESCALA com os números da proposta
 * PATCH /api/v1/admin/tenants/[id]/plano — liga e desliga os EXTRAS cobrados à parte
 *
 * Desde 19/11/2026 o Escala se contrata pelo checkout, como os outros planos.
 * Este POST ficou para a PROPOSTA: o cliente que precisa de mais do que o
 * pacote do Escala conversa com o dono da plataforma, fecha a proposta e o
 * dono ativa aqui. Grava a assinatura única da organização
 * (`subscriptions`, único por organization_id) com `plan_type = 'escala'`, o
 * período, o valor mensal combinado (para o MRR) e os números da proposta
 * (`limites_personalizados`, migration 0492 — nunca abaixo do pacote base).
 *
 * A ativação em si mora em `lib/billing/plano-sob-medida.ts`, dividida com
 * `POST /api/v1/admin/tenants/sob-medida` (conta nova já com o plano).
 *
 * Só super-admin (requirePlatformAdmin, com MFA quando a política exige).
 * Recusa por cima de uma assinatura do Asaas em vigor sem confirmação
 * explícita: o Asaas continuaria cobrando o plano antigo.
 */
import { type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { requirePlatformAdmin, requirePlatformAdminParaEscrita } from "@/lib/auth/requirePlatformAdmin";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { ativarPlanoSobMedida } from "@/lib/billing/plano-sob-medida";
import { planoSobMedidaSchema } from "@/lib/billing/plano-sob-medida-schema";
import { getOrganizationBilling } from "@/lib/billing";
import {
  LISTA_DE_EXTRAS,
  extrasLidos,
  limitesEfetivos,
  recursosDesligadosLidos,
  type ExtraCobradoAParte,
} from "@/lib/billing/catalogo";

export const dynamic = "force-dynamic";

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const requestId = randomUUID();
  const { id } = await ctx.params;
  if (!UUID_RX.test(id)) return fail("invalid_request", "id inválido.", 400, { requestId });
  try {
    await requirePlatformAdmin();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }
  const admin = createAdminClient();
  const [leitura, { data: assinatura, error }, { data: org }] = await Promise.all([
    getOrganizationBilling(id),
    admin
      .from("subscriptions")
      .select(
        "plan_type, status, current_period_end, asaas_subscription_id, contracted_amount_cents, limites_personalizados, recursos_desligados, extras",
      )
      .eq("organization_id", id)
      .maybeSingle(),
    admin.from("organizations").select("settings").eq("id", id).maybeSingle(),
  ]);
  if (error || !leitura.ok)
    return fail("billing_unavailable", "Não foi possível ler o plano.", 503, { requestId });
  return ok(
    {
      assinatura: assinatura
        ? {
            plano: assinatura.plan_type,
            status: assinatura.status,
            ate: assinatura.current_period_end,
            no_asaas: Boolean(assinatura.asaas_subscription_id),
            valor_mensal_cents: assinatura.contracted_amount_cents,
            extras: extrasLidos(assinatura.extras),
            recursos_desligados: recursosDesligadosLidos(assinatura.recursos_desligados),
          }
        : null,
      /** Quem o dono cadastrou em "Novo cliente com plano sob medida". */
      cliente:
        (org?.settings as { cliente_sob_medida?: Record<string, string | null> } | null)
          ?.cliente_sob_medida ?? null,
      ativo: leitura.billing?.is_active ?? false,
      limites: leitura.billing?.limits ?? null,
      pacote_base_escala: limitesEfetivos("escala", null),
    },
    { requestId },
  );
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const supportDenied = await requireSupportWrite(id);
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  if (!UUID_RX.test(id)) return fail("invalid_request", "id inválido.", 400, { requestId });
  let adminCtx: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    adminCtx = await requirePlatformAdminParaEscrita();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }

  const parsed = planoSobMedidaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", "Confira os números da proposta.", 422, {
      requestId,
      details: parsed.error.flatten(),
    });
  }
  const r = await ativarPlanoSobMedida({
    organizationId: id,
    pedido: parsed.data,
    atorUserId: adminCtx.user.id,
    requestId,
  });
  return r.ok
    ? ok(r.dados, { requestId })
    : fail(r.code, r.message, r.status, { requestId, details: r.details });
}

const extrasSchema = z
  .object({
    extras: z
      .array(z.enum(LISTA_DE_EXTRAS as [ExtraCobradoAParte, ...ExtraCobradoAParte[]]))
      .max(LISTA_DE_EXTRAS.length),
  })
  .strict();

/**
 * Liga e desliga os extras cobrados à parte (prospecção, ligações, nota de voz).
 * Grava a lista INTEIRA (o que não vier, desliga). Só super-admin, e só numa
 * organização que já tem assinatura: extra sem plano não tem o que acompanhar.
 */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const supportDenied = await requireSupportWrite(id);
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  if (!UUID_RX.test(id)) return fail("invalid_request", "id inválido.", 400, { requestId });
  let adminCtx: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    adminCtx = await requirePlatformAdminParaEscrita();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }
  const parsed = extrasSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return fail("validation_failed", "Escolha os extras da lista.", 422, { requestId });
  const extras = [...new Set(parsed.data.extras)];

  const admin = createAdminClient();
  const { data: atual, error: erroAtual } = await admin
    .from("subscriptions")
    .select("id, extras")
    .eq("organization_id", id)
    .maybeSingle();
  if (erroAtual)
    return fail("internal_error", "Não foi possível ler a assinatura.", 500, { requestId });
  if (!atual)
    return fail(
      "state_conflict",
      "Esta organização ainda não tem plano. Os extras entram junto de um plano.",
      409,
      { requestId },
    );
  const { error } = await admin
    .from("subscriptions")
    .update({ extras, updated_at: new Date().toISOString() })
    .eq("organization_id", id)
    .eq("id", atual.id);
  if (error) return fail("internal_error", "Não foi possível gravar os extras.", 500, { requestId });

  void audit({
    action: "billing.extras_alterados",
    actorUserId: adminCtx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: id,
    resourceType: "subscription",
    resourceId: atual.id,
    requestId,
    metadata: { antes: extrasLidos(atual.extras), depois: extras },
  });
  return ok({ organization_id: id, extras }, { requestId });
}
