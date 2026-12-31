/**
 * TikTok Business Messaging API v1.3 (business-api.tiktok.com).
 *
 * O TikTok só libera esta API depois de analisar a empresa dona do app, e o programa
 * dela não abriu para nós ainda. Os formatos vêm da documentação deles e foram conferidos,
 * em 31/12/2026, com os exemplos de produção do projeto aberto `ChatbotXIO/ChatbotX` (MIT).
 * Contra uma conta nossa, nada foi medido.
 *
 * Comentário que vira mensagem direta fica de fora DE PROPÓSITO: o TikTok só libera isso
 * para contas da Tailândia, da Indonésia e do Vietnã.
 */
import type { AppDaRede } from "./apps";
import type { Acesso } from "./conta";
import { FalhaDaRede, json, objeto, pedir, texto } from "./http";

const VERSAO_DO_TIKTOK = "1.3";
const API = `https://business-api.tiktok.com/open_api/v${VERSAO_DO_TIKTOK}`;

/** O TikTok responde 200 com `code` diferente de zero quando recusa. */
async function chamar(caminho: string, init: RequestInit): Promise<Record<string, unknown>> {
  const r = await pedir("tiktok", `${API}${caminho}`, init);
  if (Number(r.code) !== 0)
    throw new FalhaDaRede("tiktok", Number(r.code) || "sem_codigo", texto(r.message) ?? "recusado", 200);
  return objeto(r.data);
}
const comToken = (token: string): RequestInit => ({ headers: { "Access-Token": token } });

/**
 * O link vem PRONTO do portal do TikTok (com o app e as permissões aprovadas): só o
 * `state` é nosso. Montá-lo aqui seria adivinhar a lista de permissões.
 */
export function linkDeAutorizacaoDoTikTok(app: AppDaRede, volta: string, estado: string): string {
  const url = new URL(app.linkDeAutorizacao ?? "");
  if (url.protocol !== "https:" || !/(^|\.)tiktok\.com$/.test(url.hostname))
    throw new FalhaDaRede("tiktok", "link", "o link de autorização não é do TikTok", 0);
  url.searchParams.set("redirect_uri", volta);
  url.searchParams.set("state", estado);
  return url.toString();
}

function acesso(d: Record<string, unknown>): Acesso {
  const token = texto(d.access_token);
  const segundos = Number(d.expires_in);
  if (!token) throw new FalhaDaRede("tiktok", "sem_token", "resposta sem acesso", 200);
  return {
    token,
    renovacao: texto(d.refresh_token),
    // Sem prazo informado, assume um dia: é o que o TikTok documenta.
    expiraEm: new Date(Date.now() + (segundos > 0 ? segundos : 86_400) * 1000),
  };
}

export async function trocarCodigoDoTikTok(app: AppDaRede, codigo: string, volta: string) {
  const d = await chamar(
    "/tt_user/oauth2/token/",
    json(null, {
      client_id: app.id,
      client_secret: app.segredo,
      grant_type: "authorization_code",
      auth_code: codigo,
      redirect_uri: volta,
    }),
  );
  const contaId = texto(d.open_id);
  if (!contaId) throw new FalhaDaRede("tiktok", "sem_conta", "resposta sem open_id", 200);
  return { acesso: acesso(d), contaId };
}

export async function renovarTikTok(app: AppDaRede, renovacao: string): Promise<Acesso> {
  return acesso(
    await chamar(
      "/tt_user/oauth2/refresh_token/",
      json(null, {
        client_id: app.id,
        client_secret: app.segredo,
        grant_type: "refresh_token",
        refresh_token: renovacao,
      }),
    ),
  );
}

export async function minhaContaDoTikTok(token: string, contaId: string) {
  const q = new URLSearchParams({ business_id: contaId, fields: '["username","display_name"]' });
  const d = await chamar(`/business/get/?${q}`, comToken(token));
  return { usuario: texto(d.username), nome: texto(d.display_name) };
}

/** O webhook do TikTok é do APP inteiro; registrar de novo com o mesmo endereço é inofensivo. */
export async function registrarWebhookDoTikTok(app: AppDaRede, url: string): Promise<void> {
  await chamar(
    "/business/webhook/update/",
    json(null, { app_id: app.id, secret: app.segredo, event_type: "DIRECT_MESSAGE", callback_url: url }),
  );
}

export async function enviarNoTikTok(
  token: string,
  contaId: string,
  conversaId: string,
  mensagem: { texto: string } | { imagemId: string },
): Promise<string> {
  const d = await chamar(
    "/business/message/send/",
    json(
      token,
      {
        business_id: contaId,
        recipient_type: "CONVERSATION",
        recipient: conversaId,
        ...("texto" in mensagem
          ? { message_type: "TEXT", text: { body: mensagem.texto } }
          : { message_type: "IMAGE", image: { media_id: mensagem.imagemId } }),
      },
      "Access-Token",
    ),
  );
  const id = texto(objeto(d.message).message_id) ?? texto(d.message_id);
  if (!id) throw new FalhaDaRede("tiktok", "sem_id", "envio sem confirmação", 200);
  return id;
}

export async function subirImagemNoTikTok(token: string, contaId: string, imagem: Blob): Promise<string> {
  const corpo = new FormData();
  corpo.set("business_id", contaId);
  corpo.set("media_type", "IMAGE");
  corpo.set("file", imagem, "imagem.jpg");
  const d = await chamar("/business/message/media/upload/", {
    ...comToken(token),
    method: "POST",
    body: corpo,
  });
  const id = texto(d.media_id);
  if (!id) throw new FalhaDaRede("tiktok", "sem_id", "imagem sem confirmação", 200);
  return id;
}

export async function enderecoDaImagemDoTikTok(
  token: string,
  a: { contaId: string; conversaId: string; mensagemId: string; midiaId: string },
): Promise<string> {
  const d = await chamar(
    "/business/message/media/download/",
    json(
      token,
      {
        business_id: a.contaId,
        conversation_id: a.conversaId,
        message_id: a.mensagemId,
        media_id: a.midiaId,
        media_type: "IMAGE",
      },
      "Access-Token",
    ),
  );
  const url = texto(d.download_url);
  if (!url) throw new FalhaDaRede("tiktok", "sem_url", "imagem sem endereço", 200);
  return url;
}
