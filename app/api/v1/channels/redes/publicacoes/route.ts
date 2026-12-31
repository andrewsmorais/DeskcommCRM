/** As últimas publicações da conta do Instagram, para escolher no chatbot quais valem. */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { acessoDaConta } from "@/lib/channels/diretas/conta";
import { publicacoesDoInstagram } from "@/lib/channels/diretas/instagram-api";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "chatbot_flows" });
  if (!auth.ok) return auth.response;
  const canal = z.string().uuid().safeParse(new URL(req.url).searchParams.get("canal"));
  if (!canal.success) return fail("validation_error", "Escolha a conta.", 400, { requestId });
  const db = await createClient();
  const { data } = await db
    .from("channel_sessions")
    .select("rede_conta_id")
    .eq("organization_id", auth.org.orgId)
    .eq("id", canal.data)
    .eq("provider", "instagram")
    .is("archived_at", null)
    .maybeSingle();
  const contaId = (data as { rede_conta_id: string | null } | null)?.rede_conta_id;
  if (!contaId) return fail("not_found", "Conta do Instagram não encontrada.", 404, { requestId });
  try {
    const acesso = await acessoDaConta(createAdminClient(), {
      organizationId: auth.org.orgId,
      rede: "instagram",
      contaId,
    });
    if (!acesso) return fail("social_unavailable", "Reconecte o Instagram em Conexões.", 422, { requestId });
    return ok({ publicacoes: await publicacoesDoInstagram(acesso.token) }, { requestId });
  } catch {
    return fail("social_unavailable", "O Instagram não respondeu agora. Tente de novo.", 502, { requestId });
  }
}
