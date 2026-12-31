/**
 * O webhook que chega POR APP (Instagram e TikTok): um endereço só para todas as
 * empresas. A assinatura prova que veio da rede; a empresa sai da CONTA que recebeu,
 * conferida no banco, nunca de campo livre do corpo.
 */
import { fail, ok } from "@/lib/api/wrappers";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

import { abrirArquivoDoWebhook, fecharArquivoDoWebhook } from "../arquivo-de-webhook";
import { appDaRede } from "./apps";
import { assinaturaDaMeta, assinaturaDoTikTok } from "./assinatura";
import { contaPeloId } from "./conta";
import { receberEvento } from "./entrada";
import { lerFacebook, lerInstagram, lerTikTok, type EventoDaRede } from "./leitura";
import { lista, objeto } from "./http";

/** Um evento tem poucos KB; o teto só existe para corpo malicioso. */
const MAIOR_CORPO = 1024 * 1024;

export async function receberWebhookDoApp(
  rede: "instagram" | "facebook" | "tiktok",
  req: Request,
  requestId: string,
): Promise<Response> {
  if (Number(req.headers.get("content-length") ?? 0) > MAIOR_CORPO)
    return fail("payload_too_large", "corpo grande demais", 413, { requestId });
  const corpo = await req.text();
  // Sem `content-length` (envio em pedaços) o teto é conferido depois de ler.
  if (corpo.length > MAIOR_CORPO)
    return fail("payload_too_large", "corpo grande demais", 413, { requestId });
  const app = await appDaRede(rede);
  const assinado =
    app !== null &&
    (rede !== "tiktok"
      ? assinaturaDaMeta(corpo, req.headers.get("x-hub-signature-256"), app.segredo)
      : assinaturaDoTikTok(corpo, req.headers.get("tiktok-signature"), app.segredo));
  if (!assinado) {
    logger.warn("[redes] webhook sem assinatura válida", { rede, requestId, app_cadastrado: app !== null });
    return fail("unauthorized", "invalid_signature", 401, { requestId });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(corpo);
  } catch {
    return fail("invalid_request", "invalid_json", 400, { requestId });
  }
  const eventos = { instagram: lerInstagram, facebook: lerFacebook, tiktok: lerTikTok }[rede](payload);
  const porConta = new Map<string, EventoDaRede[]>();
  for (const e of eventos) porConta.set(e.contaId, [...(porConta.get(e.contaId) ?? []), e]);

  const admin = createAdminClient();
  const desfechos: string[] = [];
  let falhou = false;
  for (const [contaId, doDono] of porConta) {
    const conta = await contaPeloId(admin, rede, contaId);
    // Conta desconectada ou nunca ligada aqui: 200, para a rede não insistir.
    if (!conta) {
      desfechos.push("conta_desconhecida");
      continue;
    }
    // Uma entrega pode trazer contas de empresas diferentes: cada arquivo leva só o seu.
    const soDela =
      rede !== "tiktok"
        ? { object: objeto(payload).object, entry: lista(objeto(payload).entry).filter((x) => String(objeto(x).id) === contaId) }
        : payload;
    const arquivo = await abrirArquivoDoWebhook(admin, {
      organizationId: conta.organizationId,
      channelSessionId: conta.sessionId,
      provider: rede,
      rawBody: JSON.stringify(soDela),
      headers: req.headers,
    });
    let erro: string | null = null;
    for (const evento of doDono) {
      try {
        desfechos.push(await receberEvento(admin, rede, conta, evento));
      } catch (err) {
        erro = err instanceof Error ? err.message.slice(0, 200) : "desconhecido";
        logger.error("[redes] evento não processado", { rede, requestId, channel_session_id: conta.sessionId, erro });
      }
    }
    if (erro) falhou = true;
    await fecharArquivoDoWebhook(admin, arquivo, {
      status: erro ? "error" : "processed",
      validSignature: true,
      erro,
    });
  }
  // 500 faz a rede entregar de novo; o que já entrou é reconhecido e não se repete.
  if (falhou) return fail("internal_error", "evento não processado", 500, { requestId });
  return ok({ received: eventos.length, outcomes: desfechos }, { requestId });
}
