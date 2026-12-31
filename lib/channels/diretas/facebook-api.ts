/**
 * Messenger: as conversas e os comentários da PÁGINA do Facebook, pelo mesmo app da Meta do
 * Instagram e com uma configuração de login própria.
 *
 * Fontes, lidas em 31/12/2026: developers.facebook.com ("Messenger Platform": Webhooks,
 * Private Replies, Send API) e, para os campos, `ChatbotXIO/ChatbotX` (MIT).
 */
import type { AppDaRede } from "./apps";
import type { DestinoNaMeta } from "./direto";
import { FalhaDaRede, json, lista, objeto, pedir, texto } from "./http";
import { acessoPeloCodigo, apiDaMeta, comToken } from "./login-da-meta";
import { recorte, type Publicacao } from "./instagram-api";

/** `feed` são os comentários; `message_echoes`, o que a empresa responde fora daqui. */
export const EVENTOS_DO_FACEBOOK = [
  "messages",
  "message_echoes",
  "messaging_postbacks",
  "messaging_referrals",
  "feed",
] as const;

export const urlDaPagina = (paginaId: string) => `${apiDaMeta()}/${encodeURIComponent(paginaId)}`;

export interface PaginaDoFacebook {
  contaId: string;
  nome: string | null;
  /** O endereço curto da Página; sem ele, o id também abre m.me. */
  usuario: string;
  token: string;
}

/** As Páginas que a pessoa marcou na tela da Meta, cada uma com o acesso DELA. */
export async function paginasAutorizadas(
  app: AppDaRede,
  codigo: string,
  volta: string,
): Promise<PaginaDoFacebook[]> {
  const token = await acessoPeloCodigo("facebook", app, codigo, volta);
  const ler = async (lado: string) => {
    const r = await pedir(
      "facebook",
      `${apiDaMeta()}/me/${lado}?fields=id,name,username,access_token&limit=100`,
      comToken(token),
    );
    return lista(r.data).flatMap((bruto) => {
      const p = objeto(bruto);
      const contaId = texto(p.id);
      const doPagina = texto(p.access_token);
      return contaId && doPagina
        ? [{ contaId, nome: texto(p.name), usuario: texto(p.username) ?? contaId, token: doPagina }]
        : [];
    });
  };
  // `assigned_pages` é do acesso de sistema; `accounts` responde quando a configuração foi
  // criada com acesso de pessoa.
  const atribuidas = await ler("assigned_pages").catch(() => []);
  return atribuidas.length > 0 ? atribuidas : ler("accounts");
}

export async function minhaPagina(token: string, paginaId: string): Promise<void> {
  await pedir("facebook", `${urlDaPagina(paginaId)}?fields=id,name`, comToken(token));
}

export async function assinarEventosDaPagina(token: string, paginaId: string): Promise<void> {
  await pedir(
    "facebook",
    `${urlDaPagina(paginaId)}/subscribed_apps`,
    json(token, { subscribed_fields: EVENTOS_DO_FACEBOOK.join(",") }),
  );
}
export async function desligarEventosDaPagina(token: string, paginaId: string): Promise<void> {
  await pedir("facebook", `${urlDaPagina(paginaId)}/subscribed_apps`, { ...comToken(token), method: "DELETE" });
}

/** O botão "Começar": sem ele, o link m.me com código não avisa quem abre pela primeira vez. */
export async function ligarBotaoComecar(token: string, paginaId: string): Promise<void> {
  await pedir(
    "facebook",
    `${urlDaPagina(paginaId)}/messenger_profile`,
    json(token, { get_started: { payload: "comecar" } }),
  );
}

export async function nomeNoFacebook(token: string, pessoaId: string): Promise<string | null> {
  const r = await pedir(
    "facebook",
    `${apiDaMeta()}/${encodeURIComponent(pessoaId)}?fields=first_name,last_name`,
    comToken(token),
  );
  return [texto(r.first_name), texto(r.last_name)].filter(Boolean).join(" ") || null;
}

export async function enviarNoMessenger(
  token: string,
  paginaId: string,
  destino: DestinoNaMeta,
  message: Record<string, unknown>,
): Promise<string> {
  const r = await pedir(
    "facebook",
    `${urlDaPagina(paginaId)}/messages`,
    json(token, { recipient: destino, messaging_type: "RESPONSE", message }),
  );
  const id = texto(r.message_id);
  if (!id) throw new FalhaDaRede("facebook", "sem_id", "envio sem confirmação", 200);
  return id;
}

/** A resposta PÚBLICA, embaixo do comentário. */
export async function responderComentarioDaPagina(token: string, comentarioId: string, message: string): Promise<void> {
  await pedir("facebook", `${apiDaMeta()}/${encodeURIComponent(comentarioId)}/comments`, json(token, { message }));
}

export async function publicacoesDaPagina(token: string, paginaId: string, desde?: string): Promise<Publicacao[]> {
  const r = await pedir(
    "facebook",
    `${urlDaPagina(paginaId)}/published_posts?fields=id,message,full_picture,permalink_url,created_time&${recorte(desde)}`,
    comToken(token),
  );
  return lista(r.data).flatMap((bruto) => {
    const p = objeto(bruto);
    const id = texto(p.id);
    if (!id) return [];
    return [{
      id,
      legenda: (texto(p.message) ?? "").slice(0, 120),
      imagem: texto(p.full_picture),
      link: texto(p.permalink_url),
      em: texto(p.created_time),
    }];
  });
}
