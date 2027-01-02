/** Alterar e remover uma agenda de outra plataforma. */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { servidoresDaConexao } from "@/lib/agenda/externa/schema";
import { conexaoDoBanco, COLUNAS_DA_CONEXAO, sincronizarConexao } from "@/lib/agenda/externa/sincronizar";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { donoValido, lerCorpo } from "../_comum";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agenda_externa", plano: "webhooks" });
  if (!authz.ok) return authz.response;
  const t = (x: string) => traduzir(x, authz.user.idioma);
  const org = authz.org.orgId;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", t("Não encontrado."), 404, { requestId });
  const lido = await lerCorpo(req);
  if (!lido.ok) return fail("validation_failed", t(lido.mensagem), 422, { requestId });
  const { chave, ...c } = lido.c;
  const admin = createAdminClient();
  const { data: antes } = await admin
    .from("agenda_externa_conexoes")
    .select(COLUNAS_DA_CONEXAO)
    .eq("id", id)
    .eq("organization_id", org)
    .maybeSingle();
  const anterior = antes ? conexaoDoBanco(antes as Record<string, unknown>) : null;
  if (!anterior) return fail("not_found", t("Não encontrado."), 404, { requestId });
  if (!(await donoValido(admin, org, c.owner_user_id)))
    return fail("validation_failed", t("Essa pessoa não é da sua equipe."), 422, { requestId });

  // A chave guardada só segue para servidor que ela já conhecia.
  if (chave === undefined && anterior.chave_enc) {
    const conhecidos = servidoresDaConexao(anterior);
    if ([...servidoresDaConexao(c)].some((s) => !conhecidos.has(s)))
      return fail("validation_failed", t("O endereço mudou de servidor. Digite a chave de novo para confirmar."), 422, { requestId });
  }
  const chave_enc = chave === undefined ? anterior.chave_enc : chave ? await encryptWebhookSecret(admin, chave) : null;
  if (chave && !chave_enc) return fail("validation_failed", t("Não consegui guardar a chave com segurança."), 422, { requestId });

  const { data, error } = await admin
    .from("agenda_externa_conexoes")
    .update({ ...c, chave_enc, falhas: 0, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", org)
    .select(COLUNAS_DA_CONEXAO)
    .single();
  if (error) return fail("internal_error", error.message, 500, { requestId });
  // Quem deixou de ler por aqui não pode continuar bloqueado pelo retrato velho.
  if (c.leitura_modo !== anterior.leitura_modo)
    await admin.from("agenda_externa_ocupacoes").delete().eq("conexao_id", id).eq("organization_id", org);
  await audit({
    actorUserId: authz.user.id,
    action: "agenda.outra_plataforma_alterada",
    organizationId: org,
    resourceType: "agenda_externa_conexoes",
    resourceId: id,
    requestId,
    metadata: { leitura: c.leitura_modo, envia: Boolean(c.escrita), ativa: c.ativa, trocou_chave: chave !== undefined },
  });
  const conexao = conexaoDoBanco(data as Record<string, unknown>);
  const leitura = conexao && c.ativa ? await sincronizarConexao(admin, conexao) : { ok: true };
  return ok({ id, leitura }, { requestId });
}

export async function DELETE(_req: NextRequest, ctx: Ctx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agenda_externa" });
  if (!authz.ok) return authz.response;
  const t = (x: string) => traduzir(x, authz.user.idioma);
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", t("Não encontrado."), 404, { requestId });
  const { data, error } = await createAdminClient()
    .from("agenda_externa_conexoes")
    .delete()
    .eq("id", id)
    .eq("organization_id", authz.org.orgId)
    .select("id");
  if (error) return fail("internal_error", error.message, 500, { requestId });
  if (!data?.length) return fail("not_found", t("Não encontrado."), 404, { requestId });
  await audit({
    actorUserId: authz.user.id,
    action: "agenda.outra_plataforma_removida",
    organizationId: authz.org.orgId,
    resourceType: "agenda_externa_conexoes",
    resourceId: id,
    requestId,
  });
  return ok({ id }, { requestId });
}
