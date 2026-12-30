"use server";

/**
 * Server Action: mark the active org's Nuvemshop integration as disconnected.
 *
 * MVP scope: flips `status='disconnected'`, clears tokens, and audits. Webhook
 * cleanup on Nuvemshop's side is best-effort (deferred to a worker because we
 * may not have a valid token if the disconnect was triggered by token expiry).
 */

import { supportWriteError } from "@/lib/impersonate/support";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { loadAuthUser, mfaEmDivida, resolveActiveOrg } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

export type DisconnectResult =
  | { ok: true }
  | { ok: false; error: "auth_required" | "no_active_org" | "forbidden" | "not_connected" | "db_error" | "mfa_required" };

export async function disconnectNuvemshop(): Promise<DisconnectResult> {
  const user = await loadAuthUser();
  if (!user) return { ok: false, error: "auth_required" };

  if (supportWriteError(user.support)) return { ok: false, error: "forbidden" };
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) return { ok: false, error: "no_active_org" };

  if (activeOrg.role !== "admin" && !user.is_platform_admin) {
    return { ok: false, error: "forbidden" };
  }
  // Depois do papel: quem TEM a verificação em duas etapas prova o código
  // nesta sessão (trazido do produto original). Esta ação grava pelo client de
  // serviço, que passa por cima da trava do banco.
  if (await mfaEmDivida()) return { ok: false, error: "mfa_required" };

  const admin = createAdminClient();
  const { data: existing, error: lookupErr } = await admin
    .from("tenant_integrations")
    .select("id")
    .eq("organization_id", activeOrg.orgId)
    .eq("provider", "nuvemshop")
    .maybeSingle();

  if (lookupErr) return { ok: false, error: "db_error" };
  if (!existing) return { ok: false, error: "not_connected" };

  // Desligada, a loja não precisa mais do acesso guardado: ligar de novo sempre
  // pede um novo. A coluna é obrigatória, então entra um valor sem uso. Sem chave
  // de cifra a conexão é desligada do mesmo jeito.
  const semUso = await encryptWebhookSecret(admin, "desconectada");
  const { error: updErr } = await admin
    .from("tenant_integrations")
    .update({
      ...(semUso ? { oauth_access_token_encrypted: semUso } : {}),
      status: "disconnected",
      status_reason: "user_disconnected",
    })
    .eq("id", existing.id)
    .eq("organization_id", activeOrg.orgId);

  if (updErr) return { ok: false, error: "db_error" };

  await audit({
    action: "nuvemshop.disconnected",
    organizationId: activeOrg.orgId,
    actorUserId: user.id,
    resourceType: "tenant_integration",
    resourceId: existing.id,
  });

  revalidatePath("/app/integrations/nuvemshop");
  return { ok: true };
}
