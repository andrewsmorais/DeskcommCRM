/**
 * O aviso que a plataforma do cliente manda quando algo muda lá. O endereço já é o
 * segredo (48 caracteres sorteados), como na Captação.
 *
 * Quem lê por link ou API: o aviso só faz reler na hora, e o conteúdo dele é ignorado.
 * Quem escolheu "aviso" como jeito de ler: o corpo traz o agendamento, e só início, fim e
 * código são guardados.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { FormatoInesperado, lerJson } from "@/lib/agenda/externa/ler";
import { COLUNAS_DA_CONEXAO, conexaoDoBanco, fusoDaEmpresa, registrarFalha, sincronizarVencidas } from "@/lib/agenda/externa/sincronizar";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { lerCorpoComTeto } from "@/lib/api/corpo-com-teto";
import { fail, ok } from "@/lib/api/wrappers";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const TETO = 256 * 1024;

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const { token } = await ctx.params;
  if (!/^[0-9a-f]{48}$/.test(token)) return fail("not_found", "unknown webhook token", 404, { requestId });
  if (!(await checkRateLimit(`agenda_externa_in:${token}`, 120, 60)).allowed)
    return fail("rate_limited", "Too many requests.", 429, { requestId, headers: { "Retry-After": "60" } });
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("agenda_externa_conexoes")
    .select(COLUNAS_DA_CONEXAO)
    .eq("aviso_token", token)
    .eq("ativa", true)
    .maybeSingle();
  if (error) return fail("unavailable", "temporarily_unavailable", 503, { requestId, headers: { "Retry-After": "30" } });
  const c = data ? conexaoDoBanco(data as Record<string, unknown>) : null;
  if (!c) return fail("not_found", "unknown webhook token", 404, { requestId });

  if (c.leitura_modo !== "webhook") {
    await sincronizarVencidas(admin, { organizationId: c.organization_id, ownerUserId: c.owner_user_id, validadeMs: 5_000 });
    return ok({ recebido: true }, { requestId });
  }

  const lido = await lerCorpoComTeto(req, TETO, { requestId });
  if (!lido.ok) return lido.response;
  let corpo: unknown;
  try {
    corpo = JSON.parse(await lido.corpo.text());
  } catch {
    return fail("invalid_request", "invalid json", 400, { requestId });
  }
  const org = c.organization_id;
  try {
    const { ocupacoes, canceladas } = lerJson(corpo, c.leitura, await fusoDaEmpresa(admin, org));
    if (canceladas.length)
      await admin.from("agenda_externa_ocupacoes").delete().eq("organization_id", org).eq("conexao_id", c.id).in("external_id", canceladas);
    if (ocupacoes.length) {
      const { error: erro } = await admin.from("agenda_externa_ocupacoes").upsert(
        ocupacoes.map((o) => ({ organization_id: org, conexao_id: c.id, external_id: o.id, starts_at: o.inicio, ends_at: o.fim })),
        { onConflict: "conexao_id,external_id" },
      );
      if (erro) return fail("unavailable", "temporarily_unavailable", 503, { requestId, headers: { "Retry-After": "30" } });
    }
    await admin
      .from("agenda_externa_conexoes")
      .update({ situacao: "healthy", falhas: 0, ultimo_erro: null, last_sync_at: new Date().toISOString() })
      .eq("id", c.id)
      .eq("organization_id", org);
    return ok({ recebido: true, ocupados: ocupacoes.length, liberados: canceladas.length }, { requestId });
  } catch (e) {
    if (!(e instanceof FormatoInesperado)) throw e;
    await registrarFalha(admin, c, e.message);
    return fail("validation_failed", e.message, 422, { requestId });
  }
}
