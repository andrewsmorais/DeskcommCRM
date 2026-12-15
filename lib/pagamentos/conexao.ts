/**
 * A conexão de pagamento da organização (`payment_connections`, 0589) — leitura
 * SÓ pelo service role, sempre filtrando a organização (a tabela não tem policy:
 * o browser não a alcança). A chave só é decifrada aqui, no servidor, na hora
 * de falar com o banco, e nunca volta para a tela.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import type { AmbienteDePagamento, CredencialDoBanco, ProvedorDePagamento } from "./tipos";

/** O que a tela e os fluxos podem saber da conexão — sem segredo nenhum. */
export interface ConexaoDePagamento {
  id: string;
  organizationId: string;
  provedor: ProvedorDePagamento;
  ambiente: AmbienteDePagamento;
  final: string | null;
  estado: "active" | "error";
  motivo: string | null;
  tetoCents: number | null;
  agenteDeRecuperacaoId: string | null;
  esperaMinutos: number;
  avisoCadastrado: boolean;
}

const COLUNAS =
  "id, organization_id, provider, environment, api_key_last4, status, status_reason, max_amount_cents, recovery_agent_id, recovery_after_minutes, provider_webhook_id";

type Linha = {
  id: string;
  organization_id: string;
  provider: ProvedorDePagamento;
  environment: AmbienteDePagamento;
  api_key_last4: string | null;
  status: "active" | "error";
  status_reason: string | null;
  max_amount_cents: number | string | null;
  recovery_agent_id: string | null;
  recovery_after_minutes: number;
  provider_webhook_id: string | null;
};

function paraConexao(l: Linha): ConexaoDePagamento {
  return {
    id: l.id,
    organizationId: l.organization_id,
    provedor: l.provider,
    ambiente: l.environment,
    final: l.api_key_last4,
    estado: l.status,
    motivo: l.status_reason,
    tetoCents: l.max_amount_cents === null ? null : Number(l.max_amount_cents),
    agenteDeRecuperacaoId: l.recovery_agent_id,
    esperaMinutos: l.recovery_after_minutes,
    avisoCadastrado: !!l.provider_webhook_id,
  };
}

export class LeituraDaConexaoFalhou extends Error {
  constructor() {
    super("leitura_da_conexao_falhou");
  }
}

/** A conexão da organização com o banco, ou null. Erro de leitura LANÇA. */
export async function conexaoDaOrganizacao(
  admin: SupabaseClient,
  organizationId: string,
  provedor: ProvedorDePagamento = "asaas",
): Promise<ConexaoDePagamento | null> {
  const { data, error } = await admin
    .from("payment_connections")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .eq("provider", provedor)
    .maybeSingle();
  if (error) throw new LeituraDaConexaoFalhou();
  return data ? paraConexao(data as Linha) : null;
}

/** A conexão dona do endereço do aviso. O token do caminho é a fonte confiável da organização. */
export async function conexaoPeloToken(
  admin: SupabaseClient,
  token: string,
): Promise<ConexaoDePagamento | null> {
  if (!/^[a-f0-9]{32,96}$/.test(token)) return null;
  const { data, error } = await admin
    .from("payment_connections")
    .select(COLUNAS)
    .eq("webhook_path_token", token)
    .maybeSingle();
  if (error) throw new LeituraDaConexaoFalhou();
  return data ? paraConexao(data as Linha) : null;
}

/** Decifra a chave da API. null = não consegui (cifra ausente ou linha sumiu). */
export async function credencialDaConexao(
  admin: SupabaseClient,
  conexao: Pick<ConexaoDePagamento, "id" | "organizationId" | "ambiente">,
): Promise<CredencialDoBanco | null> {
  const { data, error } = await admin
    .from("payment_connections")
    .select("api_key_encrypted")
    .eq("organization_id", conexao.organizationId)
    .eq("id", conexao.id)
    .maybeSingle();
  if (error || !data) return null;
  const cifrada = (data as { api_key_encrypted: string | null }).api_key_encrypted;
  if (!cifrada) return null;
  const chave = await decryptWebhookSecret(admin, cifrada);
  return chave ? { chave, ambiente: conexao.ambiente } : null;
}

/** O token que o banco manda no cabeçalho do aviso, decifrado. */
export async function tokenDoAviso(
  admin: SupabaseClient,
  conexao: Pick<ConexaoDePagamento, "id" | "organizationId">,
): Promise<string | null> {
  const { data, error } = await admin
    .from("payment_connections")
    .select("webhook_auth_encrypted")
    .eq("organization_id", conexao.organizationId)
    .eq("id", conexao.id)
    .maybeSingle();
  if (error || !data) return null;
  const cifrado = (data as { webhook_auth_encrypted: string | null }).webhook_auth_encrypted;
  return cifrado ? decryptWebhookSecret(admin, cifrado) : null;
}

/** Marca a conexão com problema (chave recusada, sem permissão) para a tela mostrar. */
export async function marcarConexaoComProblema(
  admin: SupabaseClient,
  conexao: Pick<ConexaoDePagamento, "id" | "organizationId">,
  motivo: string,
): Promise<void> {
  await admin
    .from("payment_connections")
    .update({ status: "error", status_reason: motivo.slice(0, 300) })
    .eq("organization_id", conexao.organizationId)
    .eq("id", conexao.id);
}
