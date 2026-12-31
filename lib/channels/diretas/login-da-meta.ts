/**
 * O login que o Instagram e o Messenger dividem: "Facebook Login for Business", com uma
 * configuração criada no app. As permissões e a escolha da conta moram na configuração; o
 * acesso que volta é do sistema (não da pessoa) e não vence.
 */
import { VERSAO_DO_INSTAGRAM_UNIFICADO } from "@/lib/graph-version";

import { graphBaseUrl } from "../meta/graph-base";
import type { AppDaRede } from "./apps";
import { FalhaDaRede, json, lista, objeto, pedir, texto } from "./http";

export const apiDaMeta = () => graphBaseUrl(VERSAO_DO_INSTAGRAM_UNIFICADO);
export const comToken = (token: string): RequestInit => ({ headers: { Authorization: `Bearer ${token}` } });
type RedeDaMeta = "instagram" | "facebook";

export function linkDoLoginDaMeta(app: AppDaRede, volta: string, estado: string): string {
  const q = new URLSearchParams({
    client_id: app.id,
    config_id: app.configuracaoId ?? "",
    redirect_uri: volta,
    response_type: "code",
    override_default_response_type: "true",
    state: estado,
  });
  return `https://www.facebook.com/${VERSAO_DO_INSTAGRAM_UNIFICADO}/dialog/oauth?${q}`;
}

export async function acessoPeloCodigo(
  rede: RedeDaMeta,
  app: AppDaRede,
  codigo: string,
  volta: string,
): Promise<string> {
  const q = new URLSearchParams({
    client_id: app.id,
    client_secret: app.segredo,
    redirect_uri: volta,
    code: codigo.replace(/#_=?_?$/, ""),
  });
  const token = texto((await pedir(rede, `${apiDaMeta()}/oauth/access_token?${q}`)).access_token);
  if (!token) throw new FalhaDaRede(rede, "sem_token", "resposta sem acesso", 200);
  return token;
}

/**
 * Cadastra no app o endereço que recebe os avisos (um passo a menos no painel da Meta).
 * Ela confere o endereço na hora; repetir com o mesmo é inofensivo.
 */
export async function registrarWebhookNaMeta(
  rede: RedeDaMeta,
  app: AppDaRede,
  a: { url: string; verificacao: string; eventos: readonly string[] },
): Promise<void> {
  await pedir(
    rede,
    `${apiDaMeta()}/${encodeURIComponent(app.id)}/subscriptions`,
    json(`${app.id}|${app.segredo}`, {
      object: rede === "facebook" ? "page" : "instagram",
      callback_url: a.url,
      verify_token: a.verificacao,
      fields: a.eventos.join(","),
    }),
  );
}

/** As perguntas que aparecem para quem abre a conversa pela primeira vez (até 4). */
export async function lerPerguntas(rede: RedeDaMeta, urlDaConta: string, token: string): Promise<string[]> {
  const q = new URLSearchParams({ fields: "ice_breakers", ...(rede === "instagram" ? { platform: rede } : {}) });
  const r = await pedir(rede, `${urlDaConta}/messenger_profile?${q}`, comToken(token));
  // A Meta devolve a lista agrupada por idioma ou solta, conforme a versão.
  return lista(r.data)
    .flatMap((p) => lista(objeto(p).ice_breakers))
    .flatMap((v) => (objeto(v).call_to_actions ? lista(objeto(v).call_to_actions) : [v]))
    .flatMap((i) => texto(objeto(i).question) ?? [])
    .slice(0, 4);
}

export async function gravarPerguntas(
  rede: RedeDaMeta,
  urlDaConta: string,
  token: string,
  perguntas: string[],
): Promise<void> {
  const comum = rede === "instagram" ? { platform: rede } : {};
  const url = `${urlDaConta}/messenger_profile`;
  if (perguntas.length === 0) {
    await pedir(rede, url, { ...json(token, { ...comum, fields: ["ice_breakers"] }), method: "DELETE" });
    return;
  }
  // O toque chega como mensagem com o texto da pergunta: vale a palavra do chatbot e a IA.
  const call_to_actions = perguntas.map((question, i) => ({ question, payload: `pergunta-${i + 1}` }));
  await pedir(rede, url, json(token, { ...comum, ice_breakers: [{ call_to_actions, locale: "default" }] }));
}
