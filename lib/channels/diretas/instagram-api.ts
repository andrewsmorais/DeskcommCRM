/**
 * API do Instagram com login do próprio Instagram (graph.instagram.com): não exige
 * Página do Facebook, só conta profissional (comercial ou de criador).
 *
 * Fontes: developers.facebook.com, "Business Login for Instagram", "Messaging API" e
 * "Private Replies", lidas em 31/12/2026.
 */
import { graphVersion } from "@/lib/graph-version";

import type { AppDaRede } from "./apps";
import type { Acesso } from "./conta";
import { FalhaDaRede, json, lista, objeto, pedir, texto } from "./http";

const API = "https://graph.instagram.com";
const base = () => `${API}/${graphVersion()}`;
const comToken = (token: string): RequestInit => ({ headers: { Authorization: `Bearer ${token}` } });

export const PERMISSOES_DO_INSTAGRAM = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
] as const;

/** O que a conta entrega ao webhook. `live_comments` são os comentários durante a live. */
const EVENTOS = [
  "messages",
  "message_edit",
  "messaging_postbacks",
  "messaging_referral",
  "messaging_seen",
  "comments",
  "live_comments",
];

export function linkDeAutorizacaoDoInstagram(app: AppDaRede, volta: string, estado: string): string {
  const q = new URLSearchParams({
    client_id: app.id,
    redirect_uri: volta,
    response_type: "code",
    scope: PERMISSOES_DO_INSTAGRAM.join(","),
    state: estado,
  });
  return `https://www.instagram.com/oauth/authorize?${q}`;
}

function acesso(r: Record<string, unknown>): Acesso {
  const token = texto(r.access_token);
  const segundos = Number(r.expires_in);
  if (!token) throw new FalhaDaRede("instagram", "sem_token", "resposta sem acesso", 200);
  return {
    token,
    expiraEm: Number.isFinite(segundos) && segundos > 0 ? new Date(Date.now() + segundos * 1000) : null,
  };
}

export async function trocarCodigoDoInstagram(
  app: AppDaRede,
  codigo: string,
  volta: string,
): Promise<{ acesso: Acesso; permissoes: string[] }> {
  const curto = await pedir("instagram", "https://api.instagram.com/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: app.id,
      client_secret: app.segredo,
      grant_type: "authorization_code",
      redirect_uri: volta,
      code: codigo.replace(/#_$/, ""),
    }).toString(),
  });
  // A Meta documenta `{data:[{...}]}`, e já devolveu o objeto solto: aceita os dois.
  const primeiro = objeto(lista(curto.data)[0] ?? curto);
  const token = texto(primeiro.access_token);
  if (!token) throw new FalhaDaRede("instagram", "sem_token", "resposta sem acesso", 200);
  const permissoes = Array.isArray(primeiro.permissions)
    ? primeiro.permissions.map(String)
    : (texto(primeiro.permissions) ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const q = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: app.segredo,
    access_token: token,
  });
  return { acesso: acesso(await pedir("instagram", `${API}/access_token?${q}`)), permissoes };
}

export async function renovarInstagram(token: string): Promise<Acesso> {
  const q = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token });
  return acesso(await pedir("instagram", `${API}/refresh_access_token?${q}`));
}

export async function minhaContaDoInstagram(
  token: string,
): Promise<{ contaId: string; usuario: string | null; nome: string | null }> {
  const r = await pedir("instagram", `${base()}/me?fields=user_id,username,name`, comToken(token));
  // `user_id` é o id que vem no webhook (`entry.id`); `id` é outro, só deste app.
  const contaId = texto(r.user_id);
  if (!contaId) throw new FalhaDaRede("instagram", "sem_conta", "resposta sem user_id", 200);
  return { contaId, usuario: texto(r.username), nome: texto(r.name) };
}

export async function assinarEventosDoInstagram(token: string): Promise<void> {
  const q = new URLSearchParams({ subscribed_fields: EVENTOS.join(",") });
  await pedir("instagram", `${base()}/me/subscribed_apps?${q}`, { ...comToken(token), method: "POST" });
}

export async function desligarEventosDoInstagram(token: string): Promise<void> {
  await pedir("instagram", `${base()}/me/subscribed_apps`, { ...comToken(token), method: "DELETE" });
}

export interface PerfilDoInstagram {
  nome: string | null;
  usuario: string | null;
  /** `null` = a Meta não informou (a pessoa ainda não escreveu, por exemplo). */
  segue: boolean | null;
}
export async function perfilDoInstagram(token: string, pessoaId: string): Promise<PerfilDoInstagram> {
  const r = await pedir(
    "instagram",
    `${base()}/${encodeURIComponent(pessoaId)}?fields=name,username,is_user_follow_business`,
    comToken(token),
  );
  return {
    nome: texto(r.name),
    usuario: texto(r.username),
    segue: typeof r.is_user_follow_business === "boolean" ? r.is_user_follow_business : null,
  };
}

export type DestinoNoInstagram = { id: string } | { comment_id: string };
export async function enviarNoInstagram(
  token: string,
  destino: DestinoNoInstagram,
  message: Record<string, unknown>,
): Promise<string> {
  const r = await pedir("instagram", `${base()}/me/messages`, json(token, { recipient: destino, message }));
  const id = texto(r.message_id);
  if (!id) throw new FalhaDaRede("instagram", "sem_id", "envio sem confirmação", 200);
  return id;
}

/** A resposta PÚBLICA, embaixo do comentário. */
export async function responderComentario(token: string, comentarioId: string, message: string): Promise<void> {
  await pedir(
    "instagram",
    `${base()}/${encodeURIComponent(comentarioId)}/replies`,
    json(token, { message }),
  );
}

export interface Publicacao {
  id: string;
  legenda: string;
  imagem: string | null;
  link: string | null;
  em: string | null;
}
export async function publicacoesDoInstagram(token: string): Promise<Publicacao[]> {
  const r = await pedir(
    "instagram",
    `${base()}/me/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp&limit=30`,
    comToken(token),
  );
  return lista(r.data).flatMap((bruto) => {
    const p = objeto(bruto);
    const id = texto(p.id);
    if (!id) return [];
    return [{
      id,
      legenda: (texto(p.caption) ?? "").slice(0, 120),
      imagem: texto(p.thumbnail_url) ?? (p.media_type === "VIDEO" ? null : texto(p.media_url)),
      link: texto(p.permalink),
      em: texto(p.timestamp),
    }];
  });
}
