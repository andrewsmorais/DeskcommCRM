import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { ROTULOS_DE_ASSINATURA, chaveDeAssinatura } from "@/lib/auth/chave-de-assinatura";

import { emailDeSuporte, marcaDaSaida, whatsappDeSuporte } from "@/lib/branding/saida";
import { sendEmail } from "@/lib/email/roteador";
import { comContato, montarConfirmacaoDeEmail } from "@/lib/emails-transacionais/modelos";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { MARCA_EMAIL_A_CONFIRMAR, precisaConfirmarEmail } from "@/lib/auth/email-a-confirmar";

/**
 * O link do e-mail de confirmação e o envio dele. Regra de negócio e por quê:
 * `lib/auth/email-a-confirmar.ts`.
 *
 * O link é `id.expiracao.assinatura`, com HMAC-SHA256 sobre id + E-MAIL ATUAL +
 * expiração, com a chave DERIVADA de `lib/auth/chave-de-assinatura.ts` (rótulo
 * `confirmarEmail`). Até a auditoria de 14/12/2026 a chave era o
 * `INTERNAL_SECRET` — o mesmo valor que o agendador manda como Bearer e que o
 * runbook do relógio manda colar fora da instalação. Quem tivesse o agendador
 * fabricava o link de qualquer conta e a destravava sem abrir a caixa de
 * e-mail. Links enviados antes da troca deixam de valer uma vez; o botão
 * "reenviar" manda outro. Não há tabela: trocar o e-mail da conta
 * invalida os links antigos sozinho, e abrir o link duas vezes não faz mal
 * (a segunda vez só encontra a conta já confirmada).
 */

export const VALIDADE_DO_LINK_MS = 48 * 60 * 60 * 1000;
/** Intervalo mínimo entre dois envios para a mesma conta. */
export const ESPERA_ENTRE_ENVIOS_MS = 60 * 1000;
/**
 * Teto de envios por conta num dia (UTC). Auditoria run-7 (20/12/2026): só havia
 * a espera de 1 minuto, e uma conta criada no checkout com o e-mail de OUTRA
 * pessoa podia mandar até 1.440 e-mails por dia a ela, pelo nosso domínio.
 */
export const TETO_DE_ENVIOS_POR_DIA = 5;

/** Quantos envios esta conta já fez hoje (UTC), lido do `app_metadata`. */
export function enviosDeHoje(appMetadata: Record<string, unknown> | undefined, agora: number): number {
  const bruto = appMetadata?.confirmacao_envios_no_dia;
  if (!bruto || typeof bruto !== "object") return 0;
  const { dia, n } = bruto as { dia?: unknown; n?: unknown };
  return dia === new Date(agora).toISOString().slice(0, 10) && typeof n === "number" && n > 0 ? n : 0;
}

/** A chave tem 64 caracteres hex; menos que isso é raiz ausente ou curta. */
function segredo(): string {
  const s = chaveDeAssinatura(ROTULOS_DE_ASSINATURA.confirmarEmail);
  if (s.length < 64) throw new Error("chave de assinatura do link de confirmação ausente");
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
  | {
      ok: false;
      motivo: "aguarde" | "limite_do_dia" | "sem_conta" | "email_nao_configurado" | "falha_no_envio";
    };

/**
 * Manda o link para o e-mail da conta. Quem chama passa o id da SESSÃO, nunca
 * um id ou e-mail vindo do navegador.
 */
export async function enviarLinkDeConfirmacao(
  userId: string,
  agora = Date.now(),
  /** O primeiro envio, sozinho: não repete se a tela já mandou. */
  opts: { soSeNuncaEnviou?: boolean } = {},
): Promise<ResultadoDoEnvio> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const user = data?.user;
  if (error || !user?.email) return { ok: false, motivo: "sem_conta" };
  if (!precisaConfirmarEmail(user)) return { ok: true, ja_confirmado: true };

  if (opts.soSeNuncaEnviou && user.app_metadata?.confirmacao_enviada_em) {
    return { ok: false, motivo: "aguarde" };
  }
  const ultimo = Date.parse(String(user.app_metadata?.confirmacao_enviada_em ?? ""));
  if (!Number.isNaN(ultimo) && agora - ultimo < ESPERA_ENTRE_ENVIOS_MS) {
    return { ok: false, motivo: "aguarde" };
  }
  const jaHoje = enviosDeHoje(user.app_metadata, agora);
  if (jaHoje >= TETO_DE_ENVIOS_POR_DIA) return { ok: false, motivo: "limite_do_dia" };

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
  const [suporteEmail, suporteWhatsapp] = await Promise.all([
    emailDeSuporte(),
    whatsappDeSuporte(),
  ]);
  const email = comContato(
    montarConfirmacaoDeEmail({
      marca,
      nome: nome?.split(" ")[0] ?? null,
      email: user.email,
      url,
      urlDoApp: env.NEXT_PUBLIC_APP_URL,
    }),
    { email: suporteEmail, whatsapp: suporteWhatsapp },
  );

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
    app_metadata: {
      ...user.app_metadata,
      confirmacao_enviada_em: new Date(agora).toISOString(),
      confirmacao_envios_no_dia: { dia: new Date(agora).toISOString().slice(0, 10), n: jaHoje + 1 },
    },
  });
  return { ok: true };
}

/**
 * A conta foi criada pela página de vendas SEM prova de que quem a criou é o
 * dono do e-mail (o checkout é anônimo e escolhe a senha). Quando outra forma
 * de entrar — o "Entrar com Google" do dono verdadeiro, que o Auth junta pela
 * mesma caixa de e-mail — aparece na conta, quem está entrando pode não ser
 * quem escolheu a senha. Isso vale nas DUAS ordens: Google ligado antes de o
 * link de confirmação ser aberto, e link aberto antes (inclusive por um
 * leitor automático de e-mail) e Google depois.
 *
 * Nesse caso `reivindicarContaDoCheckout` derruba tudo o que quem fez o
 * checkout pode ter deixado de pé: a senha (vira aleatória), as sessões, os
 * tokens de API que ele criou e os fatores de dois passos. Acontece UMA vez
 * por conta (`conta_reivindicada_em`). Conta só com e-mail e senha — o
 * comprador comum — não muda nada; o comprador que um dia liga o próprio
 * Google perde a senha (entra pelo Google ou por "esqueci a senha").
 */
export function temOutraFormaDeEntrar(user: {
  identities?: Array<{ provider?: string | null }> | null;
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  if ((user.identities ?? []).some((i) => (i.provider ?? "email") !== "email")) return true;
  // `identities` pode não vir em toda leitura; `app_metadata.providers` é a
  // lista que o próprio Auth mantém.
  const provedores = user.app_metadata?.providers;
  return Array.isArray(provedores) && provedores.some((p) => p !== "email");
}

/** Conta criada pelo checkout, com outra forma de entrar, ainda não reivindicada. */
/**
 * A recuperação de senha PROVA a caixa de e-mail do mesmo jeito que o Google
 * (auditoria run-6, C11): o link de recuperação só chega a quem lê aquela caixa.
 * Por isso, numa conta criada pelo checkout e ainda não reivindicada, ela
 * reivindica também — mesmo sem outra forma de entrar ligada. Antes, quem
 * retomava a conta pelo "esqueci a senha" herdava as chaves de API, os convites
 * pendentes e os fatores que o comprador tinha deixado.
 */
export function contaDoCheckoutARetomarPelaRecuperacao(user: {
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  const meta = user.app_metadata ?? {};
  return typeof meta[MARCA_EMAIL_A_CONFIRMAR] === "boolean" && !meta.conta_reivindicada_em;
}

export function contaDoCheckoutAReivindicar(user: {
  identities?: Array<{ provider?: string | null }> | null;
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  const meta = user.app_metadata ?? {};
  const criadaPeloCheckout = typeof meta[MARCA_EMAIL_A_CONFIRMAR] === "boolean";
  return criadaPeloCheckout && !meta.conta_reivindicada_em && temOutraFormaDeEntrar(user);
}

/**
 * O boas-vindas da conta criada pela página de vendas. O checkout cria a empresa
 * direto, sem passar por `provision.ts` (o único que emitia `conta.criada`), e
 * quem comprava nunca recebia o e-mail. O momento é a prova do e-mail. Reenvio
 * não duplica (`dedupe_key` "boas_vindas"), e falhar aqui não barra a entrada.
 */
async function avisarContaConfirmada(userId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: vinculo } = await admin
      .from("user_organizations")
      .select("organization_id")
      .eq("user_id", userId)
      .is("revoked_at", null)
      .limit(1)
      .maybeSingle();
    const org = vinculo?.organization_id as string | undefined;
    if (!org) return;
    const { error } = await admin.rpc(
      "emit_event" as never,
      {
        p_event_type: "conta.criada",
        p_entity_kind: "organization",
        p_entity_id: org,
        p_payload: { user_id: userId },
        p_metadata: { source: "checkout" },
        p_organization_id: org,
      } as never,
    );
    if (error) logger.warn("[confirmar-email] emit conta.criada falhou", { organization_id: org });
  } catch {
    logger.warn("[confirmar-email] emit conta.criada lançou", {});
  }
}

/**
 * Derruba senha, sessões (menos `manterSessao`), tokens de API e fatores de
 * dois passos, e marca a conta como reivindicada e com o e-mail provado.
 * Falha FECHADA: devolve `false` se qualquer passo falhar, e quem chama não
 * deixa a pessoa entrar.
 */
export async function reivindicarContaDoCheckout(
  userId: string,
  opts: { manterSessao?: string | null; agora?: number } = {},
): Promise<boolean> {
  const agora = opts.agora ?? Date.now();
  const admin = createAdminClient();
  const { data } = await admin.auth.admin.getUserById(userId);
  if (!data?.user) return false;

  const senha = await admin.auth.admin.updateUserById(userId, {
    password: randomBytes(48).toString("base64url"),
  });
  if (senha.error) return false;

  const { error: acessosErr } = await admin.rpc("fn_encerrar_acessos_do_usuario", {
    p_user_id: userId,
    p_manter_sessao: opts.manterSessao ?? null,
  });
  if (acessosErr) return false;

  const quando = new Date(agora).toISOString();
  const { error } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...data.user.app_metadata,
      [MARCA_EMAIL_A_CONFIRMAR]: false,
      email_confirmado_em: data.user.app_metadata?.email_confirmado_em ?? quando,
      conta_reivindicada_em: quando,
    },
  });
  if (error) return false;
  await avisarContaConfirmada(userId);
  return true;
}

/**
 * Tira a marca. Idempotente. Se a conta já tem outra forma de entrar ligada,
 * vira a reivindicação inteira (ver `reivindicarContaDoCheckout`).
 */
export async function marcarEmailConfirmado(userId: string, agora = Date.now()): Promise<boolean> {
  const admin = createAdminClient();
  const { data } = await admin.auth.admin.getUserById(userId);
  if (!data?.user) return false;

  if (contaDoCheckoutAReivindicar(data.user)) {
    return reivindicarContaDoCheckout(userId, { agora });
  }

  const { error } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: {
      ...data.user.app_metadata,
      [MARCA_EMAIL_A_CONFIRMAR]: false,
      email_confirmado_em: new Date(agora).toISOString(),
    },
  });
  if (error) return false;
  await avisarContaConfirmada(userId);
  return true;
}
