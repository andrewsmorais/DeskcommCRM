"use server";

/**
 * Conectar o BANCO DO CLIENTE para o agente cobrar (0589) — pela tela
 * Configurações › Pagamentos. Asaas primeiro.
 *
 * Mesmo desenho de `updateAdInsightsConnection.ts`:
 *  - `admin` da organização (é a conta bancária do negócio), MFA quando devido,
 *    e nunca durante suporte temporário;
 *  - a chave é conferida no banco ANTES de gravar, cifrada por
 *    `fn_encrypt_oauth`, e NUNCA volta para a tela (só os 4 últimos caracteres);
 *    sem cifra disponível, recusa — nunca grava em claro;
 *  - vazio no campo da chave = "mantenha a que está".
 *
 * Ao conectar (ou trocar a chave), o CRM cadastra sozinho na conta do cliente o
 * aviso de pagamento, com um token aleatório que o banco devolve no cabeçalho
 * de todo aviso. Se o banco recusar o cadastro do aviso (endereço local, sem
 * permissão), a conexão é gravada assim mesmo: a conferência a cada 15 minutos
 * cobre, e a tela diz que o aviso não foi cadastrado.
 */
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { loadAuthUser, mfaEmDivida, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { supportWriteError } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import * as asaas from "@/lib/pagamentos/asaas";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret, decryptWebhookSecret } from "@/lib/webhooks/secrets";

export type ResultadoDaConexaoDePagamento =
  | { ok: true; avisoCadastrado: boolean }
  | {
      ok: false;
      error:
        | "validation_failed"
        | "unauthenticated"
        | "forbidden_tenant"
        | "forbidden_role"
        | "mfa_required"
        | "cifra_indisponivel"
        | "chave_recusada"
        | "sem_permissao"
        | "banco_indisponivel"
        | "agente_invalido"
        | "erro_ao_gravar";
      detalhe?: string | null;
    };

const entradaSchema = z.object({
  ambiente: z.enum(["sandbox", "production"]),
  /** Vazio = manter a guardada. Obrigatória na primeira conexão. */
  chave: z.string().trim().min(20).max(400).optional(),
  /** Teto por cobrança em reais; null = sem teto. */
  teto_reais: z.number().positive().max(1_000_000).nullable(),
  agente_de_recuperacao_id: z.string().uuid().nullable(),
  /** Espera até o agente de recuperação, em horas (0,5 h a 7 dias). */
  espera_horas: z.number().min(0.5).max(168),
});

export type EntradaDaConexaoDePagamento = z.infer<typeof entradaSchema>;

async function autorizar() {
  const authUser = await loadAuthUser();
  if (!authUser) return { erro: "unauthenticated" as const };
  if (supportWriteError(authUser.support)) return { erro: "forbidden_role" as const };
  const activeOrg = await resolveActiveOrg(authUser);
  if (!activeOrg) return { erro: "forbidden_tenant" as const };
  if (!authUser.is_platform_admin && ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    return { erro: "forbidden_role" as const };
  }
  if (await mfaEmDivida()) return { erro: "mfa_required" as const };
  return { authUser, orgId: activeOrg.orgId };
}

function enderecoDoAviso(token: string): string {
  return `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/api/v1/webhooks/pagamentos/${token}`;
}

export async function salvarConexaoDePagamento(
  input: EntradaDaConexaoDePagamento,
): Promise<ResultadoDaConexaoDePagamento> {
  const parsed = entradaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "validation_failed" };
  const a = await autorizar();
  if ("erro" in a) return { ok: false, error: a.erro! };
  const { authUser, orgId } = a;
  const dados = parsed.data;
  const admin = createAdminClient();

  const { data: existente, error: erroDeLeitura } = await admin
    .from("payment_connections")
    .select("id, environment, api_key_encrypted, webhook_path_token, provider_webhook_id")
    .eq("organization_id", orgId)
    .eq("provider", "asaas")
    .maybeSingle();
  if (erroDeLeitura) return { ok: false, error: "erro_ao_gravar" };
  const atual = existente as {
    id: string;
    environment: "sandbox" | "production";
    api_key_encrypted: string;
    webhook_path_token: string;
    provider_webhook_id: string | null;
  } | null;

  // Trocar o ambiente pede a chave do outro ambiente: a guardada não vale lá.
  const precisaDeChave = !atual || atual.environment !== dados.ambiente;
  if (precisaDeChave && !dados.chave) return { ok: false, error: "validation_failed" };

  if (dados.agente_de_recuperacao_id) {
    const { data: agente } = await admin
      .from("ai_agents")
      .select("id")
      .eq("organization_id", orgId)
      .eq("id", dados.agente_de_recuperacao_id)
      .is("archived_at", null)
      .maybeSingle();
    if (!agente) return { ok: false, error: "agente_invalido" };
  }

  const valores: Record<string, unknown> = {
    organization_id: orgId,
    provider: "asaas",
    environment: dados.ambiente,
    max_amount_cents: dados.teto_reais === null ? null : Math.round(dados.teto_reais * 100),
    recovery_agent_id: dados.agente_de_recuperacao_id,
    recovery_after_minutes: Math.round(dados.espera_horas * 60),
    updated_by: authUser.id,
  };

  let avisoCadastrado = !!atual?.provider_webhook_id;

  if (dados.chave) {
    const cred = { chave: dados.chave, ambiente: dados.ambiente };
    try {
      await asaas.conferirChave(cred);
    } catch (err) {
      if (err instanceof asaas.ErroDoAsaas) {
        if (err.codigo === "chave_recusada") return { ok: false, error: "chave_recusada" };
        if (err.codigo === "sem_permissao") return { ok: false, error: "sem_permissao", detalhe: err.detalhe };
      }
      return { ok: false, error: "banco_indisponivel" };
    }
    const cifrada = await encryptWebhookSecret(admin, dados.chave);
    if (!cifrada) return { ok: false, error: "cifra_indisponivel" };

    // O aviso antigo sai da conta antiga, com a chave antiga.
    if (atual?.provider_webhook_id) {
      const antiga = await decryptWebhookSecret(admin, atual.api_key_encrypted);
      if (antiga) {
        await asaas.removerAviso({ chave: antiga, ambiente: atual.environment }, atual.provider_webhook_id);
      }
    }

    const caminho = randomBytes(24).toString("hex");
    const tokenDoAviso = randomBytes(32).toString("hex");
    const tokenCifrado = await encryptWebhookSecret(admin, tokenDoAviso);
    if (!tokenCifrado) return { ok: false, error: "cifra_indisponivel" };

    let idDoAviso: string | null = null;
    try {
      idDoAviso = await asaas.cadastrarAviso(cred, {
        url: enderecoDoAviso(caminho),
        tokenDoAviso,
        email: authUser.email,
        nome: "Cobrancas do agente (CRM)",
      });
    } catch (err) {
      logger.warn("[pagamentos] aviso não cadastrado no banco", {
        organizationId: orgId,
        codigo: err instanceof asaas.ErroDoAsaas ? err.codigo : "erro",
        detalhe: err instanceof asaas.ErroDoAsaas ? err.detalhe : null,
      });
    }
    avisoCadastrado = !!idDoAviso;
    Object.assign(valores, {
      api_key_encrypted: cifrada,
      api_key_last4: dados.chave.slice(-4),
      webhook_path_token: caminho,
      webhook_auth_encrypted: tokenCifrado,
      provider_webhook_id: idDoAviso,
      status: "active",
      status_reason: null,
    });
  }

  const gravacao = atual
    ? admin.from("payment_connections").update(valores).eq("organization_id", orgId).eq("id", atual.id)
    : admin.from("payment_connections").insert(valores);
  const { error } = await gravacao;
  if (error) return { ok: false, error: "erro_ao_gravar" };

  void audit({
    action: "pagamento.conexao_salva",
    organizationId: orgId,
    actorUserId: authUser.id,
    metadata: {
      provider: "asaas",
      environment: dados.ambiente,
      chave_trocada: !!dados.chave,
      aviso_cadastrado: avisoCadastrado,
      teto_cents: valores.max_amount_cents,
      agente_de_recuperacao: dados.agente_de_recuperacao_id,
    },
  });
  revalidatePath("/app/settings/pagamentos");
  return { ok: true, avisoCadastrado };
}

export async function desconectarBancoDePagamento(): Promise<ResultadoDaConexaoDePagamento> {
  const a = await autorizar();
  if ("erro" in a) return { ok: false, error: a.erro! };
  const { authUser, orgId } = a;
  const admin = createAdminClient();

  const { data } = await admin
    .from("payment_connections")
    .select("id, environment, api_key_encrypted, provider_webhook_id")
    .eq("organization_id", orgId)
    .eq("provider", "asaas")
    .maybeSingle();
  const atual = data as {
    id: string;
    environment: "sandbox" | "production";
    api_key_encrypted: string;
    provider_webhook_id: string | null;
  } | null;
  if (!atual) return { ok: true, avisoCadastrado: false };

  if (atual.provider_webhook_id) {
    const chave = await decryptWebhookSecret(admin, atual.api_key_encrypted);
    if (chave) await asaas.removerAviso({ chave, ambiente: atual.environment }, atual.provider_webhook_id);
  }
  // As cobranças ficam (histórico do que foi cobrado e recebido); a FK vira null.
  const { error } = await admin
    .from("payment_connections")
    .delete()
    .eq("organization_id", orgId)
    .eq("id", atual.id);
  if (error) return { ok: false, error: "erro_ao_gravar" };

  void audit({
    action: "pagamento.conexao_removida",
    organizationId: orgId,
    actorUserId: authUser.id,
    metadata: { provider: "asaas" },
  });
  revalidatePath("/app/settings/pagamentos");
  return { ok: true, avisoCadastrado: false };
}
