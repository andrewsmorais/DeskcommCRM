/**
 * Grava o canal oficial da organização depois de VALIDAR a credencial — o miolo
 * de `POST /api/v1/channels/official` (credencial colada à mão) e de
 * `POST /api/v1/channels/official/cadastro-facil` (o botão "Conectar com a
 * Meta", que recebe a credencial da própria Meta).
 *
 * Um só caminho de gravação de propósito: cota do plano, ressurreição do canal
 * excluído, cifra do token e registro do webhook valem igual para os dois.
 *
 * Quem chama decide a organização por fonte confiável (a sessão); nada aqui lê
 * organização de corpo de requisição.
 */
import { metadataInicialDoCanal } from "@/lib/ai/elegibilidade/pre-go-live";
import { ARCHIVED_AT, queryTolerantToMissingArchived } from "@/lib/channels/archived";
import { CHANNEL_PROVIDER_META } from "@/lib/channels/capabilities";
import { verificarExtra } from "@/lib/billing/extras";
import { comCotaDeCanal } from "@/lib/channels/cota-do-plano";
import { reactivateChannelSession } from "@/lib/channels/reactivate";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { validateMetaCredentials } from "./validate-credentials";
import { registrarWebhookDaSessao } from "./webhook-da-sessao";

export type ResultadoDaConexaoOficial =
  | {
      ok: true;
      data: {
        connected: true;
        displayName: string;
        phoneNumber: string | null;
        webhookRegistro: {
          registrado: boolean;
          url: string | null;
          erro: string | null;
          em: string | null;
        } | null;
      };
    }
  | {
      ok: false;
      code:
        | "invalid_request"
        | "billing_limit"
        | "billing_unavailable"
        | "billing_required"
        | "billing_inactive"
        | "billing_extra"
        | "internal_error";
      message: string;
      status: number;
    };

export async function conectarCanalOficial(input: {
  organizationId: string;
  userId: string;
  requestId: string;
  idioma: Idioma;
  basePublica: string;
  phoneNumberId: string;
  wabaId: string;
  token: string;
}): Promise<ResultadoDaConexaoOficial> {
  const { organizationId, userId, requestId, phoneNumberId, wabaId, token, basePublica } = input;
  const t = (texto: string) => traduzir(texto, input.idioma);

  // A API oficial é EXTRA cobrado à parte (decisão do dono, 24/12/2026): sem o
  // extra ligado pelo dono da plataforma, nem a Meta é consultada. Vale para a
  // conexão manual e para o botão "Conectar com a Meta", que passam por aqui.
  const extra = await verificarExtra(organizationId, "api_oficial");
  if (!extra.ok) {
    return {
      ok: false,
      code: extra.code,
      message:
        extra.code === "billing_extra"
          ? t("A API oficial do WhatsApp é contratada à parte. Fale com o suporte para ativar.")
          : t(extra.message),
      status: extra.status,
    };
  }

  // VALIDA ANTES DE GRAVAR — a rota não sabe com quem fala; ela pergunta se a
  // credencial presta e o canal responde.
  //
  // `wabaId` junto desde a fatia F1: a checagem do número sozinha aceita o par
  // trocado (número de uma conta, id de outra), e o registro do webhook logo abaixo
  // apontaria o override de um número que esta instalação não controla.
  const validacao = await validateMetaCredentials({
    phoneNumberId,
    token,
    wabaId,
  });
  if (!validacao.ok) {
    return { ok: false, code: "invalid_request", message: validacao.motivo, status: 422 };
  }

  const admin = createAdminClient();
  const cifrado = await encryptWebhookSecret(admin, token);
  if (!cifrado) {
    // Sem a GUC de cifra configurada, gravar o token em claro seria pior que
    // recusar. O operador precisa saber que falta uma configuração de servidor.
    return {
      ok: false,
      code: "invalid_request",
      message: t(
        "cifra indisponível nesta instalação (GUC app.nuvemshop_oauth_key ausente) — o token não foi gravado",
      ),
      status: 422,
    };
  }

  // A busca NÃO filtra `archived_at`: um canal oficial excluído é exatamente o
  // que este POST precisa achar para trazer de volta. Ignorá-lo criaria uma
  // SEGUNDA linha oficial na org — e a linha velha continuaria segurando o par
  // (org, número) na trava da 0106.
  const buscarExistente = (colunas: string) =>
    admin
      .from("channel_sessions")
      .select(colunas)
      .eq("organization_id", organizationId)
      .eq("provider", CHANNEL_PROVIDER_META)
      .maybeSingle();
  const { data: existenteRaw } = await queryTolerantToMissingArchived(
    () => buscarExistente(`id, ${ARCHIVED_AT}, webhook_path_token`),
    () => buscarExistente("id, webhook_path_token"),
  );
  const existente = existenteRaw as {
    id: string;
    archived_at?: string | null;
    webhook_path_token?: string | null;
  } | null;

  const linha = {
    organization_id: organizationId,
    provider: CHANNEL_PROVIDER_META,
    meta_phoneNumberId: phoneNumberId,
    meta_wabaId: wabaId,
    meta_token_encrypted: cifrado,
    phone_number: validacao.displayPhoneNumber
      ? `+${validacao.displayPhoneNumber.replace(/\D/g, "")}`
      : null,
    display_name: validacao.verifiedName ?? "Canal oficial",
    status: "WORKING",
  };

  // `update` quando já existe em vez de upsert: a trava única de (org,
  // phone_number) não serve de árbitro de `ON CONFLICT` aqui. Era DEFERRABLE
  // (medido ao criar a sessão de teste da Fase 3b, e o Postgres recusa
  // constraint deferível na inferência); a migration 0107 a trocou por um índice
  // único PARCIAL (`where archived_at is null`), que só seria inferível se a
  // cláusula repetisse o predicado — e o cliente do PostgREST não expõe isso.
  // Mudou a razão, não a escolha.
  //
  // O update passa por `reactivateChannelSession` porque reconectar é
  // ressuscitar: o mesmo patch que devolve status, credencial e número tem que
  // devolver a linha à vida, ou o canal fica "conectado" na tela e excluído para
  // todo o resto do sistema. Para o canal que já estava ativo é um no-op — e a
  // auditoria de volta sai de lá, junto da ressurreição, não daqui.
  let idDaSessao: string | null = existente?.id ?? null;
  let webhookPathToken: string | null = existente?.webhook_path_token ?? null;
  const writeFailure = await comCotaDeCanal<{
    code: "billing_limit" | "billing_unavailable" | "internal_error";
    message: string;
    status: number;
  } | null>(
    admin,
    organizationId,
    existente?.id ?? null,
    async () => {
      let error: { message?: string | null } | null = null;

      if (existente) {
        ({ error } = await reactivateChannelSession(
          admin,
          {
            organizationId: organizationId,
            channelSessionId: existente.id,
            archivedAt: existente.archived_at ?? null,
          },
          linha,
          {
            userId,
            requestId,
            metadata: { provider: CHANNEL_PROVIDER_META, phone_number: linha.phone_number },
          },
        ));
      } else {
        // `select("id, webhook_path_token")` porque o registro do webhook logo abaixo
        // precisa dos DOIS: o id para gravar o desfecho na mesma linha, e o token porque
        // é ele que compõe a URL que a Meta vai chamar. O INSERT não os devolve sozinho,
        // e reler a linha por (org, provider) seria uma segunda ida ao banco pelo dado
        // que este INSERT acabou de criar.
        const inserida = await admin
          .from("channel_sessions")
          .insert({
            ...linha,
            webhook_secret_encrypted: cifrado,
            metadata: metadataInicialDoCanal(),
          })
          .select("id, webhook_path_token")
          .maybeSingle();
        error = inserida.error;
        idDaSessao = inserida.data?.id ?? null;
        webhookPathToken = inserida.data?.webhook_path_token ?? null;
      }
      return error
        ? {
            code: "internal_error",
            message: error.message ?? "channel_session_write_failed",
            status: 500,
          }
        : null;
    },
    (message, status) => ({
      code: status === 403 ? "billing_limit" : "billing_unavailable",
      message,
      status,
    }),
  );
  if (writeFailure) return { ok: false, ...writeFailure };

  // ─── O webhook DESTE número, registrado pela própria instalação (fatia F1) ──
  // DEPOIS de gravar, nunca antes: o GET de verificação da Meta chega no instante
  // em que o override é registrado e procura a sessão pelo `webhook_path_token` —
  // registrar antes de a linha existir devolveria 404 e a Meta marcaria o webhook
  // como inválido, que é pior que não registrar.
  //
  // E o desfecho volta na RESPOSTA, não só no log: quem colou as credenciais precisa
  // saber que o canal envia mas ainda não entrega, com o motivo em mãos.
  const webhook =
    idDaSessao && webhookPathToken
      ? await registrarWebhookDaSessao({
          admin,
          channelSessionId: idDaSessao,
          phoneNumberId: phoneNumberId,
          wabaId: wabaId,
          tokenCifrado: cifrado,
          webhookPathToken,
          base: basePublica,
          requestId,
        })
      : null;

  return {
    ok: true,
    data: {
      connected: true,
      displayName: linha.display_name,
      phoneNumber: linha.phone_number,
      /** `registrado: false` NÃO desfaz a conexão — o canal envia; falta a entrega. */
      webhookRegistro: webhook
        ? { registrado: webhook.registrado, url: webhook.url, erro: webhook.erro, em: webhook.em }
        : null,
    },
  };
}
