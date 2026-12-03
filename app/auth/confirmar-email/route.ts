import { NextResponse, type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { lerToken, marcarEmailConfirmado, tokenConfere } from "@/lib/auth/confirmacao-de-email";
import { precisaConfirmarEmail } from "@/lib/auth/email-a-confirmar";
import { origemDeRetorno } from "@/lib/auth/origem-de-retorno";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /auth/confirmar-email?t=… — o botão "Confirmar meu e-mail" da conta
 * criada pela página de vendas (`lib/auth/email-a-confirmar.ts`).
 *
 * Público de propósito (`lib/auth/public-paths.ts`): o link abre do celular,
 * sem sessão. Quem prova a posse do e-mail é a assinatura, conferida aqui
 * contra o e-mail ATUAL da conta. Não abre sessão: depois de confirmar, a
 * pessoa entra pelo login de sempre (ou segue a sessão que já tinha).
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const requestId = request.headers.get("x-request-id");
  const origin = origemDeRetorno(
    `${url.protocol}//${request.headers.get("host") ?? url.host}`,
    env.NEXT_PUBLIC_APP_URL,
    process.env.NODE_ENV === "development",
  );
  const ir = (path: string) => NextResponse.redirect(new URL(path, origin));

  const lido = lerToken(url.searchParams.get("t"));
  if (!lido) return ir("/login?error=link_invalido");

  const admin = createAdminClient();
  const { data } = await admin.auth.admin.getUserById(lido.userId);
  const user = data?.user;
  if (!user?.email || !tokenConfere(lido, user.email)) {
    await audit({
      action: "auth.email_link_rejected",
      metadata: { type: "confirmar_email", reason: user ? "assinatura_ou_validade" : "sem_conta" },
      requestId,
    });
    return ir("/login?error=link_invalido");
  }

  if (precisaConfirmarEmail(user)) {
    if (!(await marcarEmailConfirmado(user.id))) return ir("/confirmar-email");
    await audit({ action: "auth.email_confirmado", actorUserId: user.id, metadata: {}, requestId });
  }
  // Com sessão aberta neste navegador, o `/app` leva direto; sem, o login.
  return ir("/app");
}
