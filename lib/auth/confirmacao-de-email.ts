import { createHmac, timingSafeEqual } from "node:crypto";

import { marcaDaSaida } from "@/lib/branding/saida";
import { sendEmail } from "@/lib/email/roteador";
import { montarConfirmacaoDeEmail } from "@/lib/emails-transacionais/modelos";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { MARCA_EMAIL_A_CONFIRMAR, precisaConfirmarEmail } from "@/lib/auth/email-a-confirmar";

/**
 * O link do e-mail de confirmação e o envio dele. Regra de negócio e por quê:
 * `lib/auth/email-a-confirmar.ts`.
 *
 * O link é `id.expiracao.assinatura`, com HMAC-SHA256 do `INTERNAL_SECRET` sobre
 * id + E-MAIL ATUAL + expiração. Não há tabela: trocar o e-mail da conta
 * invalida os links antigos sozinho, e abrir o link duas vezes não faz mal
 * (a segunda vez só encontra a conta já confirmada).
 */

export const VALIDADE_DO_LINK_MS = 48 * 60 * 60 * 1000;
/** Intervalo mínimo entre dois envios para a mesma conta. */
export const ESPERA_ENTRE_ENVIOS_MS = 60 * 1000;

function segredo(): string {
  const s = process.env.INTERNAL_SECRET?.trim();
  if (!s) throw new Error("INTERNAL_SECRET ausente");
  return s;
}

function assinatura(userId: string, email: string, expira: number): Buffer {
  return createHmac("sha256", segredo())
    .update(`confirmar-email|${userId}|${email.trim().toLowerCase()}|${expira}`)
    .digest();
}

export function gerarToken(userId: string, email: string, agora = Date.now()): string {
  const expira = agora + VALIDADE_DO_LINK_MS;
  return `${userId}.${expira}.${assinatura(userId, email, expira).toString("base64url")}`;
}

/** Só a forma; a assinatura é conferida contra o e-mail atual em `tokenConfere`. */
export function lerToken(
  token: string | null,
): { userId: string; expira: number; sig: Buffer } | null {
  if (!token || token.length > 300) return null;
  const m = /^([0-9a-f-]{36})\.(\d{10,16})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  return { userId: m[1]!, expira: Number(m[2]), sig: Buffer.from(m[3]!, "base64url") };
}

export function tokenConfere(
  lido: { userId: string; expira: number; sig: Buffer },
  emailAtual: string,
  agora = Date.now(),
): boolean {
  if (lido.expira < agora) return false;
  const esperado = assinatura(lido.userId, emailAtual, lido.expira);
  return esperado.length === lido.sig.length && timingSafeEqual(esperado, lido.sig);
}

export type ResultadoDoEnvio =
  | { ok: true; ja_confirmado?: true }
  | { ok: false; motivo: "aguarde" | "sem_conta" | "email_nao_configurado" | "falha_no_envio" };

/**
 * Manda o link para o e-mail da conta. Quem chama passa o id da SESSÃO, nunca
 * um id ou e-mail vindo do navegador.
 */
export async function enviarLinkDeConfirmacao(
  userId: string,
  agora = Date.now(),
): Promise<ResultadoDoEnvio> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const user = data?.user;
  if (error || !user?.email) return { ok: false, motivo: "sem_conta" };
  if (!precisaConfirmarEmail(user)) return { ok: true, ja_confirmado: true };

  const ultimo = Date.parse(String(user.app_metadata?.confirmacao_enviada_em ?? ""));
  if (!Number.isNaN(ultimo) && agora - ultimo < ESPERA_ENTRE_ENVIOS_MS) {
    return { ok: false, motivo: "aguarde" };
  }

  const { data: vinculo } = await admin
    .from("user_organizations")
    .select("organization_id")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .limit(1)
    .maybeSingle();
  const marca = await marcaDaSaida((vinculo?.organization_id as string | undefined) ?? null);
  const nome =
    typeof user.user_metadata?.name === "string" ? (user.user_metadata.name as string) : null;
  const url = `${env.NEXT_PUBLIC_APP_URL}/auth/confirmar-email?t=${gerarToken(userId, user.email, agora)}`;
  const email = montarConfirmacaoDeEmail({ marca, nome: nome?.split(" ")[0] ?? null, url });

  const r = await sendEmail({
    to: user.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
    fromName: marca.nome,
    tags: [{ name: "tipo", value: "confirmar_email" }],
  });
  if (!r.ok) {
    return {
      ok: false,
      motivo: r.error === "not_configured" ? "email_nao_configurado" : "falha_no_envio",
    };
  }

  await admin.auth.admin.updateUserById(userId, {
    app_metadata: { ...user.app_metadata, confirmacao_enviada_em: new Date(agora).toISOString() },
  });
  return { ok: true };
}

/** Tira a marca. Idempotente. */
export async function marcarEmailConfirmado(userId: string, agora = Date.now()): Promise<boolean> {
  const admin = createAdminClient();
  const { data } = await admin.auth.admin.getUserById(userId);
  if (!data?.user) return false;
  const { error } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...data.user.app_metadata,
      [MARCA_EMAIL_A_CONFIRMAR]: false,
      email_confirmado_em: new Date(agora).toISOString(),
    },
  });
  return !error;
}
