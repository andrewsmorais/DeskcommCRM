/**
 * GET  /api/v1/campaign-groups — os grupos de contatos da organização e quantos
 *                                contatos cada um tem.
 * POST /api/v1/campaign-groups — `{ acao: "juntar", origens, nome }` põe o grupo
 *                                novo em todo contato de qualquer origem;
 *                                `{ acao: "excluir", nome }` tira o grupo de
 *                                todos os contatos (o contato continua).
 *
 * O grupo é a etiqueta do contato (migration 0580): é ela que o filtro da
 * campanha já entende, então "campanha para vários grupos" é o filtro "com
 * alguma etiqueta" — sem um segundo jeito de escolher público.
 *
 * As funções do banco são SECURITY INVOKER: a escrita passa pela RLS de quem
 * pede, e a organização é a da sessão, nunca do corpo.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { exigirExtra } from "@/lib/billing/extras";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seDisparoEmMassaDesligado } from "@/lib/instalacao/disparo-em-massa";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const nomeDeGrupo = z.string().trim().min(1).max(40);

const acaoSchema = z.discriminatedUnion("acao", [
  z.object({
    acao: z.literal("juntar"),
    origens: z.array(nomeDeGrupo).min(1).max(20),
    nome: nomeDeGrupo,
  }),
  z.object({ acao: z.literal("excluir"), nome: nomeDeGrupo }),
]);

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const desligado = await seDisparoEmMassaDesligado(requestId);
  if (desligado) return desligado;
  const authz = await requireRole("manager", { requestId, resource: "campaign_groups" });
  if (!authz.ok) return authz.response;
  // Campanhas (disparo em massa) só na empresa que tem o extra ligado pelo
  // dono da plataforma — o mesmo da prospecção (pedido de 09/12/2026).
  const semOExtra = await exigirExtra(authz.org.orgId, "prospeccao", { requestId });
  if (semOExtra) return semOExtra;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fn_grupos_de_contatos", { p_org: authz.org.orgId });
  if (error) return fail("internal_error", "Não consegui ler os grupos agora.", 500, { requestId });

  return ok(
    ((data ?? []) as Array<{ nome: string; contatos: number | string }>).map((g) => ({
      nome: g.nome,
      contatos: Number(g.contatos),
    })),
    { requestId },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const desligado = await seDisparoEmMassaDesligado(requestId);
  if (desligado) return desligado;
  const authz = await requireRole("manager", { requestId, resource: "campaign_groups" });
  if (!authz.ok) return authz.response;
  // Campanhas (disparo em massa) só na empresa que tem o extra ligado pelo
  // dono da plataforma — o mesmo da prospecção (pedido de 09/12/2026).
  const semOExtra = await exigirExtra(authz.org.orgId, "prospeccao", { requestId });
  if (semOExtra) return semOExtra;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = acaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const pedido = parsed.data;
  const supabase = await createClient();

  if (pedido.acao === "juntar") {
    const origens = Array.from(new Set(pedido.origens));
    const { data, error } = await supabase.rpc("fn_juntar_grupos", {
      p_org: authz.org.orgId,
      p_origens: origens,
      p_nome: pedido.nome,
    });
    if (error) return fail("internal_error", t("Não consegui juntar os grupos agora."), 500, { requestId });
    const entraram = Number(data ?? 0);
    void audit({
      action: "campaign_group.merged",
      actorUserId: authz.user.id,
      organizationId: authz.org.orgId,
      resourceType: "campaign_group",
      requestId,
      metadata: { origens: origens.length, contatos: entraram },
    });
    return ok({ nome: pedido.nome, contatos_que_entraram: entraram }, { requestId });
  }

  const { data, error } = await supabase.rpc("fn_excluir_grupo", {
    p_org: authz.org.orgId,
    p_nome: pedido.nome,
  });
  if (error) return fail("internal_error", t("Não consegui excluir o grupo agora."), 500, { requestId });
  const sairam = Number(data ?? 0);
  void audit({
    action: "campaign_group.deleted",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "campaign_group",
    requestId,
    metadata: { contatos: sairam },
  });
  return ok({ nome: pedido.nome, contatos_que_sairam: sairam }, { requestId });
}
