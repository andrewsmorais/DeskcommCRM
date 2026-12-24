/**
 * Cadastro fácil da API oficial — o "Embedded Signup" da Meta.
 *
 * O cliente aperta "Conectar com a Meta" em Conexões › API Oficial, a janela da
 * própria Meta abre, ele entra com o Facebook, escolhe (ou cria) a conta do
 * WhatsApp Business e o número, e volta. A janela devolve ao navegador:
 *
 *   - um CÓDIGO de uso único, que só o servidor troca por token — a troca exige
 *     o App Secret, que nunca sai daqui;
 *   - o ID da conta (WABA) e o ID do número, pela mensagem `WA_EMBEDDED_SIGNUP`.
 *
 * Os dois IDs chegam do navegador, e por isso NÃO são confiados: quem decide se
 * eles prestam é `validateMetaCredentials`, com o token que a troca devolveu —
 * esse token só enxerga as contas que a pessoa autorizou na janela da Meta. A
 * organização vem da sessão, nunca do corpo.
 *
 * Este módulo só faz o que é da Meta (configuração pública, troca do código,
 * registro do número). Gravar o canal é de `conectar-canal-oficial.ts`, o mesmo
 * caminho da conexão manual.
 */
import { randomInt } from "node:crypto";

import { graphVersion } from "@/lib/graph-version";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

import { appDaMeta } from "./app";
import { graphBaseUrl } from "./graph-base";

/** O que o navegador precisa para abrir a janela da Meta. Tudo público. */
export interface ConfiguracaoDoCadastroFacil {
  appId: string;
  configId: string;
  versao: string;
}

function texto(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** ID do app e da configuração: só dígitos, como a Meta os emite. */
const SO_DIGITOS = /^\d{5,30}$/;

/** Nunca lança: leitura que falhou vira "sem valor no banco", e o `.env` assume. */
async function idsDoBanco(): Promise<{ appId: string; configId: string }> {
  try {
    const { data, error } = await createAdminClient()
      .from("platform_meta_app")
      .select("app_id, embedded_signup_config_id")
      .eq("id", 1)
      .maybeSingle();
    if (error) return { appId: "", configId: "" };
    const linha = data as {
      app_id?: string | null;
      embedded_signup_config_id?: string | null;
    } | null;
    return { appId: texto(linha?.app_id), configId: texto(linha?.embedded_signup_config_id) };
  } catch {
    return { appId: "", configId: "" };
  }
}

/**
 * Os IDs em vigor — banco primeiro, `.env` como reserva — e SÓ quando a
 * instalação também tem o App Secret. Sem ele a troca do código não acontece, e
 * mostrar o botão seria prometer uma conexão que não fecha.
 *
 * `source` existe para teste; em produção é `process.env`.
 */
export async function configuracaoDoCadastroFacil(
  source: Record<string, string | undefined> = process.env,
): Promise<ConfiguracaoDoCadastroFacil | null> {
  const doBanco = await idsDoBanco();
  const appId = doBanco.appId || texto(source.META_APP_ID);
  const configId = doBanco.configId || texto(source.META_EMBEDDED_SIGNUP_CONFIG_ID);
  if (!SO_DIGITOS.test(appId) || !SO_DIGITOS.test(configId)) return null;
  const { appSecret } = await appDaMeta();
  if (!appSecret) return null;
  return { appId, configId, versao: graphVersion() };
}

export type TrocaDoCodigo = { ok: true; token: string } | { ok: false; motivo: string };

/**
 * Troca o código de uso único pelo token da empresa.
 *
 * POST com corpo de formulário, e não GET com tudo na URL: o App Secret numa
 * query string acaba em log de proxy. A Graph aceita os dois.
 */
export async function trocarCodigoPorToken(
  config: ConfiguracaoDoCadastroFacil,
  codigo: string,
): Promise<TrocaDoCodigo> {
  const { appSecret } = await appDaMeta();
  if (!appSecret) return { ok: false, motivo: "app_secret_ausente" };
  try {
    const res = await fetch(`${graphBaseUrl(config.versao)}/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.appId,
        client_secret: appSecret,
        code: codigo,
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      error?: { message?: string };
    };
    if (!res.ok || !body.access_token) {
      return { ok: false, motivo: body.error?.message ?? `http_${res.status}` };
    }
    return { ok: true, token: body.access_token };
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Registra o número na API de nuvem — o passo que a Meta exige para um número
 * NOVO poder mandar mensagem.
 *
 * Só registra quando a Meta diz que o número ainda não está na nuvem
 * (`platform_type` diferente de `CLOUD_API`). Registrar de novo um número que
 * já funciona trocaria o PIN dele por um que ninguém conhece, e quem um dia
 * migrar o número precisaria redefini-lo no Gerenciador do WhatsApp.
 *
 * Falha só vai ao log, nunca derruba a conexão: o canal já está gravado, e o
 * número que não registrou aparece pela saúde do canal.
 *
 * O PIN de seis dígitos é a verificação em duas etapas do número. É aleatório e
 * não é guardado; quem precisar dele troca pelo Gerenciador do WhatsApp.
 */
export async function registrarNumeroNaNuvem(input: {
  phoneNumberId: string;
  token: string;
  versao: string;
  requestId: string;
}): Promise<boolean> {
  try {
    const consulta = await fetch(
      `${graphBaseUrl(input.versao)}/${input.phoneNumberId}?fields=platform_type`,
      { headers: { Authorization: `Bearer ${input.token}` }, signal: AbortSignal.timeout(15_000) },
    );
    const atual = (await consulta.json().catch(() => ({}))) as { platform_type?: string };
    if (consulta.ok && atual.platform_type === "CLOUD_API") return false;
  } catch {
    // Sem resposta da consulta, tenta registrar: número já registrado só
    // devolve erro, que vai ao log.
  }
  try {
    const res = await fetch(`${graphBaseUrl(input.versao)}/${input.phoneNumberId}/register`, {
      method: "POST",
      headers: { Authorization: `Bearer ${input.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        pin: String(randomInt(0, 1_000_000)).padStart(6, "0"),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      logger.info("[meta.cadastro_facil] registro do número não aplicado", {
        requestId: input.requestId,
        status: res.status,
        motivo: body.error?.message ?? null,
      });
      return false;
    }
    return true;
  } catch (err) {
    logger.info("[meta.cadastro_facil] registro do número falhou na rede", {
      requestId: input.requestId,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}
