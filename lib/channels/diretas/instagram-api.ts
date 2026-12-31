/**
 * API do Instagram, pelos DOIS logins da Meta. As chamadas são as mesmas; muda a porta:
 *
 * - UNIFICADO (`graph.facebook.com/<id da conta>`): o único que app criado desde o fim de
 *   outubro de 2026 consegue usar. O acesso começa com "EA" e não vence.
 * - Do Instagram (`graph.instagram.com/me`): apps antigos. O acesso vale 60 dias.
 *
 * Quem escolhe a porta é o próprio acesso (`unificado`): uma instalação que troca de app
 * segue atendendo as contas ligadas pelo antigo.
 *
 * Fontes, lidas em 31/12/2026: developers.facebook.com ("Migration guide", "Private
 * Replies", "Set up Instagram Webhooks") e dois projetos abertos em uso real, ambos MIT:
 * `jasonc00person/fewchat` (o envio pela Página e a troca do id) e `ChatbotXIO/ChatbotX`.
 */
import { graphVersion, VERSAO_DO_INSTAGRAM_UNIFICADO } from "@/lib/graph-version";

import { graphBaseUrl } from "../meta/graph-base";
import type { AppDaRede } from "./apps";
import type { Acesso } from "./conta";
import { FalhaDaRede, json, lista, objeto, pedir, texto } from "./http";

const API = "https://graph.instagram.com";
const apiUnificada = () => graphBaseUrl(VERSAO_DO_INSTAGRAM_UNIFICADO);

export const unificado = (token: string): boolean => token.startsWith("EA");
const base = (token: string) => (unificado(token) ? apiUnificada() : `${API}/${graphVersion()}`);
const daConta = (token: string, contaId: string) =>
  `${base(token)}/${unificado(token) ? encodeURIComponent(contaId) : "me"}`;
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
/** O login unificado não oferece o aviso de mensagem editada. */
const EVENTOS_DO_UNIFICADO = EVENTOS.filter((e) => e !== "message_edit");

export function linkDeAutorizacaoDoInstagram(app: AppDaRede, volta: string, estado: string): string {
  if (app.configuracaoId) {
    // As permissões e a escolha da conta moram na configuração, não no link.
    const q = new URLSearchParams({
      client_id: app.id,
      config_id: app.configuracaoId,
      redirect_uri: volta,
      response_type: "code",
      override_default_response_type: "true",
      state: estado,
    });
    return `https://www.facebook.com/${VERSAO_DO_INSTAGRAM_UNIFICADO}/dialog/oauth?${q}`;
  }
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

export interface ContaDoInstagram {
  contaId: string;
  usuario: string | null;
  nome: string | null;
}

/** Login unificado: o código vira um acesso que não vence, e as contas vêm à parte. */
export async function trocarCodigoUnificado(
  app: AppDaRede,
  codigo: string,
  volta: string,
): Promise<{ acesso: Acesso; contas: ContaDoInstagram[] }> {
  const q = new URLSearchParams({
    client_id: app.id,
    client_secret: app.segredo,
    redirect_uri: volta,
    code: codigo.replace(/#_=?_?$/, ""),
  });
  const token = texto((await pedir("instagram", `${apiUnificada()}/oauth/access_token?${q}`)).access_token);
  if (!token) throw new FalhaDaRede("instagram", "sem_token", "resposta sem acesso", 200);
  const r = await pedir(
    "instagram",
    `${apiUnificada()}/me/assigned_instagram_accounts?fields=id,username&limit=100`,
    comToken(token),
  );
  const contas = lista(r.data).flatMap((bruto) => {
    const c = objeto(bruto);
    const contaId = texto(c.id);
    return contaId ? [{ contaId, usuario: texto(c.username), nome: null }] : [];
  });
  return { acesso: { token, expiraEm: null }, contas };
}

/**
 * Cadastra no app da Meta o endereço que recebe os avisos (um passo a menos no painel).
 * A Meta confere o endereço na hora; repetir com o mesmo é inofensivo.
 */
export async function registrarWebhookDoInstagram(app: AppDaRede, url: string, verificacao: string): Promise<void> {
  await pedir(
    "instagram",
    `${apiUnificada()}/${encodeURIComponent(app.id)}/subscriptions`,
    json(`${app.id}|${app.segredo}`, {
      object: "instagram",
      callback_url: url,
      verify_token: verificacao,
      fields: EVENTOS_DO_UNIFICADO.join(","),
    }),
  );
}

export async function renovarInstagram(token: string): Promise<Acesso> {
  const q = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token });
  return acesso(await pedir("instagram", `${API}/refresh_access_token?${q}`));
}

export async function minhaContaDoInstagram(token: string, contaId = ""): Promise<ContaDoInstagram> {
  if (unificado(token)) {
    const r = await pedir("instagram", `${daConta(token, contaId)}?fields=id,username,name`, comToken(token));
    return { contaId, usuario: texto(r.username), nome: texto(r.name) };
  }
  const r = await pedir("instagram", `${daConta(token, contaId)}?fields=user_id,username,name`, comToken(token));
  // `user_id` é o id que vem no webhook (`entry.id`); `id` é outro, só deste app.
  const id = texto(r.user_id);
  if (!id) throw new FalhaDaRede("instagram", "sem_conta", "resposta sem user_id", 200);
  return { contaId: id, usuario: texto(r.username), nome: texto(r.name) };
}

export async function assinarEventosDoInstagram(token: string, contaId: string): Promise<void> {
  const eventos = unificado(token) ? EVENTOS_DO_UNIFICADO : EVENTOS;
  const q = new URLSearchParams({ subscribed_fields: eventos.join(",") });
  await pedir("instagram", `${daConta(token, contaId)}/subscribed_apps?${q}`, { ...comToken(token), method: "POST" });
}

export async function desligarEventosDoInstagram(token: string, contaId: string): Promise<void> {
  await pedir("instagram", `${daConta(token, contaId)}/subscribed_apps`, { ...comToken(token), method: "DELETE" });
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
    `${base(token)}/${encodeURIComponent(pessoaId)}?fields=name,username,is_user_follow_business`,
    comToken(token),
  );
  return {
    nome: texto(r.name),
    usuario: texto(r.username),
    segue: typeof r.is_user_follow_business === "boolean" ? r.is_user_follow_business : null,
  };
}

export type DestinoNoInstagram = { id: string } | { comment_id: string };

/**
 * A Página do Facebook ligada à conta, quando a empresa a marcou na autorização. Serve a
 * duas coisas: sem ela a Meta não entrega os directs de um Instagram que TEM Página, e o
 * envio por ela não gasta a cota pequena do app (cerca de 200 chamadas por hora).
 */
interface Pagina {
  id: string;
  token: string;
}
const paginas = new Map<string, { ate: number; pagina: Pagina | null }>();
export async function paginaDaConta(token: string, contaId: string): Promise<Pagina | null> {
  if (!unificado(token)) return null;
  const chave = `${contaId}:${token}`;
  const guardada = paginas.get(chave);
  if (guardada && guardada.ate > Date.now()) return guardada.pagina;
  let pagina: Pagina | null = null;
  try {
    const r = await pedir(
      "instagram",
      `${apiUnificada()}/me/assigned_pages?fields=id,access_token,instagram_business_account&limit=100`,
      comToken(token),
    );
    const achada = lista(r.data).map(objeto).find((p) => texto(objeto(p.instagram_business_account).id) === contaId);
    const id = texto(achada?.id);
    const acessoDaPagina = texto(achada?.access_token);
    if (id && acessoDaPagina) pagina = { id, token: acessoDaPagina };
  } catch {
    pagina = null;
  }
  if (paginas.size > 500) paginas.clear();
  paginas.set(chave, { ate: Date.now() + (pagina ? 30 : 5) * 60_000, pagina });
  return pagina;
}

/**
 * A mesma mensagem tem dois nomes: a Página devolve `ig_dm_item:…` e o webhook traz
 * `new_ig_dm_item:…`. Fica guardado o do webhook, que é o que "lida" e "apagada" citam.
 */
export function idComoNoWebhook(id: string): string {
  try {
    const claro = Buffer.from(id.replace(/Z([AD])/g, (_, c: string) => (c === "A" ? "Z" : "=")), "base64").toString("latin1");
    if (!claro.startsWith("ig_dm_item:")) return id;
    return Buffer.from(`new_${claro}`, "latin1").toString("base64").replace(/Z/g, "ZA").replace(/=/g, "ZD");
  } catch {
    return id;
  }
}

export async function enviarNoInstagram(
  token: string,
  contaId: string,
  destino: DestinoNoInstagram,
  message: Record<string, unknown>,
): Promise<string> {
  const corpo = { recipient: destino, message };
  const pagina = await paginaDaConta(token, contaId);
  if (pagina) {
    try {
      const r = await pedir(
        "instagram",
        `${apiUnificada()}/${encodeURIComponent(pagina.id)}/messages`,
        json(pagina.token, corpo),
      );
      const id = texto(r.message_id);
      if (!id) throw new FalhaDaRede("instagram", "sem_id", "envio sem confirmação", 200);
      return idComoNoWebhook(id);
    } catch (err) {
      // Recusada pela Página (4xx) não foi entregue: tenta pela conta. Fora disso pode ter
      // saído, e mandar de novo seria mensagem em dobro.
      if (!(err instanceof FalhaDaRede) || err.http < 400 || err.http >= 500) throw err;
      if (err.codigo === 190) paginas.delete(`${contaId}:${token}`);
    }
  }
  const r = await pedir("instagram", `${daConta(token, contaId)}/messages`, json(token, corpo));
  const id = texto(r.message_id);
  if (!id) throw new FalhaDaRede("instagram", "sem_id", "envio sem confirmação", 200);
  return id;
}

/** As perguntas que aparecem para quem abre a conversa pela primeira vez (até 4). */
export async function perguntasDoInstagram(token: string, contaId: string): Promise<string[]> {
  const r = await pedir(
    "instagram",
    `${daConta(token, contaId)}/messenger_profile?platform=instagram&fields=ice_breakers`,
    comToken(token),
  );
  const vistas = lista(r.data).flatMap((p) => lista(objeto(p).ice_breakers));
  // A Meta devolve a lista agrupada por idioma ou solta, conforme a versão.
  const itens = vistas.flatMap((v) => (objeto(v).call_to_actions ? lista(objeto(v).call_to_actions) : [v]));
  return itens.flatMap((i) => texto(objeto(i).question) ?? []).slice(0, 4);
}

export async function gravarPerguntasDoInstagram(token: string, contaId: string, perguntas: string[]): Promise<void> {
  const url = `${daConta(token, contaId)}/messenger_profile`;
  if (perguntas.length === 0) {
    await pedir("instagram", url, {
      ...json(token, { platform: "instagram", fields: ["ice_breakers"] }),
      method: "DELETE",
    });
    return;
  }
  // O toque chega como mensagem com o texto da pergunta: vale a palavra do chatbot e a IA.
  await pedir(
    "instagram",
    url,
    json(token, {
      platform: "instagram",
      ice_breakers: [
        { call_to_actions: perguntas.map((question, i) => ({ question, payload: `pergunta-${i + 1}` })), locale: "default" },
      ],
    }),
  );
}

/** A resposta PÚBLICA, embaixo do comentário. */
export async function responderComentario(token: string, comentarioId: string, message: string): Promise<void> {
  await pedir(
    "instagram",
    `${base(token)}/${encodeURIComponent(comentarioId)}/replies`,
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
export async function publicacoesDoInstagram(token: string, contaId: string): Promise<Publicacao[]> {
  const r = await pedir(
    "instagram",
    `${daConta(token, contaId)}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp&limit=30`,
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
