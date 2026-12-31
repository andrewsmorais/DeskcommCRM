/**
 * Bot API do Telegram. O token vai no CAMINHO da URL: por isso só este arquivo monta o
 * endereço, e `FalhaDaRede` nunca leva a URL.
 *
 * Aproveitado do produto original (issue #3440), que atende só texto; aqui entram também
 * foto, áudio, vídeo e documento.
 */
import { FalhaDaRede, json, objeto, pedir, texto } from "./http";

const API = "https://api.telegram.org";

export async function telegram<T = Record<string, unknown>>(
  token: string,
  metodo: string,
  corpo: Record<string, unknown> = {},
): Promise<T> {
  const r = await pedir("telegram", `${API}/bot${token}/${metodo}`, json(null, corpo));
  if (r.ok !== true)
    throw new FalhaDaRede("telegram", Number(r.error_code) || "sem_codigo", texto(r.description) ?? "recusado", 200);
  return r.result as T;
}

/** O formato que o @BotFather entrega: "123456789:AA…". */
export const FORMATO_DO_TOKEN = /^\d{6,12}:[A-Za-z0-9_-]{30,60}$/;

export async function meuRobo(token: string) {
  const eu = objeto(await telegram(token, "getMe"));
  const id = texto(eu.id);
  if (!id) throw new FalhaDaRede("telegram", "sem_conta", "resposta sem id do robô", 200);
  return { contaId: id, usuario: texto(eu.username), nome: texto(eu.first_name) };
}

export async function registrarWebhookDoTelegram(token: string, url: string, segredo: string): Promise<void> {
  await telegram(token, "setWebhook", {
    url,
    secret_token: segredo,
    allowed_updates: ["message", "edited_message"],
    // O que chegou antes de conectar pode ser a única mensagem de um cliente: não descarta.
    drop_pending_updates: false,
  });
}

/** O endereço temporário de um arquivo. Contém o token: nunca é gravado nem registrado. */
export async function enderecoDoArquivo(token: string, arquivoId: string): Promise<string> {
  const f = objeto(await telegram(token, "getFile", { file_id: arquivoId }));
  const caminho = texto(f.file_path);
  if (!caminho || caminho.includes("..")) throw new FalhaDaRede("telegram", "sem_arquivo", "arquivo sem endereço", 200);
  return `${API}/file/bot${token}/${caminho}`;
}
