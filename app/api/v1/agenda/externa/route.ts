/**
 * A agenda de outra plataforma: listar e ligar. Só administrador — a configuração tem
 * chave de outro sistema e link privado. A chave entra, é cifrada e nunca volta.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { conexaoDoBanco, COLUNAS_DA_CONEXAO, sincronizarConexao } from "@/lib/agenda/externa/sincronizar";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { COLUNAS_DA_TELA, donoValido, lerCorpo, naTela, novoToken } from "./_comum";

export const dynamic = "force-dynamic";
const MAX_CONEXOES = 20;

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agenda_externa" });
  if (!authz.ok) return authz.response;
  const admin = createAdminClient();
  const org = authz.org.orgId;
  const [{ data, error }, { data: falhas }] = await Promise.all([
    admin.from("agenda_externa_conexoes").select(COLUNAS_DA_TELA).eq("organization_id", org).order("created_at"),
    admin.from("agenda_externa_vinculos").select("conexao_id").eq("organization_id", org).eq("situacao", "falhou").limit(500),
  ]);
  if (error) return fail("internal_error", error.message, 500, { requestId });
  return ok(
    (data ?? [])
      .map((l) => naTela(l as Record<string, unknown>, (falhas ?? []).filter((f) => f.conexao_id === l.id).length, req))
      .filter((c) => c !== null),
    { requestId },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agenda_externa", plano: "webhooks" });
  if (!authz.ok) return authz.response;
  const t = (x: string) => traduzir(x, authz.user.idioma);
  const org = authz.org.orgId;
  if (!(await checkRateLimit(`agenda-externa:${org}`, 30, 60)).allowed)
    return fail("rate_limited", t("Muitas alterações em pouco tempo. Tente de novo em instantes."), 429, { requestId });
  const lido = await lerCorpo(req);
  if (!lido.ok) return fail("validation_failed", t(lido.mensagem), 422, { requestId });
  const { chave, ...c } = lido.c;
  const admin = createAdminClient();
  if (!(await donoValido(admin, org, c.owner_user_id)))
    return fail("validation_failed", t("Essa pessoa não é da sua equipe."), 422, { requestId });
  const { count } = await admin
    .from("agenda_externa_conexoes")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org);
  if ((count ?? 0) >= MAX_CONEXOES) return fail("conflict", t("Você chegou ao limite de agendas ligadas."), 409, { requestId });
  const chave_enc = chave ? await encryptWebhookSecret(admin, chave) : null;
  if (chave && !chave_enc) return fail("validation_failed", t("Não consegui guardar a chave com segurança."), 422, { requestId });

  const { data, error } = await admin
    .from("agenda_externa_conexoes")
    .insert({ ...c, chave_enc, aviso_token: novoToken(), organization_id: org })
    .select(COLUNAS_DA_CONEXAO)
    .single();
  if (error) return fail("internal_error", error.message, 500, { requestId });
  await audit({
    actorUserId: authz.user.id,
    action: "agenda.outra_plataforma_ligada",
    organizationId: org,
    resourceType: "agenda_externa_conexoes",
    resourceId: data.id as string,
    requestId,
    metadata: { leitura: c.leitura_modo, envia: Boolean(c.escrita) },
  });
  const conexao = conexaoDoBanco(data as Record<string, unknown>);
  const primeira = conexao && c.ativa ? await sincronizarConexao(admin, conexao) : { ok: true };
  return ok({ id: data.id, leitura: primeira }, { requestId, status: 201 });
}
