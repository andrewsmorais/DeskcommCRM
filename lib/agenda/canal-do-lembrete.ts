/**
 * POR QUAL NÚMERO O LEMBRETE SAI (auditoria run-11, F7).
 *
 * O cron pegava qualquer canal `WORKING` da empresa, sem ordem. Quem tem dois ou
 * mais números mandava o lembrete por um que o cliente nunca viu, abrindo outra
 * conversa — ou por um canal que nem é WhatsApp.
 *
 * A ordem: o número da conversa mais recente do contato; sem ela, o número
 * conectado mais antigo da empresa. Só canal de WhatsApp conectado, não
 * arquivado e que aceite texto livre AGORA (no canal oficial, a janela de 24 h
 * fechada recusa a mensagem depois de "enviada").
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  CHANNEL_PROVIDER_SOCIAL,
  CHANNEL_PROVIDER_WEBCHAT,
  transportaMensagem,
} from "@/lib/channels/capabilities";
import { canalAceitaTextoLivreAgora } from "@/lib/channels/janela";

interface Canal {
  id: string;
  provider: string | null;
  status: string | null;
  archived_at: string | null;
}

function serve(canal: Canal | null, ultimaDoCliente: string | null, agora: Date): canal is Canal {
  return (
    canal !== null &&
    canal.status === "WORKING" &&
    canal.archived_at === null &&
    transportaMensagem(canal.provider) &&
    canal.provider !== CHANNEL_PROVIDER_SOCIAL &&
    canal.provider !== CHANNEL_PROVIDER_WEBCHAT &&
    canalAceitaTextoLivreAgora(canal.provider, ultimaDoCliente, agora)
  );
}

export async function canalDoLembrete(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
  agora: Date,
): Promise<string | null> {
  const { data: conversas, error } = await admin
    .from("conversations")
    .select("last_inbound_at, channel_sessions:channel_session_id(id, provider, status, archived_at)")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("is_group", false)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(20);
  if (error) throw new Error(error.message);
  for (const c of (conversas ?? []) as unknown as Array<{
    last_inbound_at: string | null;
    channel_sessions: Canal | null;
  }>) {
    if (serve(c.channel_sessions, c.last_inbound_at, agora)) return c.channel_sessions.id;
  }

  const { data: canais, error: erroDosCanais } = await admin
    .from("channel_sessions")
    .select("id, provider, status, archived_at")
    .eq("organization_id", organizationId)
    .eq("status", "WORKING")
    .order("created_at", { ascending: true });
  if (erroDosCanais) throw new Error(erroDosCanais.message);
  return ((canais ?? []) as Canal[]).find((c) => serve(c, null, agora))?.id ?? null;
}
