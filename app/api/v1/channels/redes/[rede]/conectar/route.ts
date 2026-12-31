/** A ida: manda a pessoa para a tela de autorização do Instagram, do Messenger ou do TikTok. */
import { randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { emitirEstado } from "@/lib/agenda/google/estado";
import { chaveDeAssinatura, ROTULOS_DE_ASSINATURA } from "@/lib/auth/chave-de-assinatura";
import { opcoesDoVinculo } from "@/lib/auth/cookie-de-vinculo";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { assinarVinculo } from "@/lib/auth/vinculo-oauth";
import { caminhoDaVolta, ehRedePorAutorizacao, linkParaAutorizar } from "@/lib/channels/diretas/conectar";
import { ErroDaRede } from "@/lib/channels/diretas/conta";
import { COOKIE_DAS_REDES, voltarParaRedes } from "@/lib/channels/diretas/volta";
import { authenticatedSessionId, requireSupportWrite } from "@/lib/impersonate/support";
import { fail } from "@/lib/api/wrappers";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ rede: string }> },
): Promise<Response> {
  const suporte = await requireSupportWrite();
  if (suporte) return suporte;
  const requestId = randomUUID();
  const { rede } = await ctx.params;
  if (!ehRedePorAutorizacao(rede))
    return fail("not_found", "Rede desconhecida.", 404, { requestId });
  const auth = await requireRole("admin", { requestId, resource: "channel_sessions" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida())
    return fail("mfa_required", "Confirme a verificação em duas etapas.", 403, { requestId });
  const nonce = randomBytes(16).toString("base64url");
  try {
    const estado = emitirEstado(
      { organizationId: auth.org.orgId, userId: auth.user.id, authSessionId: await authenticatedSessionId() },
      { segredo: chaveDeAssinatura(ROTULOS_DE_ASSINATURA.estadoDasRedes), agora: new Date(), nonce },
    );
    const resposta = NextResponse.redirect(await linkParaAutorizar(rede, estado));
    resposta.cookies.set(
      COOKIE_DAS_REDES,
      assinarVinculo(nonce, chaveDeAssinatura(ROTULOS_DE_ASSINATURA.vinculoDasRedes)),
      opcoesDoVinculo(caminhoDaVolta(rede)),
    );
    return resposta;
  } catch (err) {
    return voltarParaRedes(rede, err instanceof ErroDaRede ? "rede_nao_configurada" : "falhou");
  }
}
