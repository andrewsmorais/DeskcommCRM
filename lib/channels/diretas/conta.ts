/**
 * A conta ligada: guardar, achar, abrir o acesso e renovar.
 *
 * Toda consulta leva `organization_id` ou a chave única (rede, conta): o client é de
 * service role e ignora a RLS.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { metadataInicialDoCanal } from "@/lib/ai/elegibilidade/pre-go-live";
import { logger } from "@/lib/logger";
import { decryptWebhookSecret, encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { reactivateChannelSession } from "../reactivate";
import { appDaRede } from "./apps";
import { DADOS_DA_REDE, type RedeDireta } from "./catalogo";
import { renovarInstagram } from "./instagram-api";
import { renovarTikTok } from "./tiktok-api";

/** Erro escrito para quem usa a tela (nunca leva token nem corpo de resposta). */
export class ErroDaRede extends Error {
  constructor(
    message: string,
    public status = 422,
  ) {
    super(message);
  }
}

export interface Acesso {
  token: string;
  renovacao?: string | null;
  expiraEm?: Date | null;
}

export interface ContaLigada {
  sessionId: string;
  organizationId: string;
  contaId: string;
  nome: string | null;
}

/**
 * A conta viva por trás de um webhook que chega por app (Instagram e TikTok).
 *
 * É AQUI que se descobre a empresa, então não há `organization_id` para filtrar. O id vem
 * de corpo assinado com o segredo do app, e o índice único `channel_sessions_rede_conta_
 * ativa_unique` é da INSTALAÇÃO inteira: a mesma conta nunca está viva em duas empresas.
 */
export async function contaPeloId(
  admin: SupabaseClient,
  rede: RedeDireta,
  contaId: string,
): Promise<ContaLigada | null> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select("id, organization_id, rede_conta_id, display_name")
    .eq("provider", rede)
    .eq("rede_conta_id", contaId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error(`rede_conta_lookup_failed: ${error.code ?? ""}`);
  if (!data) return null;
  const l = data as { id: string; organization_id: string; rede_conta_id: string; display_name: string | null };
  return { sessionId: l.id, organizationId: l.organization_id, contaId: l.rede_conta_id, nome: l.display_name };
}

export interface NovaConta {
  organizationId: string;
  rede: RedeDireta;
  contaId: string;
  nome: string;
  usuario: string | null;
  acesso: Acesso;
  userId: string;
  requestId: string;
  /** Telegram: o segredo que volta no cabeçalho e o caminho já registrados no robô. */
  webhook?: { segredo: string; caminho: string };
}

/** Já ligada em OUTRA empresa? Pergunta feita antes de mexer no webhook de alguém. */
export async function ligadaEmOutraEmpresa(
  admin: SupabaseClient,
  rede: RedeDireta,
  contaId: string,
  organizationId: string,
): Promise<boolean> {
  const conta = await contaPeloId(admin, rede, contaId);
  return conta !== null && conta.organizationId !== organizationId;
}

const JA_LIGADA = "Esta conta já está conectada em outra empresa. Desconecte lá antes de conectar aqui.";

/**
 * Grava a conta (ou traz de volta a arquivada). Trocar o acesso de uma conta viva é o
 * mesmo caminho: reconectar nunca cria uma segunda linha.
 */
export async function guardarConta(admin: SupabaseClient, n: NovaConta): Promise<string> {
  if (await ligadaEmOutraEmpresa(admin, n.rede, n.contaId, n.organizationId))
    throw new ErroDaRede(JA_LIGADA, 409);

  // As arquivadas entram de propósito: reconectar traz a linha (e as conversas) de volta.
  const { data: anteriores, error: erroDeLeitura } = await admin
    .from("channel_sessions")
    .select("id, archived_at, metadata, display_name, rede_conta_id")
    .eq("organization_id", n.organizationId)
    .eq("provider", n.rede)
    .order("archived_at", { ascending: true, nullsFirst: true })
    .limit(500);
  if (erroDeLeitura) throw new ErroDaRede("Não foi possível ler as conexões. Tente de novo.", 503);
  const existente = (
    (anteriores ?? []) as Array<{
      id: string;
      archived_at: string | null;
      metadata: Record<string, unknown> | null;
      display_name: string | null;
      rede_conta_id: string | null;
    }>
  ).find((l) => l.rede_conta_id === n.contaId);

  const token = await encryptWebhookSecret(admin, n.acesso.token);
  const renovacao = n.acesso.renovacao ? await encryptWebhookSecret(admin, n.acesso.renovacao) : null;
  const segredo = await encryptWebhookSecret(admin, n.webhook?.segredo ?? randomBytes(32).toString("hex"));
  if (!token || !segredo || (n.acesso.renovacao && !renovacao))
    throw new ErroDaRede("A cifra desta instalação está indisponível; nada foi gravado.", 422);

  const metadata = {
    ...(existente?.metadata ?? metadataInicialDoCanal()),
    social_platform: n.rede,
    rede_usuario: n.usuario,
  };
  const linha = {
    rede_token_encrypted: token,
    rede_renovacao_encrypted: renovacao,
    rede_token_expira_em: n.acesso.expiraEm?.toISOString() ?? null,
    webhook_secret_encrypted: segredo,
    ...(n.webhook ? { webhook_path_token: n.webhook.caminho } : {}),
    status: "WORKING",
    metadata,
  };

  if (existente) {
    const r = await reactivateChannelSession(
      admin,
      { organizationId: n.organizationId, channelSessionId: existente.id, archivedAt: existente.archived_at },
      // O nome que a empresa deu à conexão fica: reconectar não o apaga.
      existente.display_name ? linha : { ...linha, display_name: n.nome },
      { userId: n.userId, requestId: n.requestId, metadata: { provider: n.rede } },
    );
    if (r.error) throw new ErroDaRede("Não foi possível gravar a conexão. Tente de novo.", 503);
    return existente.id;
  }

  const { data, error } = await admin
    .from("channel_sessions")
    .insert({
      organization_id: n.organizationId,
      provider: n.rede,
      rede_conta_id: n.contaId,
      display_name: n.nome,
      ...(n.webhook ? {} : { webhook_path_token: randomBytes(24).toString("hex") }),
      ...linha,
    })
    .select("id")
    .single();
  if (error?.code === "23505") throw new ErroDaRede(JA_LIGADA, 409);
  if (error || !data) throw new ErroDaRede("Não foi possível gravar a conexão. Tente de novo.", 503);
  return (data as { id: string }).id;
}

/** O TikTok vale um dia e o Instagram, 60: renova com folga, nunca em cima da hora. */
const FOLGA_MS: Record<RedeDireta, number> = {
  instagram: 15 * 24 * 60 * 60 * 1000,
  facebook: 0,
  tiktok: 3 * 60 * 60 * 1000,
  telegram: 0,
};

interface LinhaDeAcesso {
  id: string;
  organization_id: string;
  provider: RedeDireta;
  rede_conta_id: string;
  rede_token_encrypted: string | null;
  rede_renovacao_encrypted: string | null;
  rede_token_expira_em: string | null;
}
const COLUNAS_DO_ACESSO =
  "id, organization_id, provider, rede_conta_id, rede_token_encrypted, rede_renovacao_encrypted, rede_token_expira_em";

/** O acesso pronto para usar. `null` = conta não ligada ou cifra indisponível. */
export async function acessoDaConta(
  admin: SupabaseClient,
  a: { organizationId: string; rede: RedeDireta; contaId: string },
): Promise<{ token: string; sessionId: string } | null> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select(COLUNAS_DO_ACESSO)
    .eq("organization_id", a.organizationId)
    .eq("provider", a.rede)
    .eq("rede_conta_id", a.contaId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error(`rede_acesso_lookup_failed: ${error.code ?? ""}`);
  const linha = data as unknown as LinhaDeAcesso | null;
  if (!linha?.rede_token_encrypted) return null;
  // Só o que já está VENCENDO espera a renovação aqui: o resto é do relógio de hora em hora.
  const expira = linha.rede_token_expira_em ? Date.parse(linha.rede_token_expira_em) : null;
  if (expira !== null && expira - Date.now() < 5 * 60_000) {
    const novo = await renovarLinha(admin, linha);
    if (novo) return { token: novo, sessionId: linha.id };
  }
  const token = await decryptWebhookSecret(admin, linha.rede_token_encrypted);
  return token ? { token, sessionId: linha.id } : null;
}

async function renovarLinha(admin: SupabaseClient, linha: LinhaDeAcesso): Promise<string | null> {
  const atual = linha.rede_token_encrypted
    ? await decryptWebhookSecret(admin, linha.rede_token_encrypted)
    : null;
  let novo: Acesso;
  if (linha.provider === "instagram") {
    if (!atual) return null;
    novo = await renovarInstagram(atual);
  } else if (linha.provider === "tiktok") {
    const [app, renovacao] = await Promise.all([
      appDaRede("tiktok"),
      linha.rede_renovacao_encrypted
        ? decryptWebhookSecret(admin, linha.rede_renovacao_encrypted)
        : Promise.resolve(null),
    ]);
    if (!app || !renovacao) return null;
    novo = await renovarTikTok(app, renovacao);
  } else return atual;

  const token = await encryptWebhookSecret(admin, novo.token);
  const renovacao = novo.renovacao ? await encryptWebhookSecret(admin, novo.renovacao) : null;
  if (!token) return null;
  const { error } = await admin
    .from("channel_sessions")
    .update({
      rede_token_encrypted: token,
      ...(renovacao ? { rede_renovacao_encrypted: renovacao } : {}),
      rede_token_expira_em: novo.expiraEm?.toISOString() ?? null,
    })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id);
  if (error) throw new Error(`rede_renovacao_nao_gravada: ${error.code ?? ""}`);
  return novo.token;
}

/** O relógio: renova quem vence dentro da folga. Uma conta que falha não para as outras. */
export async function renovarAcessos(
  admin: SupabaseClient,
  agora = new Date(),
): Promise<{ renovadas: number; falhas: number }> {
  let renovadas = 0;
  let falhas = 0;
  for (const rede of ["instagram", "tiktok"] as const) {
    const { data, error } = await admin
      .from("channel_sessions")
      .select(COLUNAS_DO_ACESSO)
      .eq("provider", rede)
      .is("archived_at", null)
      .lt("rede_token_expira_em", new Date(agora.getTime() + FOLGA_MS[rede]).toISOString())
      .order("rede_token_expira_em", { ascending: true })
      .limit(100);
    if (error) throw new Error(`rede_renovacao_lookup_failed: ${error.code ?? ""}`);
    for (const linha of (data ?? []) as unknown as LinhaDeAcesso[]) {
      try {
        if (await renovarLinha(admin, linha)) renovadas += 1;
        else falhas += 1;
      } catch (err) {
        falhas += 1;
        // Quem avisa a empresa é o vigia de conexões (`checkHealth`), que lê o acesso vencido.
        logger.warn("[redes] acesso não renovado", {
          rede,
          channel_session_id: linha.id,
          motivo: err instanceof Error ? err.message.slice(0, 160) : "desconhecido",
        });
      }
    }
  }
  return { renovadas, falhas };
}

export function nomeDaConta(rede: RedeDireta, usuario: string | null, nome: string | null): string {
  return usuario ? `${DADOS_DA_REDE[rede].nome} · @${usuario}` : `${DADOS_DA_REDE[rede].nome} · ${nome ?? "conta"}`;
}
