import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/webhook-sources/[id]/recuperacao — o botão "Ativar recuperação
 * de vendas" da fonte de loja.
 *
 * No funil da fonte, cria as etapas que faltam (Carrinho abandonado, Aguardando
 * pagamento e, se não houver nem etapa de pago nem de ganho, Pago) e deixa os
 * três fluxos prontos de `lib/vendas/recuperacao-pronta.ts` como RASCUNHO.
 *
 * NÃO PUBLICA, de propósito: a tela mostra os textos e quem aperta "Ligar" é
 * uma pessoa, pelo publish de sempre (`/api/v1/ai/followup-flows/[id]/publish`),
 * que roda a validação e a régua do plano. Vale em todos os planos.
 *
 * Idempotente: rodar de novo não cria etapa nem fluxo repetido. O fluxo que já
 * dispara na etapa deste funil é devolvido como está; outra fonte noutro funil
 * ganha os seus, com o nome do funil junto.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { respostaDeRecusa } from "@/lib/api/recusa";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { triggerConfigSchema } from "@/lib/followup/api-schemas";
import { flowGraphSchema } from "@/lib/followup/graph-schema";
import { validateFlowForPublish } from "@/lib/followup/validate-publish";
import { traduzir } from "@/lib/i18n/dicionario";
import { criarEtapa } from "@/lib/leads/stage-operations";
import { createClient } from "@/lib/supabase/server";
import {
  etapasDoPapel,
  FLUXOS_PRONTOS,
  gatilhoDoFluxo,
  grafoDoFluxo,
  NOME_PADRAO,
  type EtapaDoFunil,
  type PapelDaEtapa,
} from "@/lib/vendas/recuperacao-pronta";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function POST(_req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;
  const authz = await requireRole("manager", { requestId, resource: "webhook_sources" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org } = authz;

  const supabase = await createClient();
  const { data: fonte, error: fonteErr } = await supabase
    .from("webhook_sources")
    .select("id, default_pipeline_id")
    .eq("id", id)
    .eq("organization_id", org.orgId)
    .maybeSingle();
  if (fonteErr) return fail("internal_error", fonteErr.message, 500, { requestId });
  if (!fonte) return fail("not_found", t("Fonte não encontrada."), 404, { requestId });
  const pipelineId = (fonte as { default_pipeline_id: string | null }).default_pipeline_id;
  if (!pipelineId) {
    return fail(
      "unprocessable_entity",
      t("Escolha o funil desta fonte antes de ativar a recuperação."),
      422,
      {
        requestId,
      },
    );
  }

  const { data: funil, error: funilErr } = await supabase
    .from("crm_pipelines")
    .select("name")
    .eq("id", pipelineId)
    .eq("organization_id", org.orgId)
    .maybeSingle();
  if (funilErr) return fail("internal_error", funilErr.message, 500, { requestId });
  if (!funil) return fail("not_found", t("Funil não encontrado."), 404, { requestId });
  const nomeDoPipeline = String((funil as { name: string }).name);

  const lerEtapas = async (): Promise<EtapaDoFunil[]> => {
    const { data, error } = await supabase
      .from("crm_stages")
      .select("id, name, is_won, is_lost")
      .eq("organization_id", org.orgId)
      .eq("pipeline_id", pipelineId)
      .eq("is_archived", false)
      .order("position", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as EtapaDoFunil[];
  };

  const etapasCriadas: string[] = [];
  let papeis: Record<PapelDaEtapa, EtapaDoFunil | null>;
  try {
    papeis = etapasDoPapel(await lerEtapas());
    for (const papel of ["carrinho", "aguardando", "pago"] as const) {
      if (papeis[papel]) continue;
      await criarEtapa(
        {
          supabase,
          organizationId: org.orgId,
          actor: { type: "user", id: user.id, role: org.role },
          requestId,
        },
        { pipelineId, nome: NOME_PADRAO[papel] },
      );
      etapasCriadas.push(NOME_PADRAO[papel]);
    }
    if (etapasCriadas.length) papeis = etapasDoPapel(await lerEtapas());
  } catch (err) {
    return respostaDeRecusa(err, requestId);
  }

  const fluxos: {
    id: string;
    nome: string;
    etapa: string;
    status: string;
    ja_existia: boolean;
    mensagens: string[];
  }[] = [];
  for (const pronto of FLUXOS_PRONTOS) {
    const etapa = papeis[pronto.papel];
    if (!etapa) continue;
    const mensagens = pronto.toques.map((toque) => toque.texto);

    // O nome é por ORGANIZAÇÃO, e a loja pode ter mais de uma fonte, cada uma
    // no seu funil. O fluxo que já existe só é "este" quando dispara na etapa
    // deste funil; senão o fluxo deste funil leva o nome do funil junto.
    const nomeDoFunil = `${pronto.nome} · ${nomeDoPipeline}`;
    const { data: existentes, error: lerErr } = await supabase
      .from("followup_flow_pointers")
      .select("id, name, status, trigger_config")
      .eq("organization_id", org.orgId)
      .in("name", [pronto.nome, nomeDoFunil]);
    if (lerErr) return fail("internal_error", lerErr.message, 500, { requestId });
    const lidos = (existentes ?? []) as {
      id: string;
      name: string;
      status: string;
      trigger_config: { params?: { stage_id?: unknown } } | null;
    }[];
    const existente = lidos.find((e) => e.trigger_config?.params?.stage_id === etapa.id);
    if (existente) {
      fluxos.push({
        id: existente.id,
        nome: existente.name,
        etapa: etapa.name,
        status: existente.status,
        ja_existia: true,
        mensagens,
      });
      continue;
    }
    const nomeLivre = lidos.some((e) => e.name === pronto.nome) ? nomeDoFunil : pronto.nome;
    if (lidos.some((e) => e.name === nomeLivre)) {
      // O nome com o funil já existe, mas aponta para outra etapa (ela foi
      // trocada à mão): não duplica; a pessoa ajusta pela tela de follow-up.
      const outro = lidos.find((e) => e.name === nomeLivre)!;
      fluxos.push({
        id: outro.id,
        nome: outro.name,
        etapa: etapa.name,
        status: outro.status,
        ja_existia: true,
        mensagens,
      });
      continue;
    }

    const grafo = flowGraphSchema.safeParse(grafoDoFluxo(pronto));
    const gatilho = triggerConfigSchema.safeParse(gatilhoDoFluxo(etapa.id));
    const publicavel = grafo.success ? validateFlowForPublish(grafo.data) : null;
    if (!grafo.success || !gatilho.success || (publicavel && !publicavel.ok)) {
      return fail("internal_error", `fluxo_pronto_invalido: ${pronto.papel}`, 500, { requestId });
    }
    const { data: criado, error: insErr } = await supabase
      .from("followup_flow_pointers")
      .insert({
        organization_id: org.orgId,
        name: nomeLivre,
        draft_graph: grafo.data,
        trigger_config: gatilho.data,
        handoff_policy: "pause",
      })
      .select("id, status")
      .single();
    if (insErr || !criado) {
      return fail("internal_error", insErr?.message ?? "followup_flow_insert_failed", 500, {
        requestId,
      });
    }
    const c = criado as { id: string; status: string };
    void audit({
      action: "followup_flow.created",
      actorUserId: user.id,
      organizationId: org.orgId,
      resourceType: "followup_flow_pointer",
      resourceId: c.id,
      requestId,
      metadata: {
        name: nomeLivre,
        origem: "recuperacao_de_vendas",
        papel: pronto.papel,
        stage_id: etapa.id,
      },
    });
    fluxos.push({
      id: c.id,
      nome: nomeLivre,
      etapa: etapa.name,
      status: c.status,
      ja_existia: false,
      mensagens,
    });
  }

  void audit({
    action: "webhook.recuperacao_preparada",
    actorUserId: user.id,
    organizationId: org.orgId,
    resourceType: "webhook_source",
    resourceId: id,
    requestId,
    metadata: {
      pipeline_id: pipelineId,
      etapas_criadas: etapasCriadas,
      fluxos: fluxos.map((f) => f.id),
    },
  });

  return ok({ etapas_criadas: etapasCriadas, fluxos }, { requestId });
}
