/**
 * GET  /api/v1/admin/tenants/[id]/plano — o plano da organização e os limites em vigor
 * POST /api/v1/admin/tenants/[id]/plano — ATIVA O ESCALA com os números da proposta
 * PATCH /api/v1/admin/tenants/[id]/plano — liga e desliga os EXTRAS cobrados à parte
 *
 * Desde 19/11/2026 o Escala se contrata pelo checkout, como os outros planos.
 * Este POST ficou para a PROPOSTA: o cliente que precisa de mais do que o
 * pacote do Escala conversa com o dono da plataforma, fecha a proposta e o
 * dono ativa aqui. Grava a assinatura única da organização
 * (`subscriptions`, único por organization_id) com `plan_type = 'escala'`, o
 * período, o valor mensal combinado (para o MRR) e os números da proposta
 * (`limites_personalizados`, migration 0492 — nunca abaixo do pacote base).
 *
 * Só super-admin (requirePlatformAdmin, com MFA quando a política exige).
 * Recusa por cima de uma assinatura do Asaas em vigor sem confirmação
 * explícita: o Asaas continuaria cobrando o plano antigo.
 */
import { type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { requirePlatformAdmin, requirePlatformAdminParaEscrita } from "@/lib/auth/requirePlatformAdmin";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import {
  apagarCobranca,
  clienteDaOrganizacao,
  criarAssinaturaMensal,
  deleteSubscription,
  linkDaPrimeiraFatura,
} from "@/lib/asaas";
import { getOrganizationBilling } from "@/lib/billing";
import {
  LISTA_DE_EXTRAS,
  extrasLidos,
  limitesEfetivos,
  type ExtraCobradoAParte,
} from "@/lib/billing/catalogo";

export const dynamic = "force-dynamic";

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Plano sob medida (0579): de 1 a 1000 em cada número, inclusive abaixo do
// pacote do Escala — o preço é o que o dono combinou.
const numero = z.number().int().min(1).max(1000);
const DATA = /^\d{4}-\d{2}-\d{2}$/;
/** Dias de acesso depois do vencimento da fatura, enquanto o pagamento compensa. */
const FOLGA_DIAS = 5;

const bodySchema = z
  .object({
    /** Até quando vale, quando NÃO é cobrado pelo Asaas (renovação manual). */
    ate: z.string().regex(DATA, "Data no formato AAAA-MM-DD").optional(),
    /** Valor mensal combinado, em centavos — alimenta o MRR e, com Asaas, a cobrança. */
    valor_mensal_cents: z.number().int().min(0).max(100_000_000),
    limites: z.object({
      whatsapp: numero,
      agentes_ia: numero,
      chatbots: numero,
      pipelines: numero,
      usuarios: numero,
    }),
    /** Cobrar todo mês pelo Asaas, com o valor combinado (recorrência mensal). */
    cobrar_no_asaas: z.boolean().optional(),
    /** Vencimento da primeira fatura no Asaas. */
    primeiro_vencimento: z.string().regex(DATA, "Data no formato AAAA-MM-DD").optional(),
    /** CPF ou CNPJ, só quando a empresa ainda não é cliente no Asaas. */
    cpf_cnpj: z.string().trim().max(20).optional(),
    /** Confirma substituir uma assinatura do Asaas ainda em vigor. */
    substituir_assinatura_asaas: z.boolean().optional(),
  })
  .superRefine((b, ctx) => {
    if (b.cobrar_no_asaas) {
      if (!b.primeiro_vencimento)
        ctx.addIssue({ code: "custom", path: ["primeiro_vencimento"], message: "Escolha o primeiro vencimento." });
      if (b.valor_mensal_cents < 500)
        ctx.addIssue({ code: "custom", path: ["valor_mensal_cents"], message: "O Asaas cobra a partir de R$ 5,00." });
    } else if (!b.ate) {
      ctx.addIssue({ code: "custom", path: ["ate"], message: "Escolha até quando o plano vale." });
    }
  });

/** Contato de quem comprou: o primeiro administrador da empresa. */
async function contatoDaOrganizacao(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
): Promise<{ email: string | null; nome: string | null; telefone: string | null }> {
  const { data: membro } = await admin
    .from("user_organizations")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("role", "admin")
    .is("revoked_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!membro?.user_id) return { email: null, nome: null, telefone: null };
  const { data } = await admin.auth.admin.getUserById(membro.user_id as string);
  const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    email: data?.user?.email ?? null,
    nome: texto(meta.full_name) ?? texto(meta.name),
    telefone: texto(meta.phone),
  };
}

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const requestId = randomUUID();
  const { id } = await ctx.params;
  if (!UUID_RX.test(id)) return fail("invalid_request", "id inválido.", 400, { requestId });
  try {
    await requirePlatformAdmin();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }
  const admin = createAdminClient();
  const [leitura, { data: assinatura, error }] = await Promise.all([
    getOrganizationBilling(id),
    admin
      .from("subscriptions")
      .select(
        "plan_type, status, current_period_end, asaas_subscription_id, contracted_amount_cents, limites_personalizados, extras",
      )
      .eq("organization_id", id)
      .maybeSingle(),
  ]);
  if (error || !leitura.ok)
    return fail("billing_unavailable", "Não foi possível ler o plano.", 503, { requestId });
  return ok(
    {
      assinatura: assinatura
        ? {
            plano: assinatura.plan_type,
            status: assinatura.status,
            ate: assinatura.current_period_end,
            no_asaas: Boolean(assinatura.asaas_subscription_id),
            valor_mensal_cents: assinatura.contracted_amount_cents,
            extras: extrasLidos(assinatura.extras),
          }
        : null,
      ativo: leitura.billing?.is_active ?? false,
      limites: leitura.billing?.limits ?? null,
      pacote_base_escala: limitesEfetivos("escala", null),
    },
    { requestId },
  );
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const supportDenied = await requireSupportWrite(id);
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  if (!UUID_RX.test(id)) return fail("invalid_request", "id inválido.", 400, { requestId });
  let adminCtx: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    adminCtx = await requirePlatformAdminParaEscrita();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", "Confira os números da proposta.", 422, {
      requestId,
      details: parsed.error.flatten(),
    });
  }
  const body = parsed.data;
  const cobrarNoAsaas = body.cobrar_no_asaas === true;
  // Com o Asaas, o acesso vai até o vencimento da 1ª fatura mais a folga; cada
  // pagamento confirmado estende o período (aviso do Asaas na página de vendas).
  const fim = cobrarNoAsaas
    ? new Date(new Date(`${body.primeiro_vencimento}T23:59:59-03:00`).getTime() + FOLGA_DIAS * 86_400_000)
    : new Date(`${body.ate}T23:59:59-03:00`);
  if (Number.isNaN(fim.getTime()) || fim.getTime() <= Date.now()) {
    return fail("validation_failed", "A data precisa ser no futuro.", 422, { requestId });
  }
  if (cobrarNoAsaas && body.primeiro_vencimento! < new Date().toISOString().slice(0, 10)) {
    return fail("validation_failed", "O primeiro vencimento não pode ser no passado.", 422, { requestId });
  }

  const admin = createAdminClient();
  const [{ data: org }, { data: plano }, { data: atual, error: erroAtual }] = await Promise.all([
    admin.from("organizations").select("id, slug, display_name, legal_name").eq("id", id).maybeSingle(),
    admin.from("plans").select("id").eq("slug", "escala").maybeSingle(),
    admin
      .from("subscriptions")
      .select(
        "id, plan_type, status, canceled_at, asaas_subscription_id, current_period_end, troca_tipo, troca_pagamento_id, updated_at",
      )
      .eq("organization_id", id)
      .maybeSingle(),
  ]);
  if (!org) return fail("not_found", "Organização não encontrada.", 404, { requestId });
  if (!plano)
    return fail("internal_error", "O plano Escala não está no catálogo.", 500, { requestId });
  if (erroAtual)
    return fail("internal_error", "Não foi possível ler a assinatura.", 500, { requestId });

  // Qualquer recorrência viva no Asaas — inclusive a de um Escala comprado no
  // checkout, que desde 19/11 é o caso comum — continuaria cobrando junto da
  // proposta. Só substitui com confirmação, e aí a recorrência é cancelada lá.
  //
  // "Viva" é a recorrência que NINGUÉM cancelou — e não uma lista de situações.
  // Até a auditoria de 09/12/2026 a conta era `status in (active, trialing,
  // past_due)`, e duas situações escapavam com a recorrência acesa no Asaas:
  // `pending` (o checkout criou a recorrência e a 1ª fatura ainda não foi paga)
  // e `suspended` (estorno/chargeback, que não apaga a recorrência). Nas duas, a
  // proposta entrava sem aviso, a recorrência antiga NÃO era cancelada e a linha
  // passava a apontar para outra — o cliente seguia cobrado por uma recorrência
  // que o webhook não casa mais com nada. Quem marca o fim de verdade é
  // `canceled_at`: o cancelamento pelo CRM e o SUBSCRIPTION_DELETED gravam ali.
  const asaasEmVigor = Boolean(atual?.asaas_subscription_id) && !atual?.canceled_at;
  if (asaasEmVigor && !body.substituir_assinatura_asaas) {
    return fail(
      "state_conflict",
      "Esta organização tem uma assinatura em vigor no Asaas. Cancele a cobrança lá antes, ou confirme a substituição — senão o Asaas continua cobrando o plano antigo.",
      409,
      { requestId, details: { plano_atual: atual?.plan_type } },
    );
  }

  // ── A vez desta proposta (auditoria de 11/12/2026) ────────────────────────
  // Duas propostas para a mesma empresa ao mesmo tempo (duas abas, clique
  // duplo) liam a MESMA linha, criavam cada uma a sua recorrência no Asaas e
  // gravavam por cima uma da outra: a recorrência da que perdia ficava viva no
  // Asaas, cobrando, sem nenhuma linha apontando para ela. Agora a proposta
  // reivindica a linha ANTES de falar com o Asaas, trocando o `updated_at` que
  // ela leu por um novo — só uma das duas consegue; a outra recebe 409 sem ter
  // criado nada. Sem linha ainda, quem decide é a chave única da gravação final.
  const reivindicacao = new Date().toISOString();
  if (atual) {
    let pedido = admin.from("subscriptions").update({ updated_at: reivindicacao }).eq("organization_id", id);
    pedido = atual.updated_at ? pedido.eq("updated_at", atual.updated_at) : pedido.is("updated_at", null);
    const { data: reivindicada, error: erroDaVez } = await pedido.select("id");
    if (erroDaVez)
      return fail("internal_error", "Não foi possível ler a assinatura.", 500, { requestId });
    if (!reivindicada || reivindicada.length === 0) return outraPropostaEmAndamento(requestId);
  }

  // ── Cobrança no Asaas: a recorrência NOVA nasce antes de a antiga sair ────
  // Assim uma falha no meio nunca deixa a empresa sem cobrança nenhuma: se a
  // nova não nasce, nada muda; se a antiga não sai, a nova é desfeita.
  let novaAssinatura: string | null = null;
  let clienteAsaas: string | null = null;
  if (cobrarNoAsaas) {
    try {
      const { data: salvo } = await admin
        .from("asaas_customers")
        .select("asaas_customer_id")
        .eq("organization_id", id)
        .maybeSingle();
      const contato = await contatoDaOrganizacao(admin, id);
      clienteAsaas =
        (salvo?.asaas_customer_id as string | undefined) ??
        (await clienteDaOrganizacao({
          organizationId: id,
          nome: String(org.legal_name || org.display_name || org.slug),
          email: contato.email,
          cpfCnpj: body.cpf_cnpj ?? null,
          telefone: contato.telefone,
        }));
      if (!salvo?.asaas_customer_id) {
        await admin
          .from("asaas_customers")
          .insert({ organization_id: id, asaas_customer_id: clienteAsaas, name: contato.nome, email: contato.email });
      }
      novaAssinatura = await criarAssinaturaMensal({
        cliente: clienteAsaas,
        valorCents: body.valor_mensal_cents,
        primeiroVencimento: body.primeiro_vencimento!,
        descricao: `Plano sob medida — ${String(org.display_name || org.slug)}`,
        organizationId: id,
      });
    } catch (erro) {
      const semDocumento = erro instanceof Error && erro.message === "asaas_cpf_cnpj_required";
      return fail(
        semDocumento ? "validation_failed" : "upstream_unavailable",
        semDocumento
          ? "Esta empresa ainda não é cliente no Asaas: informe o CPF ou CNPJ para criar a cobrança."
          : "Não foi possível criar a cobrança no Asaas. Nada foi mudado; tente de novo.",
        semDocumento ? 422 : 503,
        { requestId, details: semDocumento ? { campo: "cpf_cnpj" } : undefined },
      );
    }
  }

  if (asaasEmVigor && atual?.asaas_subscription_id) {
    try {
      await deleteSubscription(atual.asaas_subscription_id);
    } catch {
      if (novaAssinatura) await deleteSubscription(novaAssinatura).catch(() => undefined);
      return fail(
        "upstream_unavailable",
        "Não foi possível cancelar a recorrência no Asaas. Nada foi mudado; tente de novo ou cancele por lá antes.",
        503,
        { requestId },
      );
    }
  }
  // Subida pendente: a cobrança da diferença não pode ficar pagável sem troca.
  if (atual?.troca_tipo === "upgrade" && atual.troca_pagamento_id) {
    await apagarCobranca(atual.troca_pagamento_id).catch(() => undefined);
  }

  const agora = new Date().toISOString();
  const linha = {
    organization_id: id,
    plan_id: plano.id,
    plan_type: "escala",
    status: "active",
    billing_cycle: "monthly",
    seats: body.limites.usuarios,
    current_period_start: agora,
    current_period_end: fim.toISOString(),
    canceled_at: null,
    // Sem Asaas, desliga a linha da recorrência antiga (um aviso dela não
    // reescreve mais a linha). Com Asaas, liga à recorrência NOVA: é pelo id
    // dela que o aviso de pagamento estende o período a cada mês.
    asaas_subscription_id: novaAssinatura,
    ...(clienteAsaas ? { asaas_customer_id: clienteAsaas } : {}),
    contracted_amount_cents: body.valor_mensal_cents,
    contracted_currency: "BRL",
    contracted_at: agora,
    price_source: "manual",
    limites_personalizados: body.limites,
    // A proposta substitui qualquer troca pedida antes (uma descida agendada
    // derrubaria o Escala na data, e a cron apagaria os números combinados).
    troca_plano: null,
    troca_tipo: null,
    troca_efetiva_em: null,
    troca_pagamento_id: null,
    troca_valor_cents: null,
    troca_link: null,
    troca_pedida_em: null,
    updated_at: agora,
  };
  // Com linha, a vez já é desta proposta: grava sobre a linha da organização.
  // Sem linha, cria — e se outra proposta criou primeiro (23505), esta perde:
  // desfaz a recorrência que criou e devolve 409, como na reivindicação acima.
  const { error } = atual
    ? await admin.from("subscriptions").update(linha).eq("organization_id", id)
    : await admin.from("subscriptions").insert(linha);
  if (error) {
    if (novaAssinatura) await deleteSubscription(novaAssinatura).catch(() => undefined);
    if (!atual && (error as { code?: string }).code === "23505") return outraPropostaEmAndamento(requestId);
    return fail("internal_error", "Não foi possível ativar o plano sob medida.", 500, { requestId });
  }
  const linkDaFatura = novaAssinatura ? await linkDaPrimeiraFatura(novaAssinatura).catch(() => null) : null;

  void audit({
    action: "billing.escala_ativado",
    actorUserId: adminCtx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: id,
    resourceType: "subscription",
    resourceId: id,
    requestId,
    metadata: {
      plano_anterior: atual?.plan_type ?? null,
      ate: fim.toISOString(),
      valor_mensal_cents: body.valor_mensal_cents,
      limites: body.limites,
      substituiu_asaas: Boolean(asaasEmVigor),
      cobranca: cobrarNoAsaas ? "asaas_mensal" : "manual",
      primeiro_vencimento: body.primeiro_vencimento ?? null,
    },
  });

  return ok(
    {
      organization_id: id,
      plano: "escala",
      ate: fim.toISOString(),
      limites: body.limites,
      cobranca: cobrarNoAsaas ? "asaas_mensal" : "manual",
      link_da_fatura: linkDaFatura,
    },
    { requestId },
  );
}

const extrasSchema = z
  .object({
    extras: z
      .array(z.enum(LISTA_DE_EXTRAS as [ExtraCobradoAParte, ...ExtraCobradoAParte[]]))
      .max(LISTA_DE_EXTRAS.length),
  })
  .strict();

/**
 * Liga e desliga os extras cobrados à parte (prospecção, ligações, nota de voz).
 * Grava a lista INTEIRA (o que não vier, desliga). Só super-admin, e só numa
 * organização que já tem assinatura: extra sem plano não tem o que acompanhar.
 */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const supportDenied = await requireSupportWrite(id);
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  if (!UUID_RX.test(id)) return fail("invalid_request", "id inválido.", 400, { requestId });
  let adminCtx: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    adminCtx = await requirePlatformAdminParaEscrita();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }
  const parsed = extrasSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return fail("validation_failed", "Escolha os extras da lista.", 422, { requestId });
  const extras = [...new Set(parsed.data.extras)];

  const admin = createAdminClient();
  const { data: atual, error: erroAtual } = await admin
    .from("subscriptions")
    .select("id, extras")
    .eq("organization_id", id)
    .maybeSingle();
  if (erroAtual)
    return fail("internal_error", "Não foi possível ler a assinatura.", 500, { requestId });
  if (!atual)
    return fail(
      "state_conflict",
      "Esta organização ainda não tem plano. Os extras entram junto de um plano.",
      409,
      { requestId },
    );
  const { error } = await admin
    .from("subscriptions")
    .update({ extras, updated_at: new Date().toISOString() })
    .eq("organization_id", id)
    .eq("id", atual.id);
  if (error) return fail("internal_error", "Não foi possível gravar os extras.", 500, { requestId });

  void audit({
    action: "billing.extras_alterados",
    actorUserId: adminCtx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    organizationId: id,
    resourceType: "subscription",
    resourceId: atual.id,
    requestId,
    metadata: { antes: extrasLidos(atual.extras), depois: extras },
  });
  return ok({ organization_id: id, extras }, { requestId });
}

/** A outra aba (ou o clique duplo) chegou primeiro; esta não criou nada que fique. */
function outraPropostaEmAndamento(requestId: string) {
  return fail(
    "state_conflict",
    "Outra proposta para esta empresa foi salva agora há pouco. Recarregue a página para ver o plano em vigor antes de tentar de novo.",
    409,
    { requestId },
  );
}
