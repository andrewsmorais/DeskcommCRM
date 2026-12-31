/**
 * O evento de uma rede vira conversa, card e fluxo.
 *
 * A gravação (contato, conversa, mensagem, foto, "lida", resposta pelo celular) é a
 * MESMA das redes do conector (`ingestZernioInbound`). Aqui mora só o que é destas
 * redes: o perfil de quem escreveu, o eco do nosso próprio envio e o gatilho.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { beginServiceAtOrigin } from "@/lib/atendimento/origem";

import { aplicarEdicaoZernio, ingestZernioInbound } from "../zernio/ingest";
import type { SocialMessage } from "../social/parser";
import { DADOS_DA_REDE, linkDoPerfil, type RedeDireta } from "./catalogo";
import { acessoDaConta, type ContaLigada } from "./conta";
import { fluxoDaRede, respostaPublica, type FluxoEscolhido } from "./gatilhos";
import { nomeNoFacebook, publicacoesDaPagina, responderComentarioDaPagina } from "./facebook-api";
import { perfilDoInstagram, publicacoesDoInstagram, responderComentario } from "./instagram-api";
import { idDoComentario, type Comentario, type EventoDaRede } from "./leitura";

export async function receberEvento(
  admin: SupabaseClient,
  rede: RedeDireta,
  conta: ContaLigada,
  evento: EventoDaRede,
): Promise<string> {
  if (evento.tipo === "edicao")
    return aplicarEdicaoZernio(admin, conta.organizationId, {
      externalId: evento.externalId,
      tipo: evento.apagada ? "deleted" : "edited",
      body: evento.body,
    });
  if (evento.tipo === "comentario") return receberComentario(admin, rede, conta, evento.comentario);

  const { msg } = evento;
  if (msg.kind === "message" && msg.direction === "outbound" && (await ehNossoEnvio(admin, conta, msg)))
    return "eco";

  const fluxo =
    evento.gatilho && msg.direction === "inbound"
      ? await fluxoDaRede(admin, conta, {
          tipo: evento.gatilho.tipo,
          texto: msg.text ?? "",
          codigo: evento.gatilho.codigo,
        })
      : null;
  const r = await ingestZernioInbound(admin, {
    organizationId: conta.organizationId,
    channelSessionId: conta.sessionId,
    payload: null,
    socialMessage: await comFicha(admin, rede, conta, { ...msg, semDespacho: fluxo !== null }),
  });
  if (fluxo && r.status === "ingested" && r.conversationId)
    await comecarFluxo(admin, conta, r.conversationId, fluxo, msg.text ?? "", r.messageId ?? null);
  return r.reason ? `${r.status}:${r.reason}` : r.status;
}

/**
 * O eco do que NÓS mandamos. A rede devolve pelo webhook tudo o que a conta enviou, e
 * às vezes antes de o envio terminar de gravar o id: sem isto a mensagem aparecia em
 * dobro e a IA parava, como se alguém tivesse respondido pelo celular.
 */
async function ehNossoEnvio(admin: SupabaseClient, conta: ContaLigada, msg: SocialMessage): Promise<boolean> {
  const { data: conversa } = await admin
    .from("conversations")
    .select("id")
    .eq("organization_id", conta.organizationId)
    .eq("channel_session_id", conta.sessionId)
    .eq("provider_conversation_id", msg.conversationId)
    .maybeSingle();
  if (!conversa) return false;
  const { data, error } = await admin
    .from("messages")
    .select("body, type, external_id, metadata")
    .eq("organization_id", conta.organizationId)
    .eq("conversation_id", (conversa as { id: string }).id)
    .eq("direction", "outbound")
    .neq("sent_via", "external_device")
    .gte("created_at", new Date(Date.now() - 3 * 60_000).toISOString())
    .limit(30);
  if (error) throw new Error("rede_eco_lookup_failed");
  const limpo = (t: string | null) => (t ?? "").replace(/\s+/g, " ").trim();
  const eco = limpo(msg.text);
  return ((data ?? []) as { body: string | null; type: string; external_id: string | null; metadata: unknown }[]).some(
    (m) => {
      if (m.external_id === msg.externalId) return true;
      // Texto comprido sai em partes, e a pergunta com botões sai sem a lista numerada.
      const escolhas = (m.metadata as { escolhas?: { pergunta?: string } } | null)?.escolhas?.pergunta;
      if (eco) return mesmoEnvio(limpo(m.body), eco) || (escolhas ? limpo(escolhas) === eco : false);
      return msg.attachments.length > 0 && m.type !== "text";
    },
  );
}

/**
 * O que a rede devolveu é (parte do) que mandamos? Pedaço curto no meio não vale: o "ok"
 * que a pessoa digitou no celular está dentro de quase toda mensagem nossa.
 */
function mesmoEnvio(enviado: string, eco: string): boolean {
  if (enviado === eco) return true;
  if (eco.length >= 12 && (enviado.startsWith(eco) || enviado.endsWith(eco))) return true;
  return eco.length >= 40 && enviado.includes(eco);
}

/** Nome, @ e link do perfil de quem escreve pela primeira vez. Best-effort. */
async function comFicha(
  admin: SupabaseClient,
  rede: RedeDireta,
  conta: ContaLigada,
  msg: SocialMessage,
): Promise<SocialMessage> {
  if (msg.kind === "status") return msg;
  const { data: existente } = await admin
    .from("contacts")
    .select("id")
    .eq("organization_id", conta.organizationId)
    .eq("social_identity", `${rede}:${conta.contaId}:${msg.participantId}`)
    .is("is_merged_into", null)
    .maybeSingle();
  if (existente) return msg;
  let { username, displayName } = msg.identity;
  if (rede === "instagram" || rede === "facebook") {
    try {
      const acesso = await acessoDaConta(admin, {
        organizationId: conta.organizationId,
        rede,
        contaId: conta.contaId,
      });
      if (acesso && rede === "facebook") {
        displayName = (await nomeNoFacebook(acesso.token, msg.participantId)) ?? displayName;
      } else if (acesso) {
        const p = await perfilDoInstagram(acesso.token, msg.participantId);
        username = p.usuario ?? username;
        displayName = p.nome ?? displayName;
      }
    } catch (err) {
      // Quem só comentou ainda não liberou o perfil: fica o @ que veio no comentário.
      logger.info("[redes] perfil não lido", {
        rede,
        motivo: err instanceof Error ? err.message.slice(0, 120) : "desconhecido",
      });
    }
  }
  const link = linkDoPerfil(rede, username);
  return {
    ...msg,
    identity: {
      ...msg.identity,
      username,
      displayName: displayName ?? (username ? `@${username}` : `Contato do ${DADOS_DA_REDE[rede].nome}`),
    },
    ficha: {
      source: rede,
      // Os links do card do funil moram em `custom_fields.link_<tipo>`.
      custom_fields: link && rede !== "telegram" ? { [`link_${rede}`]: link } : {},
      source_metadata: { [rede]: { usuario: username ?? null } },
    },
  };
}

/**
 * Comentário numa publicação. Só entra na caixa de entrada o que ACIONA um fluxo: uma
 * publicação que viraliza encheria o atendimento de comentário solto.
 */
async function receberComentario(
  admin: SupabaseClient,
  rede: RedeDireta,
  conta: ContaLigada,
  c: Comentario,
): Promise<string> {
  const fluxo = await fluxoDaRede(
    admin,
    conta,
    { tipo: c.aoVivo ? "ao_vivo" : "comentario", texto: c.texto, publicacaoId: c.publicacaoId ?? undefined },
    (desde) => publicacoesDesde(admin, rede, conta, c.publicacaoId ?? "", desde),
  );
  if (!fluxo) return "comentario_sem_fluxo";

  // A reserva vem ANTES de qualquer efeito: a Meta reentrega o que demora, e a mesma
  // pessoa comentando de novo na mesma publicação não recebe tudo outra vez.
  const { data: reserva, error } = await admin
    .from("rede_comentarios")
    .insert({
      organization_id: conta.organizationId,
      channel_session_id: conta.sessionId,
      comentario_id: c.id,
      publicacao_id: c.publicacaoId ?? "sem_publicacao",
      autor_id: c.autorId,
      flow_id: fluxo.flowId,
    })
    .select("id")
    .maybeSingle();
  if (error?.code === "23505") return "comentario_repetido";
  if (error || !reserva) throw new Error(`rede_comentario_insert_failed: ${error?.code ?? ""}`);
  const reservaId = (reserva as { id: string }).id;

  try {
    const r = await ingestZernioInbound(admin, {
      organizationId: conta.organizationId,
      channelSessionId: conta.sessionId,
      payload: null,
      socialMessage: await comFicha(admin, rede, conta, {
        platform: rede,
        participantId: c.autorId,
        accountId: conta.contaId,
        conversationId: c.autorId,
        externalId: idDoComentario(c.id),
        direction: "inbound",
        kind: "message",
        text: `${c.aoVivo ? "Comentou na sua live" : "Comentou na sua publicação"}: ${c.texto || "(sem texto)"}`,
        sentAt: c.em,
        attachments: [],
        referral: null,
        identity: { phone: null, bsuid: null, anchor: null, username: c.autorUsuario, displayName: c.autorNome ?? null },
        extras: { comentario_id: c.id, publicacao_id: c.publicacaoId },
        semDespacho: true,
      }),
    });
    if (!r.conversationId) return `comentario:${r.reason ?? r.status}`;
    const { data: conversa } = await admin
      .from("conversations")
      .select("contact_id")
      .eq("organization_id", conta.organizationId)
      .eq("id", r.conversationId)
      .maybeSingle();
    // O vínculo é o que dá ao envio o direito à mensagem direta deste comentário.
    const { error: erroDoVinculo } = await admin
      .from("rede_comentarios")
      .update({
        conversation_id: r.conversationId,
        contact_id: (conversa as { contact_id: string | null } | null)?.contact_id ?? null,
      })
      .eq("organization_id", conta.organizationId)
      .eq("id", reservaId);
    if (erroDoVinculo) throw new Error("rede_comentario_vinculo_failed");
    await comecarFluxo(admin, conta, r.conversationId, fluxo, c.texto, r.messageId ?? null);
  } catch (err) {
    // Sem isto a reentrega acharia a reserva e desistiria: o comentário sumiria.
    await admin
      .from("rede_comentarios")
      .delete()
      .eq("organization_id", conta.organizationId)
      .eq("id", reservaId);
    throw err;
  }

  await responderEmPublico(admin, rede, conta, fluxo, c, reservaId);
  return "comentario_iniciou_fluxo";
}

/**
 * O que a conta publicou depois de uma data, com memória curta: um post que viraliza
 * traria centenas de comentários perguntando a mesma coisa à Meta. Publicação que ainda não
 * está na memória faz perguntar de novo.
 */
const vistas = new Map<string, { ate: number; posts: { id: string; em: string | null }[] }>();
async function publicacoesDesde(
  admin: SupabaseClient,
  rede: RedeDireta,
  conta: ContaLigada,
  publicacaoId: string,
  desde: string,
): Promise<{ id: string; em: string | null }[]> {
  if (rede !== "instagram" && rede !== "facebook") return [];
  const chave = `${conta.sessionId}:${desde}`;
  const guardada = vistas.get(chave);
  if (guardada && guardada.ate > Date.now() && guardada.posts.some((p) => p.id === publicacaoId))
    return guardada.posts;
  const acesso = await acessoDaConta(admin, { organizationId: conta.organizationId, rede, contaId: conta.contaId });
  if (!acesso) return [];
  const posts = await (rede === "facebook" ? publicacoesDaPagina : publicacoesDoInstagram)(acesso.token, conta.contaId, desde);
  if (vistas.size > 500) vistas.clear();
  vistas.set(chave, { ate: Date.now() + 10 * 60_000, posts });
  return posts;
}

/** A resposta embaixo do comentário. Falhar aqui não desfaz a mensagem no direto. */
async function responderEmPublico(
  admin: SupabaseClient,
  rede: RedeDireta,
  conta: ContaLigada,
  fluxo: FluxoEscolhido,
  c: Comentario,
  reservaId: string,
): Promise<void> {
  // Na live não existe responder embaixo.
  const quem = c.autorUsuario ? `@${c.autorUsuario}` : (c.autorNome ?? null);
  const frase = c.aoVivo ? null : respostaPublica(fluxo, quem);
  if (!frase || (rede !== "instagram" && rede !== "facebook")) return;
  try {
    const acesso = await acessoDaConta(admin, { organizationId: conta.organizationId, rede, contaId: conta.contaId });
    if (!acesso) return;
    await (rede === "facebook" ? responderComentarioDaPagina : responderComentario)(acesso.token, c.id, frase);
    await admin
      .from("rede_comentarios")
      .update({ respondido_em: new Date().toISOString() })
      .eq("organization_id", conta.organizationId)
      .eq("id", reservaId);
  } catch (err) {
    logger.warn("[redes] resposta pública não saiu", {
      organization_id: conta.organizationId,
      motivo: err instanceof Error ? err.message.slice(0, 160) : "desconhecido",
    });
  }
}

async function comecarFluxo(
  admin: SupabaseClient,
  conta: ContaLigada,
  conversationId: string,
  fluxo: FluxoEscolhido,
  textoDaPessoa: string,
  messageId: string | null,
): Promise<void> {
  const { data, error } = await admin
    .from("conversations")
    .select("contact_id")
    .eq("organization_id", conta.organizationId)
    .eq("id", conversationId)
    .maybeSingle();
  const contactId = (data as { contact_id: string | null } | null)?.contact_id;
  if (error || !contactId) throw new Error("rede_fluxo_sem_contato");
  const boundary = await beginServiceAtOrigin(admin, conta.organizationId, contactId, conta.sessionId);
  const { error: erroDoEvento } = await admin.rpc("emit_event" as never, {
    p_event_type: "chatbot.inicio_requested",
    p_entity_kind: "contact",
    p_entity_id: contactId,
    p_payload: {
      flow_id: fluxo.flowId,
      contact_id: contactId,
      conversation_id: boundary.conversation_id,
      channel_session_id: conta.sessionId,
      boundary,
      variaveis: { comentario: textoDaPessoa.slice(0, 500) },
      regra_id: null,
      pela_rede: fluxo.noId,
    },
    p_metadata: { source: "rede_social", message_id: messageId },
    p_organization_id: conta.organizationId,
  } as never);
  if (erroDoEvento) throw new Error("rede_fluxo_nao_iniciado");
}
