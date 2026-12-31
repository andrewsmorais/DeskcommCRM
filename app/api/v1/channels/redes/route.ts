/**
 * As contas de Instagram, Messenger, TikTok e Telegram ligadas direto na API oficial de cada rede.
 * GET lista; POST conecta o robô do Telegram (as outras passam pela autorização).
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { appDaRede } from "@/lib/channels/diretas/apps";
import { REDES_DIRETAS } from "@/lib/channels/diretas/catalogo";
import { conectarTelegram } from "@/lib/channels/diretas/conectar";
import { ErroDaRede } from "@/lib/channels/diretas/conta";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "channel_sessions" });
  if (!auth.ok) return auth.response;
  const db = await createClient();
  const [contas, instagram, facebook, tiktok] = await Promise.all([
    db
      .from("channel_sessions")
      .select("id, provider, display_name, status, metadata")
      .eq("organization_id", auth.org.orgId)
      .in("provider", [...REDES_DIRETAS])
      .is("archived_at", null)
      .order("created_at", { ascending: true }),
    appDaRede("instagram"),
    appDaRede("facebook"),
    appDaRede("tiktok"),
  ]);
  if (contas.error)
    return fail("internal_error", "Não foi possível ler as conexões.", 500, { requestId, headers });
  return ok(
    {
      disponiveis: { instagram: instagram !== null, facebook: facebook !== null, tiktok: tiktok !== null, telegram: true },
      contas: (contas.data ?? []).map((c) => ({
        id: c.id as string,
        rede: c.provider as string,
        nome: c.display_name as string | null,
        usuario: ((c.metadata as Record<string, unknown> | null)?.rede_usuario as string | null) ?? null,
        status: c.status as string,
      })),
    },
    { requestId, headers },
  );
}

const corpoSchema = z.object({ token: z.string().trim().min(10).max(200) }).strict();

export async function POST(req: Request): Promise<Response> {
  const suporte = await requireSupportWrite();
  if (suporte) return suporte;
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "channel_sessions" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida())
    return fail("mfa_required", "Confirme a verificação em duas etapas.", 403, { requestId, headers });
  const lido = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!lido.success)
    return fail("validation_error", "Cole o token do robô.", 400, { requestId, headers });
  const limite = await checkRateLimit(`redes-conectar:${auth.org.orgId}`, 10, 60);
  if (!limite.allowed)
    return fail("rate_limited", "Aguarde um minuto antes de tentar de novo.", 429, {
      requestId,
      headers: { ...headers, "Retry-After": "60" },
    });
  try {
    const id = await conectarTelegram(createAdminClient(), lido.data.token, {
      organizationId: auth.org.orgId,
      userId: auth.user.id,
      requestId,
    });
    void audit({
      action: "channel.social_configured",
      organizationId: auth.org.orgId,
      actorUserId: auth.user.id,
      resourceType: "channel_session",
      resourceId: id,
      requestId,
      metadata: { rede: "telegram" },
    });
    return ok({ channel_id: id }, { requestId, headers, status: 201 });
  } catch (err) {
    if (err instanceof ErroDaRede)
      return fail("social_unavailable", err.message, err.status, { requestId, headers });
    logger.error("[redes] conexão do Telegram falhou", {
      requestId,
      error: err instanceof Error ? err.message.slice(0, 200) : "desconhecido",
    });
    return fail("internal_error", "Não foi possível conectar. Tente de novo.", 500, { requestId, headers });
  }
}
