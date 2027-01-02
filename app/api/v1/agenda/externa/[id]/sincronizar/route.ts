/** "Atualizar agora": relê a plataforma e tenta de novo o que não foi. */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { enviarPendentes } from "@/lib/agenda/externa/enviar";
import { conexaoDoBanco, COLUNAS_DA_CONEXAO, sincronizarConexao } from "@/lib/agenda/externa/sincronizar";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agenda_externa", plano: "webhooks" });
  if (!authz.ok) return authz.response;
  const t = (x: string) => traduzir(x, authz.user.idioma);
  const org = authz.org.orgId;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", t("Não encontrado."), 404, { requestId });
  if (!(await checkRateLimit(`agenda-externa:${org}`, 30, 60)).allowed)
    return fail("rate_limited", t("Muitas alterações em pouco tempo. Tente de novo em instantes."), 429, { requestId });
  const admin = createAdminClient();
  const { data } = await admin
    .from("agenda_externa_conexoes")
    .select(COLUNAS_DA_CONEXAO)
    .eq("id", id)
    .eq("organization_id", org)
    .eq("ativa", true)
    .maybeSingle();
  const conexao = data ? conexaoDoBanco(data as Record<string, unknown>) : null;
  if (!conexao) return fail("not_found", t("Não encontrado."), 404, { requestId });
  const leitura = await sincronizarConexao(admin, conexao);
  const { data: refeitos } = await admin
    .from("agenda_externa_vinculos")
    .update({ situacao: "tentar", tentativas: 0 })
    .eq("conexao_id", id)
    .eq("organization_id", org)
    .eq("situacao", "falhou")
    .select("id");
  const envio = await enviarPendentes(admin, org);
  await audit({
    actorUserId: authz.user.id,
    action: "agenda.outra_plataforma_sincronizada",
    organizationId: org,
    resourceType: "agenda_externa_conexoes",
    resourceId: id,
    requestId,
    metadata: { leitura_ok: leitura.ok, refeitos: refeitos?.length ?? 0, ...envio },
  });
  return ok({ leitura, envio }, { requestId });
}
