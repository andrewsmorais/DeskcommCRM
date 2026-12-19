"use server";

/**
 * Conectar o BANCO DO CLIENTE para o agente cobrar (0589) — pela tela
 * Configurações › Pagamentos. Asaas, Mercado Pago e InfinitePay (0592).
 *
 * Salvar um banco é também ESCOLHÊ-LO para o agente (`selected_at`): a empresa
 * pode ter mais de um conectado, e o link novo sai do escolhido por último. As
 * cobranças já feitas seguem conferidas no banco delas.
 *
 * Mesmo desenho de `updateAdInsightsConnection.ts`:
 *  - `admin` da organização (é a conta bancária do negócio), MFA quando devido,
 *    e nunca durante suporte temporário;
 *  - a chave é conferida no banco ANTES de gravar, cifrada por
 *    `fn_encrypt_oauth`, e NUNCA volta para a tela (só os 4 últimos caracteres);
 *    sem cifra disponível, recusa — nunca grava em claro;
 *  - vazio no campo da chave = "mantenha a que está".
 *
 * Ao conectar o Asaas (ou trocar a chave), o CRM cadastra sozinho na conta do cliente o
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
import { supportWriteError } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import * as asaas from "@/lib/pagamentos/asaas";
import { avisoNaConta, conferirChaveNoBanco, normalizarCredencial } from "@/lib/pagamentos/bancos";
import { enderecoDoAviso } from "@/lib/pagamentos/conexao";
import { ErroDoBanco } from "@/lib/pagamentos/erro";
import { linkDaPlataforma, MAXIMO_DE_PRODUTOS, PLATAFORMAS_DE_PRODUTO } from "@/lib/pagamentos/links-de-produto";
import { PROVEDORES_DE_PAGAMENTO, type ProvedorDePagamento } from "@/lib/pagamentos/tipos";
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
  banco: z.enum(PROVEDORES_DE_PAGAMENTO).default("asaas"),
  ambiente: z.enum(["sandbox", "production"]),
  /** Vazio = manter a guardada. Obrigatória na primeira conexão. O formato é do banco. */
  chave: z.string().trim().min(2).max(400).optional(),
  /** Teto por cobrança em reais; null = sem teto. */
  teto_reais: z.number().positive().max(1_000_000).nullable(),
  agente_de_recuperacao_id: z.string().uuid().nullable(),
  /** Espera até o agente de recuperação, em horas (0,5 h a 7 dias). */
  espera_horas: z.number().min(0.5).max(168),
});

export type EntradaDaConexaoDePagamento = z.input<typeof entradaSchema>;

async function autorizar() {
  const authUser = await loadAuthUser();
  if (!authUser) return { erro: "unauthenticated" as const };
  if (supportWriteError(authUser.support)) return { erro: "forbidden_role" as const };
  const activeOrg = await resolveActiveOrg(authUser);
  if (!activeOrg) return { erro: "forbidden_tenant" as const };
  // `is_platform_admin` vale para QUALQUER linha de platform_admins, inclusive
  // `support_readonly`: não é papel na organização (auditoria run-5, 16/12/2026).
  // A conta bancária é do admin DELA; o dono (escopo full) entra pelo suporte em
  // modo full, que resolve como admin. Antes, um membro "viewer" com linha de
  // suporte só-leitura trocava o banco que recebe as vendas do agente.
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) return { erro: "forbidden_role" as const };
  if (await mfaEmDivida()) return { erro: "mfa_required" as const };
  return { authUser, orgId: activeOrg.orgId };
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
  const banco: ProvedorDePagamento = dados.banco;
  // Só o Asaas tem sandbox separado; os outros falam sempre com a conta real.
  const ambiente = banco === "asaas" ? dados.ambiente : "production";
  const chave = dados.chave ? normalizarCredencial(banco, dados.chave) : null;
  if (dados.chave && !chave) return { ok: false, error: "validation_failed" };
  const admin = createAdminClient();

  const { data: existente, error: erroDeLeitura } = await admin
    .from("payment_connections")
    .select("id, environment, api_key_encrypted, webhook_path_token, provider_webhook_id")
    .eq("organization_id", orgId)
    .eq("provider", banco)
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
  const precisaDeChave = !atual || atual.environment !== ambiente;
  if (precisaDeChave && !chave) return { ok: false, error: "validation_failed" };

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
    provider: banco,
    environment: ambiente,
    max_amount_cents: dados.teto_reais === null ? null : Math.round(dados.teto_reais * 100),
    recovery_agent_id: dados.agente_de_recuperacao_id,
    recovery_after_minutes: Math.round(dados.espera_horas * 60),
    updated_by: authUser.id,
    // Salvar é escolher este banco para o agente.
    selected_at: new Date().toISOString(),
  };

  let avisoCadastrado = !!atual?.provider_webhook_id;
  // O aviso NOVO cadastrado na conta do Asaas nesta chamada — para desfazer se a
  // gravação abaixo falhar (auditoria run-6, reforço).
  let avisoNovo: { cred: { chave: string; ambiente: typeof ambiente }; id: string } | null = null;

  if (chave) {
    const cred = { chave, ambiente };
    try {
      await conferirChaveNoBanco(banco, cred);
    } catch (err) {
      if (err instanceof ErroDoBanco) {
        if (err.codigo === "chave_recusada") return { ok: false, error: "chave_recusada" };
        if (err.codigo === "sem_permissao") return { ok: false, error: "sem_permissao", detalhe: err.detalhe };
      }
      return { ok: false, error: "banco_indisponivel" };
    }
    const cifrada = await encryptWebhookSecret(admin, chave);
    if (!cifrada) return { ok: false, error: "cifra_indisponivel" };

    // O aviso antigo sai da conta antiga, com a chave antiga (só o Asaas o tem na conta).
    if (avisoNaConta(banco) && atual?.provider_webhook_id) {
      const antiga = await decryptWebhookSecret(admin, atual.api_key_encrypted);
      if (antiga) {
        await asaas.removerAviso({ chave: antiga, ambiente: atual.environment }, atual.provider_webhook_id);
      }
    }

    // O endereço do aviso só troca no Asaas, onde ele mora NA CONTA (e o aviso
    // antigo é removido acima). Mercado Pago e InfinitePay levam o endereço
    // DENTRO de cada link já enviado: trocá-lo fazia todo link pendente avisar um
    // endereço morto (404), e a InfinitePay — que não tem conferência periódica —
    // nunca confirmava o pagamento. Ali o aviso nunca é confiado: o CRM sempre
    // confere no banco com a chave da empresa (auditoria run-6).
    const caminho =
      !avisoNaConta(banco) && atual?.webhook_path_token
        ? atual.webhook_path_token
        : randomBytes(24).toString("hex");
    const tokenDoAviso = randomBytes(32).toString("hex");
    const tokenCifrado = await encryptWebhookSecret(admin, tokenDoAviso);
    if (!tokenCifrado) return { ok: false, error: "cifra_indisponivel" };

    let idDoAviso: string | null = null;
    if (avisoNaConta(banco)) {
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
          codigo: err instanceof ErroDoBanco ? err.codigo : "erro",
          detalhe: err instanceof ErroDoBanco ? err.detalhe : null,
        });
      }
    }
    if (idDoAviso) avisoNovo = { cred, id: idDoAviso };
    // Mercado Pago e InfinitePay levam o aviso dentro de cada link: não há o que cadastrar.
    avisoCadastrado = avisoNaConta(banco) ? !!idDoAviso : true;
    Object.assign(valores, {
      api_key_encrypted: cifrada,
      api_key_last4: chave.slice(-4),
      webhook_path_token: caminho,
      webhook_auth_encrypted: tokenCifrado,
      provider_webhook_id: avisoNaConta(banco) ? idDoAviso : null,
      status: "active",
      status_reason: null,
    });
  }

  const gravacao = atual
    ? admin.from("payment_connections").update(valores).eq("organization_id", orgId).eq("id", atual.id)
    : admin.from("payment_connections").insert(valores);
  const { error } = await gravacao;
  if (error) {
    // A conta do Asaas ficaria com um aviso cujo endereço nunca foi gravado aqui
    // (todo aviso dele daria 404). Desfaz o que esta chamada cadastrou.
    if (avisoNovo) await asaas.removerAviso(avisoNovo.cred, avisoNovo.id).catch(() => undefined);
    return { ok: false, error: "erro_ao_gravar" };
  }

  // Chave trocada (pode ser outra conta): os links pendentes feitos com a chave
  // anterior deixam de ser REAPROVEITADOS pelo agente (auditoria run-6, C1). A
  // conferência e os avisos seguem achando essas cobranças por organização e
  // banco, como antes. Só depois de a gravação dar certo, para uma falha não
  // soltar cobrança nenhuma.
  if (chave && atual) {
    await admin
      .from("payment_charges")
      .update({ connection_id: null })
      .eq("organization_id", orgId)
      .eq("connection_id", atual.id)
      .eq("status", "pending");
  }

  void audit({
    action: "pagamento.conexao_salva",
    organizationId: orgId,
    actorUserId: authUser.id,
    metadata: {
      provider: banco,
      environment: ambiente,
      chave_trocada: !!chave,
      aviso_cadastrado: avisoCadastrado,
      teto_cents: valores.max_amount_cents,
      agente_de_recuperacao: dados.agente_de_recuperacao_id,
    },
  });
  revalidatePath("/app/settings/pagamentos");
  return { ok: true, avisoCadastrado };
}

export async function desconectarBancoDePagamento(
  bancoBruto: unknown = "asaas",
): Promise<ResultadoDaConexaoDePagamento> {
  const lido = z.enum(PROVEDORES_DE_PAGAMENTO).safeParse(bancoBruto);
  if (!lido.success) return { ok: false, error: "validation_failed" };
  const banco = lido.data;
  const a = await autorizar();
  if ("erro" in a) return { ok: false, error: a.erro! };
  const { authUser, orgId } = a;
  const admin = createAdminClient();

  const { data } = await admin
    .from("payment_connections")
    .select("id, environment, api_key_encrypted, provider_webhook_id")
    .eq("organization_id", orgId)
    .eq("provider", banco)
    .maybeSingle();
  const atual = data as {
    id: string;
    environment: "sandbox" | "production";
    api_key_encrypted: string;
    provider_webhook_id: string | null;
  } | null;
  if (!atual) return { ok: true, avisoCadastrado: false };

  if (avisoNaConta(banco) && atual.provider_webhook_id) {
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
    metadata: { provider: banco },
  });
  revalidatePath("/app/settings/pagamentos");
  return { ok: true, avisoCadastrado: false };
}

// ---------------------------------------------------------------- links de produto (0592)

export type ResultadoDoLinkDeProduto =
  | { ok: true }
  | {
      ok: false;
      error:
        | "validation_failed"
        | "link_de_outra_plataforma"
        | "limite_de_produtos"
        | "link_repetido"
        | "unauthenticated"
        | "forbidden_tenant"
        | "forbidden_role"
        | "mfa_required"
        | "erro_ao_gravar";
    };

const linkDeProdutoSchema = z.object({
  plataforma: z.enum(PLATAFORMAS_DE_PRODUTO),
  nome: z.string().trim().min(2).max(120),
  preco_reais: z.number().positive().max(1_000_000),
  link: z.string().trim().min(10).max(500),
});

/** Cadastra o link de checkout de um produto (Kiwify, Cakto, Hotmart, Kirvano). */
export async function salvarLinkDeProduto(
  input: z.input<typeof linkDeProdutoSchema>,
): Promise<ResultadoDoLinkDeProduto> {
  const parsed = linkDeProdutoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "validation_failed" };
  const a = await autorizar();
  if ("erro" in a) return { ok: false, error: a.erro! };
  const { authUser, orgId } = a;
  const dados = parsed.data;
  // O link tem de ser do checkout da plataforma escolhida: o agente vai mandá-lo
  // ao cliente, e um link de outro domínio seria a porta para um golpe.
  const link = linkDaPlataforma(dados.plataforma, dados.link);
  if (!link) return { ok: false, error: "link_de_outra_plataforma" };

  const admin = createAdminClient();
  const { count, error: erroDaContagem } = await admin
    .from("payment_product_links")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId);
  if (erroDaContagem) return { ok: false, error: "erro_ao_gravar" };
  if ((count ?? 0) >= MAXIMO_DE_PRODUTOS) return { ok: false, error: "limite_de_produtos" };

  const precoCents = Math.round(dados.preco_reais * 100);
  const { data: criado, error } = await admin
    .from("payment_product_links")
    .insert({
      organization_id: orgId,
      platform: dados.plataforma,
      name: dados.nome,
      price_cents: precoCents,
      checkout_url: link,
      created_by: authUser.id,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.code === "23505" ? "link_repetido" : "erro_ao_gravar" };
  const produtoId = (criado as { id: string }).id;

  void audit({
    action: "pagamento.link_de_produto_salvo",
    organizationId: orgId,
    actorUserId: authUser.id,
    resourceType: "payment_product_link",
    resourceId: produtoId,
    metadata: { plataforma: dados.plataforma, price_cents: precoCents },
  });
  revalidatePath("/app/settings/pagamentos");
  return { ok: true };
}

/** Remove um link de produto da organização. */
export async function removerLinkDeProduto(idBruto: unknown): Promise<ResultadoDoLinkDeProduto> {
  const lido = z.string().uuid().safeParse(idBruto);
  if (!lido.success) return { ok: false, error: "validation_failed" };
  const produtoId = lido.data;
  const a = await autorizar();
  if ("erro" in a) return { ok: false, error: a.erro! };
  const { authUser, orgId } = a;

  const { data, error } = await createAdminClient()
    .from("payment_product_links")
    .delete()
    .eq("organization_id", orgId)
    .eq("id", produtoId)
    .select("id, platform");
  if (error) return { ok: false, error: "erro_ao_gravar" };
  if (!data || data.length === 0) return { ok: true };

  void audit({
    action: "pagamento.link_de_produto_removido",
    organizationId: orgId,
    actorUserId: authUser.id,
    resourceType: "payment_product_link",
    resourceId: produtoId,
    metadata: { plataforma: (data[0] as { platform: string }).platform },
  });
  revalidatePath("/app/settings/pagamentos");
  return { ok: true };
}
