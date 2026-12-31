/**
 * O que cada rede manda no webhook, traduzido para o vocabulário da caixa de entrada.
 * PURO: nada aqui consulta banco nem rede.
 */
import type { SocialMessage } from "../social/parser";
import { idDaMensagem, PREFIXO_DO_COMENTARIO, type RedeDireta } from "./catalogo";
import { lista, objeto, texto } from "./http";

/** O que pode começar um fluxo além da mensagem comum (passo "Iniciar pelas redes sociais"). */
export type GatilhoDaRede = "comentario" | "ao_vivo" | "resposta_story" | "mencao_story" | "link";

export interface Comentario {
  id: string;
  publicacaoId: string | null;
  autorId: string;
  autorUsuario: string | null;
  /** No Facebook não há @: vem o nome. */
  autorNome?: string | null;
  texto: string;
  aoVivo: boolean;
  em: string;
}

export type EventoDaRede =
  | {
      tipo: "mensagem";
      contaId: string;
      msg: SocialMessage;
      gatilho?: { tipo: Exclude<GatilhoDaRede, "comentario" | "ao_vivo">; codigo?: string };
    }
  | { tipo: "comentario"; contaId: string; comentario: Comentario }
  | { tipo: "edicao"; contaId: string; externalId: string; apagada: boolean; body: string | null };

function mensagem(
  rede: RedeDireta,
  contaId: string,
  m: {
    id: string;
    pessoaId: string;
    conversaId: string;
    saida?: boolean;
    texto: string | null;
    anexos?: { type: string; url: string }[];
    em: string | null;
    nome?: string | null;
    usuario?: string | null;
    extras?: Record<string, unknown>;
  },
): SocialMessage {
  return {
    platform: rede,
    participantId: m.pessoaId,
    accountId: contaId,
    conversationId: m.conversaId,
    externalId: idDaMensagem(rede, contaId, m.id),
    direction: m.saida ? "outbound" : "inbound",
    kind: "message",
    text: m.texto,
    sentAt: m.em,
    attachments: m.anexos ?? [],
    referral: null,
    identity: {
      phone: null,
      bsuid: null,
      anchor: null,
      username: m.usuario ?? null,
      displayName: m.nome ?? null,
    },
    ...(m.extras ? { extras: m.extras } : {}),
  };
}

/** Segundos ou milissegundos desde 1970 → ISO. */
function instante(v: unknown): string | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const d = new Date(n < 1e11 ? n * 1000 : n);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ─── Instagram ──────────────────────────────────────────────────────────────

const MIDIA_DO_INSTAGRAM: Record<string, string> = {
  image: "image",
  video: "video",
  audio: "audio",
  file: "document",
};

export function lerInstagram(payload: unknown): EventoDaRede[] {
  const raiz = objeto(payload);
  if (raiz.object !== "instagram") return [];
  const saida: EventoDaRede[] = [];
  for (const bruto of lista(raiz.entry)) {
    const entrada = objeto(bruto);
    const contaId = texto(entrada.id);
    if (!contaId) continue;
    // `standby` = conversa que outra ferramenta ligada à mesma conta pegou primeiro.
    for (const m of [...lista(entrada.messaging), ...lista(entrada.standby)])
      saida.push(...lerDireto("instagram", contaId, objeto(m)));
    for (const c of lista(entrada.changes)) {
      const mudanca = objeto(c);
      const aoVivo = mudanca.field === "live_comments";
      if (mudanca.field !== "comments" && !aoVivo) continue;
      const v = objeto(mudanca.value);
      const autor = objeto(v.from);
      // O login unificado chama de `comment_id`; o do Instagram, de `id`.
      const id = texto(v.id) ?? texto(v.comment_id);
      const autorId = texto(autor.id);
      // Comentário nosso (a própria resposta pública volta pelo webhook): responder a
      // ele seria um laço sem fim, em público.
      if (!id || !autorId || autorId === contaId || texto(autor.self_ig_scoped_id) === contaId) continue;
      saida.push({
        tipo: "comentario",
        contaId,
        comentario: {
          id,
          publicacaoId: texto(objeto(v.media).id),
          autorId,
          autorUsuario: texto(autor.username),
          texto: texto(v.text) ?? "",
          aoVivo,
          em: instante(entrada.time) ?? new Date().toISOString(),
        },
      });
    }
  }
  return saida;
}

/** A conversa: o Instagram e o Messenger mandam o mesmo formato. */
function lerDireto(rede: "instagram" | "facebook", contaId: string, m: Record<string, unknown>): EventoDaRede[] {
  const remetente = texto(objeto(m.sender).id);
  const destinatario = texto(objeto(m.recipient).id);
  if (!remetente || !destinatario) return [];
  const saida = remetente === contaId;
  const pessoaId = saida ? destinatario : remetente;
  // Conta falando com ela mesma (teste da Meta): não é cliente.
  if (pessoaId === contaId) return [];
  const em = instante(m.timestamp);
  const comum = { pessoaId, conversaId: pessoaId, saida, em };

  const lida = texto(objeto(m.read).mid);
  if (lida) {
    const msg = mensagem(rede, contaId, { ...comum, saida: true, id: lida, texto: null });
    return [{ tipo: "mensagem", contaId, msg: { ...msg, kind: "status", status: "read", statusAt: em } }];
  }
  const editada = objeto(m.message_edit);
  const idEditada = texto(editada.mid);
  if (idEditada)
    return [{
      tipo: "edicao",
      contaId,
      externalId: idDaMensagem(rede, contaId, idEditada),
      apagada: false,
      body: texto(editada.text),
    }];

  // Clique num botão/pergunta inicial e link ig.me com código.
  const postback = objeto(m.postback);
  const referencia = objeto(m.referral ?? postback.referral ?? objeto(m.message).referral);
  const codigo = texto(referencia.ref);
  const mid =
    texto(objeto(m.message).mid) ??
    texto(postback.mid) ??
    (texto(postback.title) ? `toque:${pessoaId}:${String(m.timestamp ?? "0")}` : null);
  if (!mid) {
    if (!codigo || saida) return [];
    // Abriu a conversa pelo link e ainda não escreveu nada.
    const id = `link:${pessoaId}:${String(m.timestamp ?? "0")}`;
    return [{
      tipo: "mensagem",
      contaId,
      msg: mensagem(rede, contaId, { ...comum, id, texto: `Abriu a conversa pelo link "${codigo}"` }),
      gatilho: { tipo: "link", codigo },
    }];
  }

  const msg = objeto(m.message);
  if (msg.is_deleted === true)
    return [{
      tipo: "edicao",
      contaId,
      externalId: idDaMensagem(rede, contaId, mid),
      apagada: true,
      body: null,
    }];
  if (msg.is_unsupported === true && !texto(msg.text))
    return [{
      tipo: "mensagem",
      contaId,
      msg: mensagem(rede, contaId, {
        ...comum,
        id: mid,
        texto: "[Mensagem que o Instagram não entrega por aqui. Abra o aplicativo para ver.]",
      }),
    }];

  const anexos: { type: string; url: string }[] = [];
  const avisos: string[] = [];
  let mencao = false;
  const extras: Record<string, unknown> = {};
  for (const bruto of lista(msg.attachments)) {
    const a = objeto(bruto);
    const tipo = texto(a.type) ?? "";
    const url = texto(objeto(a.payload).url);
    if (tipo === "story_mention") {
      mencao = true;
      avisos.push("Mencionou você em um story");
      if (url) extras.story_url = url;
    } else if (MIDIA_DO_INSTAGRAM[tipo] && url) anexos.push({ type: MIDIA_DO_INSTAGRAM[tipo]!, url });
    else if (url) avisos.push(`Compartilhou uma publicação: ${url}`);
  }
  const story = objeto(objeto(msg.reply_to).story);
  const respondeuStory = Boolean(texto(story.id) ?? texto(story.url));
  if (respondeuStory) {
    extras.story_id = texto(story.id);
    extras.story_url = texto(story.url);
  }
  const escrito = texto(msg.text) ?? texto(postback.title);
  const corpo = [respondeuStory && !saida ? "Respondeu ao seu story:" : null, ...avisos, escrito]
    .filter(Boolean)
    .join(respondeuStory ? " " : "\n");
  if (!corpo && anexos.length === 0) return [];

  const evento: EventoDaRede = {
    tipo: "mensagem",
    contaId,
    msg: mensagem(rede, contaId, {
      ...comum,
      id: mid,
      texto: corpo || null,
      anexos,
      ...(Object.keys(extras).length > 0 ? { extras } : {}),
    }),
  };
  if (saida) return [evento];
  if (codigo) evento.gatilho = { tipo: "link", codigo };
  else if (mencao) evento.gatilho = { tipo: "mencao_story" };
  else if (respondeuStory) evento.gatilho = { tipo: "resposta_story" };
  return [evento];
}

// ─── Messenger ──────────────────────────────────────────────────────────────

export function lerFacebook(payload: unknown): EventoDaRede[] {
  const raiz = objeto(payload);
  if (raiz.object !== "page") return [];
  const saida: EventoDaRede[] = [];
  for (const bruto of lista(raiz.entry)) {
    const entrada = objeto(bruto);
    const contaId = texto(entrada.id);
    if (!contaId) continue;
    for (const m of [...lista(entrada.messaging), ...lista(entrada.standby)])
      saida.push(...lerDireto("facebook", contaId, objeto(m)));
    for (const c of lista(entrada.changes)) {
      const v = objeto(objeto(c).value);
      // `feed` traz tudo o que muda na Página: só interessa comentário NOVO.
      if (objeto(c).field !== "feed" || v.item !== "comment" || v.verb !== "add") continue;
      const autor = objeto(v.from);
      const id = texto(v.comment_id);
      const autorId = texto(autor.id);
      // A resposta pública da própria Página volta por aqui: responder a ela seria um laço.
      if (!id || !autorId || autorId === contaId) continue;
      saida.push({
        tipo: "comentario",
        contaId,
        comentario: {
          id,
          publicacaoId: texto(v.post_id),
          autorId,
          autorUsuario: null,
          autorNome: texto(autor.name),
          texto: texto(v.message) ?? "",
          aoVivo: false,
          em: instante(v.created_time) ?? instante(entrada.time) ?? new Date().toISOString(),
        },
      });
    }
  }
  return saida;
}

// ─── Telegram ───────────────────────────────────────────────────────────────

/** Endereço INTERNO de um arquivo: o de verdade contém o token e só existe na hora de baixar. */
export const MIDIA_DO_TELEGRAM = "https://api.telegram.org/arquivo/";
export const MIDIA_DO_TIKTOK = "https://business-api.tiktok.com/midia/";

export function lerTelegram(payload: unknown, roboId: string): EventoDaRede[] {
  const raiz = objeto(payload);
  const editada = raiz.edited_message !== undefined;
  const m = objeto(raiz.message ?? raiz.edited_message);
  const chat = objeto(m.chat);
  const de = objeto(m.from);
  const chatId = texto(chat.id);
  const pessoaId = texto(de.id);
  const id = texto(m.message_id);
  // Só conversa privada: grupo, canal e outro robô não são atendimento.
  if (chat.type !== "private" || !chatId || !pessoaId || !id || de.is_bot === true) return [];
  const chave = `${chatId}:${id}`;
  const escrito = texto(m.text) ?? texto(m.caption);
  if (editada)
    return [{
      tipo: "edicao",
      contaId: roboId,
      externalId: idDaMensagem("telegram", roboId, chave),
      apagada: false,
      body: escrito,
    }];

  const arquivo = (tipo: string, v: unknown) => {
    const f = texto(objeto(v).file_id);
    return f ? [{ type: tipo, url: `${MIDIA_DO_TELEGRAM}${encodeURIComponent(f)}` }] : [];
  };
  const fotos = lista(m.photo);
  const anexos = [
    ...arquivo("image", fotos[fotos.length - 1]),
    ...arquivo("audio", m.voice ?? m.audio),
    ...arquivo("video", m.video ?? m.video_note),
    // GIF chega nos dois campos (`animation` e `document`): conta uma vez.
    ...arquivo("document", m.document),
    ...arquivo("sticker", objeto(m.sticker).is_animated || objeto(m.sticker).is_video ? null : m.sticker),
  ].slice(0, 1);
  const local = objeto(m.location);
  const telefone = objeto(m.contact);
  const avisos = [
    typeof local.latitude === "number" && typeof local.longitude === "number"
      ? `Localização: https://maps.google.com/?q=${local.latitude},${local.longitude}`
      : null,
    texto(telefone.phone_number)
      ? `Contato: ${[texto(telefone.first_name), texto(telefone.phone_number)].filter(Boolean).join(" ")}`
      : null,
    objeto(m.sticker).emoji && anexos.length === 0 ? String(objeto(m.sticker).emoji) : null,
  ].filter((a): a is string => Boolean(a));
  const comando = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?$/.exec(escrito ?? "");
  const codigo = comando?.[1];
  const corpo = codigo ? `Abriu a conversa pelo link "${codigo}"` : [escrito, ...avisos].filter(Boolean).join("\n");
  if (!corpo && anexos.length === 0) return [];
  return [{
    tipo: "mensagem",
    contaId: roboId,
    msg: mensagem("telegram", roboId, {
      id: chave,
      pessoaId,
      conversaId: chatId,
      texto: corpo || null,
      anexos,
      em: instante(m.date),
      nome: [texto(de.first_name), texto(de.last_name)].filter(Boolean).join(" ") || null,
      usuario: texto(de.username),
    }),
    ...(codigo ? { gatilho: { tipo: "link" as const, codigo } } : {}),
  }];
}

// ─── TikTok ─────────────────────────────────────────────────────────────────

export function lerTikTok(payload: unknown): EventoDaRede[] {
  const raiz = objeto(payload);
  const contaId = texto(raiz.user_openid);
  const evento = texto(raiz.event);
  // `im_receive_msg_eu` vem sem o conteúdo (regra da Europa): não há o que mostrar.
  const entrou = evento === "im_referral_msg";
  if (!contaId || (evento !== "im_receive_msg" && evento !== "im_send_msg" && !entrou)) return [];
  // O conteúdo é um JSON dentro de um texto.
  let c: Record<string, unknown>;
  try {
    c = objeto(typeof raiz.content === "string" ? JSON.parse(raiz.content) : raiz.content);
  } catch {
    return [];
  }
  const saida = evento === "im_send_msg";
  const pessoa = objeto(saida ? c.to_user : c.from_user);
  const conversaId = texto(c.conversation_id);
  if (entrou) {
    // Abriu a conversa pelo link tiktok.me com código, e talvez ainda não escreveu nada.
    const codigo = texto(objeto(objeto(c.referral).short_link).ref);
    if (!codigo || !conversaId) return [];
    return [{
      tipo: "mensagem",
      contaId,
      msg: mensagem("tiktok", contaId, {
        id: `link:${conversaId}:${String(c.timestamp ?? raiz.create_time ?? "0")}`,
        pessoaId: texto(pessoa.id) ?? conversaId,
        conversaId,
        texto: `Abriu a conversa pelo link "${codigo}"`,
        em: instante(c.timestamp ?? raiz.create_time),
        nome: texto(c.from),
        usuario: texto(c.from),
      }),
      gatilho: { tipo: "link", codigo },
    }];
  }
  const id = texto(c.message_id);
  if (!conversaId || !id) return [];
  const midiaId = texto(objeto(c.image).media_id);
  const compartilhado = objeto(c.share_post);
  const post = texto(compartilhado.embed_url) ?? texto(compartilhado.video_id) ?? texto(compartilhado.item_id);
  const corpo = texto(objeto(c.text).body) ?? (post ? `Compartilhou um vídeo: ${post}` : null);
  const tipo = (texto(c.type) ?? texto(c.message_type) ?? "").toLowerCase();
  return [{
    tipo: "mensagem",
    contaId,
    msg: mensagem("tiktok", contaId, {
      id,
      // Sem o id da pessoa, a própria conversa identifica: no TikTok é uma por pessoa.
      pessoaId: texto(pessoa.id) ?? conversaId,
      conversaId,
      saida,
      texto: corpo ?? (midiaId ? null : `[Mensagem do tipo ${tipo || "desconhecido"}. Abra o TikTok para ver.]`),
      anexos: midiaId
        ? [{ type: "image", url: `${MIDIA_DO_TIKTOK}${[conversaId, id, midiaId].map(encodeURIComponent).join("/")}` }]
        : [],
      em: instante(c.timestamp ?? raiz.create_time),
      nome: texto(pessoa.display_name) ?? texto(saida ? c.to : c.from),
      usuario: texto(pessoa.username) ?? texto(saida ? c.to : c.from),
      // No TikTok quem diz se a pessoa segue a conta é a própria mensagem.
      ...(!saida && typeof c.is_follower === "boolean" ? { extras: { segue: c.is_follower } } : {}),
    }),
  }];
}

export const idDoComentario = (id: string) => `${PREFIXO_DO_COMENTARIO}${id}`;
