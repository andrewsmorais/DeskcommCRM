/**
 * Para quem o Instagram e o Messenger deixam mandar AGORA (a regra da Meta é a mesma).
 *
 * Quem escreveu nas últimas 24 h recebe normalmente. Quem só COMENTOU pode receber UMA
 * mensagem, em até 7 dias, endereçada ao comentário; a segunda só depois que a pessoa
 * responder. `rede_comentarios.direto_enviado_em` é a trava: marcada antes do envio e
 * devolvida se a Meta recusar.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { DADOS_DA_REDE, PREFIXO_DO_COMENTARIO } from "./catalogo";

export type DestinoNaMeta = { id: string } | { comment_id: string };

const DIA = 24 * 60 * 60 * 1000;

export interface Destino {
  destino: DestinoNaMeta;
  /** Chamada quando o envio é recusado: a vez do comentário volta. */
  devolver: () => Promise<void>;
}

export async function destinoNaMeta(
  admin: SupabaseClient,
  a: { rede: "instagram" | "facebook"; organizationId: string; sessionId: string; pessoaId: string },
  agora = Date.now(),
): Promise<Destino> {
  const livre: Destino = { destino: { id: a.pessoaId }, devolver: async () => {} };
  const { data: conversa, error } = await admin
    .from("conversations")
    .select("id")
    .eq("organization_id", a.organizationId)
    .eq("channel_session_id", a.sessionId)
    .eq("provider_conversation_id", a.pessoaId)
    .maybeSingle();
  if (error) throw new Error("rede_conversa_lookup_failed");
  if (!conversa) return livre;
  const conversationId = (conversa as { id: string }).id;

  const { data: escritas, error: erroDasEscritas } = await admin
    .from("messages")
    .select("id")
    .eq("organization_id", a.organizationId)
    .eq("conversation_id", conversationId)
    .eq("direction", "inbound")
    .not("external_id", "like", `${PREFIXO_DO_COMENTARIO}%`)
    .gte("sent_at", new Date(agora - DIA).toISOString())
    .limit(1);
  if (erroDasEscritas) throw new Error("rede_janela_lookup_failed");
  if ((escritas ?? []).length > 0) return livre;

  const { data: pendentes, error: erroDosPendentes } = await admin
    .from("rede_comentarios")
    .select("id, comentario_id")
    .eq("organization_id", a.organizationId)
    .eq("conversation_id", conversationId)
    .is("direto_enviado_em", null)
    .gte("created_at", new Date(agora - 7 * DIA).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  if (erroDosPendentes) throw new Error("rede_comentario_lookup_failed");
  const pendente = (pendentes ?? [])[0] as { id: string; comentario_id: string } | undefined;
  if (pendente) {
    const { data: minha } = await admin
      .from("rede_comentarios")
      .update({ direto_enviado_em: new Date(agora).toISOString() })
      .eq("organization_id", a.organizationId)
      .eq("id", pendente.id)
      .is("direto_enviado_em", null)
      .select("id")
      .maybeSingle();
    if (minha)
      return {
        destino: { comment_id: pendente.comentario_id },
        devolver: async () => {
          await admin
            .from("rede_comentarios")
            .update({ direto_enviado_em: null })
            .eq("organization_id", a.organizationId)
            .eq("id", pendente.id);
        },
      };
  }
  throw new Error(
    `O ${DADOS_DA_REDE[a.rede].nome} não deixa mandar agora: quem comentou recebe uma mensagem só, até responder, e a conversa fecha 24 horas depois da última mensagem da pessoa.`,
  );
}
