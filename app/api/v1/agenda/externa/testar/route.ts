/** O botão "Testar leitura": vai à plataforma com o que está na tela e mostra o que entendeu. Não grava nada. */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { conexaoSchema, servidoresDaConexao } from "@/lib/agenda/externa/schema";
import { abrirChave, conexaoDoBanco, COLUNAS_DA_CONEXAO, fusoDaEmpresa, lerPlataforma } from "@/lib/agenda/externa/sincronizar";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const corpo = z.object({ id: z.string().uuid().nullish(), conexao: z.unknown() }).strict();

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "agenda_externa", plano: "webhooks" });
  if (!authz.ok) return authz.response;
  const t = (x: string) => traduzir(x, authz.user.idioma);
  const org = authz.org.orgId;
  if (!(await checkRateLimit(`agenda-externa-teste:${org}`, 15, 60)).allowed)
    return fail("rate_limited", t("Muitas alterações em pouco tempo. Tente de novo em instantes."), 429, { requestId });
  const p = corpo.safeParse(await req.json().catch(() => null));
  const c = p.success ? conexaoSchema.safeParse(p.data.conexao) : null;
  if (!p.success || !c?.success)
    return fail("validation_failed", t(c?.error?.issues[0]?.message ?? "Campos inválidos."), 422, { requestId });
  if (c.data.leitura_modo !== "ical" && c.data.leitura_modo !== "api")
    return fail("validation_failed", t("Esse jeito de ler não tem teste."), 422, { requestId });

  const admin = createAdminClient();
  let chave: string | null = c.data.chave || null;
  if (c.data.chave === undefined && p.data.id) {
    const { data } = await admin
      .from("agenda_externa_conexoes")
      .select(COLUNAS_DA_CONEXAO)
      .eq("id", p.data.id)
      .eq("organization_id", org)
      .maybeSingle();
    const gravada = data ? conexaoDoBanco(data as Record<string, unknown>) : null;
    const conhecidos = gravada ? servidoresDaConexao(gravada) : new Set<string>();
    if (gravada?.chave_enc) {
      if ([...servidoresDaConexao(c.data)].some((s) => !conhecidos.has(s)))
        return fail("validation_failed", t("O endereço mudou de servidor. Digite a chave de novo para confirmar."), 422, { requestId });
      chave = (await abrirChave(admin, gravada.chave_enc)) ?? null;
    }
  }
  const agora = new Date();
  const fuso = await fusoDaEmpresa(admin, org);
  const r = await lerPlataforma(c.data, chave, fuso, agora);
  if (!r.ok) return fail("validation_failed", t(r.erro), 422, { requestId });
  const proximos = r.lido.ocupacoes
    .filter((o) => Date.parse(o.fim) > agora.getTime())
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
  return ok(
    { total: proximos.length, proximos: proximos.slice(0, 5).map(({ inicio, fim }) => ({ inicio, fim })), fuso },
    { requestId },
  );
}
