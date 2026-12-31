/**
 * ATIVA um plano sob medida: os números, os recursos e o valor que o dono da
 * plataforma combinou com a empresa, com ou sem cobrança mensal pelo Asaas.
 *
 * Saiu de `POST /api/v1/admin/tenants/[id]/plano` em 30/12/2026 porque passou a ter
 * dois chamadores: aquela rota e `POST /api/v1/admin/tenants/sob-medida`, que cria a
 * conta do cliente e ativa o plano no mesmo passo. Quem chama já provou que é o dono
 * da plataforma e já conferiu o corpo com `planoSobMedidaSchema`.
 */
import {
  apagarCobranca,
  clienteDaOrganizacao,
  criarAssinaturaMensal,
  deleteSubscription,
  linkDaPrimeiraFatura,
} from "@/lib/asaas";
import { audit } from "@/lib/audit";
import { recursosDesligadosLidos } from "@/lib/billing/catalogo";
import type { PedidoDePlanoSobMedida } from "@/lib/billing/plano-sob-medida-schema";
import { createAdminClient } from "@/lib/supabase/admin";

/** Dias de acesso depois do vencimento da fatura, enquanto o pagamento compensa. */
const FOLGA_DIAS = 5;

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
    // Quem só abriu a conta pelo painel não é o cliente (a fatura iria para o e-mail do dono).
    .eq("provisional_until_handover", false)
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

type Contato = { email: string | null; nome: string | null; telefone: string | null };

export type ResultadoDoPlanoSobMedida =
  | {
      ok: true;
      dados: {
        organization_id: string;
        plano: "escala";
        ate: string;
        limites: PedidoDePlanoSobMedida["limites"];
        cobranca: "asaas_mensal" | "manual";
        link_da_fatura: string | null;
      };
    }
  | {
      ok: false;
      code: CodigoDaRecusa;
      message: string;
      status: 404 | 409 | 422 | 500 | 503;
      details?: Record<string, unknown>;
    };

type CodigoDaRecusa =
  "validation_failed" | "not_found" | "internal_error" | "state_conflict" | "upstream_unavailable";

function recusa(
  code: CodigoDaRecusa,
  message: string,
  status: 404 | 409 | 422 | 500 | 503,
  details?: Record<string, unknown>,
): ResultadoDoPlanoSobMedida {
  return { ok: false, code, message, status, ...(details ? { details } : {}) };
}

export async function ativarPlanoSobMedida(pedido: {
  organizationId: string;
  pedido: PedidoDePlanoSobMedida;
  atorUserId: string;
  requestId: string;
  /** Conta recém-criada: o cliente ainda não é membro, então o contato vem de fora. */
  contato?: Contato;
}): Promise<ResultadoDoPlanoSobMedida> {
  const { organizationId: id, pedido: body, atorUserId, requestId } = pedido;
  const desligados = recursosDesligadosLidos(body.recursos_desligados);
  const cobrarNoAsaas = body.cobrar_no_asaas === true;
  // Com o Asaas, o acesso vai até o vencimento da 1ª fatura mais a folga; cada
  // pagamento confirmado estende o período (aviso do Asaas na página de vendas).
  const fim = cobrarNoAsaas
    ? new Date(
        new Date(`${body.primeiro_vencimento}T23:59:59-03:00`).getTime() + FOLGA_DIAS * 86_400_000,
      )
    : new Date(`${body.ate}T23:59:59-03:00`);
  if (Number.isNaN(fim.getTime()) || fim.getTime() <= Date.now()) {
    return recusa("validation_failed", "A data precisa ser no futuro.", 422);
  }
  if (cobrarNoAsaas && body.primeiro_vencimento! < new Date().toISOString().slice(0, 10)) {
    return recusa("validation_failed", "O primeiro vencimento não pode ser no passado.", 422);
  }

  const admin = createAdminClient();
  const [{ data: org }, { data: plano }, { data: atual, error: erroAtual }] = await Promise.all([
    admin
      .from("organizations")
      .select("id, slug, display_name, legal_name")
      .eq("id", id)
      .maybeSingle(),
    admin.from("plans").select("id").eq("slug", "escala").maybeSingle(),
    admin
      .from("subscriptions")
      .select(
        "id, plan_type, status, canceled_at, asaas_subscription_id, current_period_end, troca_tipo, troca_pagamento_id, updated_at",
      )
      .eq("organization_id", id)
      .maybeSingle(),
  ]);
  if (!org) return recusa("not_found", "Organização não encontrada.", 404);
  if (!plano) return recusa("internal_error", "O plano Escala não está no catálogo.", 500);
  if (erroAtual) return recusa("internal_error", "Não foi possível ler a assinatura.", 500);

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
    return recusa(
      "state_conflict",
      "Esta organização tem uma assinatura em vigor no Asaas. Cancele a cobrança lá antes, ou confirme a substituição — senão o Asaas continua cobrando o plano antigo.",
      409,
      { plano_atual: atual?.plan_type },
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
    let pedido = admin
      .from("subscriptions")
      .update({ updated_at: reivindicacao })
      .eq("organization_id", id);
    pedido = atual.updated_at
      ? pedido.eq("updated_at", atual.updated_at)
      : pedido.is("updated_at", null);
    const { data: reivindicada, error: erroDaVez } = await pedido.select("id");
    if (erroDaVez) return recusa("internal_error", "Não foi possível ler a assinatura.", 500);
    if (!reivindicada || reivindicada.length === 0) return outraPropostaEmAndamento();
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
      const contato = pedido.contato ?? (await contatoDaOrganizacao(admin, id));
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
        await admin.from("asaas_customers").insert({
          organization_id: id,
          asaas_customer_id: clienteAsaas,
          name: contato.nome,
          email: contato.email,
        });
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
      return recusa(
        semDocumento ? "validation_failed" : "upstream_unavailable",
        semDocumento
          ? "Esta empresa ainda não é cliente no Asaas: informe o CPF ou CNPJ para criar a cobrança."
          : "Não foi possível criar a cobrança no Asaas. Nada foi mudado; tente de novo.",
        semDocumento ? 422 : 503,
        semDocumento ? { campo: "cpf_cnpj" } : undefined,
      );
    }
  }

  if (asaasEmVigor && atual?.asaas_subscription_id) {
    try {
      await deleteSubscription(atual.asaas_subscription_id);
    } catch {
      if (novaAssinatura) await deleteSubscription(novaAssinatura).catch(() => undefined);
      return recusa(
        "upstream_unavailable",
        "Não foi possível cancelar a recorrência no Asaas. Nada foi mudado; tente de novo ou cancele por lá antes.",
        503,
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
    expires_at: fim.toISOString(),
    canceled_at: null,
    // O pagamento de um plano anterior não é desta proposta: com o id sobrando,
    // o cliente recebia "pagamento confirmado" sem ter pago nada.
    asaas_payment_id: null,
    // Sem Asaas, desliga a linha da recorrência antiga (um aviso dela não
    // reescreve mais a linha). Com Asaas, liga à recorrência NOVA: é pelo id
    // dela que o aviso de pagamento estende o período a cada mês.
    asaas_subscription_id: novaAssinatura,
    ...(clienteAsaas ? { asaas_customer_id: clienteAsaas } : {}),
    contracted_amount_cents: body.valor_mensal_cents,
    contracted_currency: "BRL",
    contracted_at: agora,
    price_source: "manual",
    // A forma vem do 1º pagamento (aviso do Asaas). A de um plano anterior não
    // sobrevive: com "PIX" sobrando, quem ficou sem cobrança recebia aviso de
    // vencimento, e o fim do período daqui não é o dia da fatura.
    billing_type: null,
    limites_personalizados: body.limites,
    recursos_desligados: desligados,
    ...(body.extras ? { extras: [...new Set(body.extras)] } : {}),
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
    if (!atual && (error as { code?: string }).code === "23505") return outraPropostaEmAndamento();
    return recusa("internal_error", "Não foi possível ativar o plano sob medida.", 500);
  }
  const linkDaFatura = novaAssinatura
    ? await linkDaPrimeiraFatura(novaAssinatura).catch(() => null)
    : null;

  void audit({
    action: "billing.escala_ativado",
    actorUserId: atorUserId,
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
      recursos_desligados: desligados,
      ...(body.extras ? { extras: body.extras } : {}),
      substituiu_asaas: Boolean(asaasEmVigor),
      cobranca: cobrarNoAsaas ? "asaas_mensal" : "manual",
      primeiro_vencimento: body.primeiro_vencimento ?? null,
    },
  });

  return {
    ok: true,
    dados: {
      organization_id: id,
      plano: "escala",
      ate: fim.toISOString(),
      limites: body.limites,
      cobranca: cobrarNoAsaas ? "asaas_mensal" : "manual",
      link_da_fatura: linkDaFatura,
    },
  };
}

/** A outra aba (ou o clique duplo) chegou primeiro; esta não criou nada que fique. */
function outraPropostaEmAndamento() {
  return recusa(
    "state_conflict",
    "Outra proposta para esta empresa foi salva agora há pouco. Recarregue a página para ver o plano em vigor antes de tentar de novo.",
    409,
  );
}
