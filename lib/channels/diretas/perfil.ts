/** Quem está nesta conversa segue a conta do Instagram? `null` = não dá para saber. */
import { createAdminClient } from "@/lib/supabase/admin";

import { acessoDaConta } from "./conta";
import { perfilDoInstagram } from "./instagram-api";

export async function segueOPerfil(organizationId: string, conversationId: string): Promise<boolean | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("conversations")
      .select("provider_conversation_id, channel_sessions:channel_session_id(provider, rede_conta_id)")
      .eq("organization_id", organizationId)
      .eq("id", conversationId)
      .maybeSingle();
    const c = data as unknown as {
      provider_conversation_id: string | null;
      channel_sessions: { provider: string; rede_conta_id: string | null } | null;
    } | null;
    if (c?.channel_sessions?.provider !== "instagram" || !c.provider_conversation_id || !c.channel_sessions.rede_conta_id)
      return null;
    const acesso = await acessoDaConta(admin, {
      organizationId,
      rede: "instagram",
      contaId: c.channel_sessions.rede_conta_id,
    });
    return acesso ? (await perfilDoInstagram(acesso.token, c.provider_conversation_id)).segue : null;
  } catch {
    return null;
  }
}
