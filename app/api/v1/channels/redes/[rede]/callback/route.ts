/**
 * A volta da autorização do Instagram, do Messenger e do TikTok. Alcançável sem sessão (o cookie não
 * viaja vindo de outro site): a identidade vem do `state` assinado, do cookie de vínculo
 * e da queima do nonce, nesta ordem, antes de trocar o código. Ver `lib/auth/public-paths.ts`.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { verificarEstado } from "@/lib/agenda/google/estado";
import { fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { chaveDeAssinatura, ROTULOS_DE_ASSINATURA } from "@/lib/auth/chave-de-assinatura";
import { vinculoConfere } from "@/lib/auth/vinculo-oauth";
import { conectarPorAutorizacao, ehRedePorAutorizacao } from "@/lib/channels/diretas/conectar";
import { ErroDaRede } from "@/lib/channels/diretas/conta";
import { COOKIE_DAS_REDES, voltarParaRedes, type DesfechoDaVolta } from "@/lib/channels/diretas/volta";
import { supportCallbackWriteAllowed } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const CONHECIDOS = ["permissao_incompleta", "conta_de_outra_empresa", "rede_nao_configurada", "nenhuma_conta", "nenhuma_pagina"];

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ rede: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const { rede } = await ctx.params;
  if (!ehRedePorAutorizacao(rede))
    return fail("not_found", "Rede desconhecida.", 404, { requestId });
  const q = req.nextUrl.searchParams;
  if (q.get("error")) return voltarParaRedes(rede, "cancelada");

  let estado: ReturnType<typeof verificarEstado> = null;
  try {
    estado = verificarEstado(q.get("state"), {
      segredo: chaveDeAssinatura(ROTULOS_DE_ASSINATURA.estadoDasRedes),
      agora: new Date(),
    });
  } catch {
    estado = null;
  }
  if (!estado) return voltarParaRedes(rede, "nao_verificavel");
  const vinculo = req.cookies.get(COOKIE_DAS_REDES)?.value;
  if (!vinculoConfere(vinculo, estado.nonce, chaveDeAssinatura(ROTULOS_DE_ASSINATURA.vinculoDasRedes)))
    return voltarParaRedes(rede, "nao_verificavel");
  // O TikTok chama o código de `auth_code` ou `code`, conforme a tela.
  const codigo = q.get("code") ?? q.get("auth_code");
  if (!codigo) return voltarParaRedes(rede, "falhou");
  const { organizationId, userId } = estado;
  if (!(await supportCallbackWriteAllowed(organizationId, userId, estado.authSessionId)))
    return voltarParaRedes(rede, "nao_verificavel");

  const admin = createAdminClient();
  const { error: erroDoNonce } = await admin.from("calendar_oauth_nonces").insert({
    nonce: estado.nonce,
    organization_id: organizationId,
    user_id: userId,
    expira_em: new Date(estado.expiraEmMs).toISOString(),
  });
  if (erroDoNonce) return voltarParaRedes(rede, "nao_verificavel");

  try {
    const { id, semPagina } = await conectarPorAutorizacao(admin, rede, codigo, { organizationId, userId, requestId });
    void audit({
      action: "channel.social_configured",
      organizationId,
      actorUserId: userId,
      resourceType: "channel_session",
      resourceId: id,
      requestId,
      metadata: { rede },
    });
    return voltarParaRedes(rede, semPagina ? "conectada_sem_pagina" : "conectada");
  } catch (err) {
    const motivo = err instanceof Error ? err.message.slice(0, 200) : "desconhecido";
    logger.warn("[redes] conexão não concluída", { rede, requestId, organization_id: organizationId, motivo });
    const desfecho = err instanceof ErroDaRede && CONHECIDOS.includes(err.message) ? err.message : "falhou";
    return voltarParaRedes(rede, desfecho as DesfechoDaVolta);
  }
}
