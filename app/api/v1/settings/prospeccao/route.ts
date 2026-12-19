/**
 * GET   /api/v1/settings/prospeccao — a voz de quem envia a prospecção.
 * PATCH /api/v1/settings/prospeccao — grava (manager+). (Vindo do produto original.)
 *
 * Fatia `prospeccao` de `organizations.settings`: merge NÃO destrutivo, as demais
 * chaves ficam como estão. Sem segredo aqui (nome, apresentação, diferencial).
 * A organização vem da SESSÃO, nunca do corpo.
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import {
  lerPersonalizacao,
  personalizacaoProspeccaoSchema,
} from "@/lib/prospecting/personalizar";
import { createAdminClient } from "@/lib/supabase/admin";
import { mesclarSettingsDaOrganizacao } from "@/lib/organizacoes/mesclar-settings";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "prospecting_settings" });
  if (!authz.ok) return authz.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organizations")
    .select("settings")
    .eq("id", authz.org.orgId)
    .maybeSingle();
  if (error) return fail("internal_error", error.message, 500, { requestId });

  return ok(
    { personalizacao: lerPersonalizacao((data as { settings?: unknown } | null)?.settings) },
    { requestId },
  );
}

export async function PATCH(req: Request): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "prospecting_settings" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = personalizacaoProspeccaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });

  const admin = createAdminClient();

  // Só a chave `prospeccao`, numa instrução (auditoria run-6, 0598).
  const gravado = await mesclarSettingsDaOrganizacao(admin, authz.org.orgId, { prospeccao: parsed.data });
  if (!gravado) return fail("internal_error", "Falha ao salvar.", 500, { requestId });

  void audit({
    action: "prospecting.settings_updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "organization",
    resourceId: authz.org.orgId,
    requestId,
    metadata: parsed.data as unknown as Record<string, unknown>,
  });

  return ok({ personalizacao: parsed.data }, { requestId });
}
