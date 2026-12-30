/**
 * POST /api/v1/admin/tenants/sob-medida — abre a conta de um cliente JÁ com o plano
 * que o dono montou (quantidades, recursos, extras e cobrança) e manda o acesso por
 * e-mail. Pedido do dono, 30/12/2026.
 *
 * A ordem é o contrato: empresa → plano → e-mail. O cliente só recebe o acesso
 * quando os benefícios já valem; se o plano falhar (Asaas fora do ar), nada foi
 * enviado e repetir com a MESMA `Idempotency-Key` continua de onde parou, sem abrir
 * outra empresa nem criar outra cobrança. A chave cobre só os dados da empresa: o
 * dono pode corrigir o plano e tentar de novo.
 *
 * A senha nunca passa por aqui: o cliente a cria ao abrir o link.
 */
import { createHash, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { linkDaPrimeiraFatura } from "@/lib/asaas";
import { audit } from "@/lib/audit";
import { issueInvite } from "@/lib/auth/issue-invite";
import { slugify } from "@/lib/auth/provision";
import { requirePlatformAdminParaEscrita } from "@/lib/auth/requirePlatformAdmin";
import { mfaEmDivida } from "@/lib/auth/server";
import {
  EXTRAS_COBRADOS_A_PARTE,
  extrasLidos,
  limitesEfetivos,
  recursosDesligadosLidos,
} from "@/lib/billing/catalogo";
import { ativarPlanoSobMedida } from "@/lib/billing/plano-sob-medida";
import { montarAcessoSobMedida } from "@/lib/emails-transacionais/modelos";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { clienteSobMedidaSchema } from "@/lib/schemas/cliente-sob-medida";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Um cliente demora mais que alguém da equipe para abrir o e-mail. */
const VALIDADE_DO_ACESSO_S = 7 * 24 * 60 * 60;

export async function POST(req: NextRequest) {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  let ator: Awaited<ReturnType<typeof requirePlatformAdminParaEscrita>>;
  try {
    ator = await requirePlatformAdminParaEscrita();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }
  if (await mfaEmDivida())
    return fail("mfa_required", "Confirme a verificação em duas etapas", 403, { requestId });

  // Obrigatória: é ela que impede a segunda empresa quando a primeira tentativa falha no meio.
  const chave = z.string().uuid().safeParse(req.headers.get("Idempotency-Key"));
  if (!chave.success)
    return fail("validation_error", "Idempotency-Key deve ser UUID", 400, { requestId });
  const parsed = clienteSobMedidaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(
      "validation_failed",
      parsed.error.issues[0]?.message ?? "Confira os dados do cliente.",
      422,
      { requestId, details: parsed.error.flatten() },
    );
  }
  const c = parsed.data;
  if (c.email === ator.user.email?.trim().toLowerCase())
    return fail(
      "validation_failed",
      "Este é o seu próprio e-mail. Para a sua empresa, abra a organização e use o plano sob medida de lá.",
      422,
      { requestId },
    );

  const admin = createAdminClient();
  const nomeDaConta = c.empresa || c.nome_completo;
  const pedido = {
    display_name: nomeDaConta,
    slug: `${slugify(nomeDaConta).slice(0, 30) || "cliente"}-${chave.data.slice(0, 6)}`,
    legal_name: c.nome_completo,
    cnpj: c.documento,
    plan: "standard",
    owner_email: c.email,
  };
  const { data: org, error } = await admin.rpc("fn_create_tenant_with_owner", {
    p_actor: ator.user.id,
    p_key: chave.data,
    p_request: pedido,
    p_hash: createHash("sha256").update(JSON.stringify(pedido)).digest("hex"),
  });
  if (error) {
    return error.code === "23505" || error.code === "22023"
      ? fail(
          "conflict",
          "Os dados do cliente mudaram depois da primeira tentativa. Recarregue a página e confira se a conta já aparece na lista.",
          409,
          { requestId },
        )
      : fail("internal_error", "Não foi possível criar a conta do cliente.", 500, { requestId });
  }

  if (org.created) {
    await audit({
      action: "tenant.created_by_platform_admin",
      actorUserId: ator.user.id,
      actingAsPlatformAdmin: true,
      bypassedRls: true,
      organizationId: org.id,
      resourceType: "organization",
      resourceId: org.id,
      requestId,
      metadata: { slug: org.slug, display_name: org.display_name, sob_medida: true },
    });
  }

  // Leitura que falha não vira configuração vazia: numa repetição, isso apagaria o
  // que o cliente já configurou.
  const { data: linha, error: erroDasConfiguracoes } = await admin
    .from("organizations")
    .select("settings")
    .eq("id", org.id)
    .maybeSingle();
  if (erroDasConfiguracoes || !linha)
    return fail("internal_error", "Não foi possível ler a conta do cliente. Tente de novo.", 500, {
      requestId,
    });
  const { error: erroAoGuardar } = await admin
    .from("organizations")
    .update({
      settings: {
        ...((linha.settings as Record<string, unknown> | null) ?? {}),
        cliente_sob_medida: {
          nome: c.nome_completo,
          email: c.email,
          telefone: c.telefone,
          whatsapp_do_agente: c.whatsapp_do_agente ?? null,
        },
      },
    })
    .eq("id", org.id);
  if (erroAoGuardar)
    return fail("internal_error", "Não foi possível guardar os dados do cliente. Tente de novo.", 500, {
      requestId,
    });

  // Repetição depois de o plano já ter entrado: não cobra duas vezes.
  const { data: jaAtivo, error: erroDaLeitura } = await admin
    .from("subscriptions")
    .select("asaas_subscription_id")
    .eq("organization_id", org.id)
    .maybeSingle();
  if (erroDaLeitura)
    return fail("internal_error", "Não foi possível ler a assinatura.", 500, { requestId });
  let linkDaFatura: string | null;
  if (jaAtivo) {
    linkDaFatura = jaAtivo.asaas_subscription_id
      ? await linkDaPrimeiraFatura(jaAtivo.asaas_subscription_id).catch(() => null)
      : null;
  } else {
    const r = await ativarPlanoSobMedida({
      organizationId: org.id,
      pedido: { ...c.plano, cpf_cnpj: c.documento },
      atorUserId: ator.user.id,
      requestId,
      contato: { nome: c.nome_completo, email: c.email, telefone: c.telefone },
    });
    if (!r.ok) return fail(r.code, r.message, r.status, { requestId, details: r.details });
    linkDaFatura = r.dados.link_da_fatura;
  }

  // O e-mail conta o que ficou GRAVADO, não o formulário: numa repetição eles podem diferir.
  const { data: gravado, error: erroDoGravado } = await admin
    .from("subscriptions")
    .select(
      "limites_personalizados, recursos_desligados, extras, contracted_amount_cents, asaas_subscription_id",
    )
    .eq("organization_id", org.id)
    .maybeSingle();
  if (erroDoGravado || !gravado)
    return fail("internal_error", "Não foi possível ler a assinatura.", 500, { requestId });

  const quemConvida =
    (ator.user.user_metadata?.full_name as string | undefined) ?? ator.user.email ?? "Suporte";
  const { error: erroDoConvite } = await admin.from("team_invites").upsert(
    {
      id: org.invite_id,
      organization_id: org.id,
      email: c.email,
      role: "admin",
      invited_by: ator.user.id,
      inviter_name: quemConvida,
      email_dispatched: false,
      last_sent_at: new Date().toISOString(),
      expires_at: new Date((org.issued_at + VALIDADE_DO_ACESSO_S) * 1000).toISOString(),
    },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (erroDoConvite)
    return fail(
      "internal_error",
      "O plano foi ativado, mas o acesso não foi registrado. Tente de novo.",
      500,
      { requestId },
    );
  const { data: convite } = await admin
    .from("team_invites")
    .select("email_dispatched")
    .eq("id", org.invite_id)
    .eq("organization_id", org.id)
    .maybeSingle();
  const jaEnviado = convite?.email_dispatched === true;
  const acesso = await issueInvite({
    email: c.email,
    role: "admin",
    organizationId: org.id,
    orgName: org.display_name,
    inviterId: ator.user.id,
    inviterName: quemConvida,
    requestId,
    inviteId: org.invite_id,
    issuedAt: org.issued_at,
    validadeSegundos: VALIDADE_DO_ACESSO_S,
    dispatch: !jaEnviado,
    mensagem: ({ acceptUrl, expiresAt, marca }) =>
      montarAcessoSobMedida({
        marca,
        nome: c.nome_completo.split(/\s+/)[0] ?? null,
        limites: limitesEfetivos("escala", gravado.limites_personalizados),
        desligados: recursosDesligadosLidos(gravado.recursos_desligados),
        extras: extrasLidos(gravado.extras).map((e) => EXTRAS_COBRADOS_A_PARTE[e].nome),
        numeroDoAgente: c.whatsapp_do_agente ?? null,
        linkDoAcesso: acceptUrl,
        validade: expiresAt,
        cobranca:
          gravado.asaas_subscription_id && c.plano.primeiro_vencimento
            ? {
                valorEmCentavos: gravado.contracted_amount_cents ?? c.plano.valor_mensal_cents,
                vencimento: new Date(`${c.plano.primeiro_vencimento}T12:00:00-03:00`),
                link: linkDaFatura,
              }
            : null,
      }),
  });
  if (acesso.email_dispatched) {
    await admin
      .from("team_invites")
      .update({ email_dispatched: true })
      .eq("id", org.invite_id)
      .eq("organization_id", org.id);
  }

  return ok(
    {
      id: org.id,
      display_name: org.display_name,
      email: c.email,
      acesso: {
        link: acesso.accept_url,
        vale_ate: acesso.expires_at,
        email_enviado: jaEnviado || acesso.email_dispatched,
      },
      link_da_fatura: linkDaFatura,
    },
    { status: 201, requestId },
  );
}
