import { NextResponse, type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import {
  contaDoCheckoutAReivindicar,
  lerToken,
  marcarEmailConfirmado,
  tokenConfere,
} from "@/lib/auth/confirmacao-de-email";
import { precisaConfirmarEmail } from "@/lib/auth/email-a-confirmar";
import { origemDeRetorno } from "@/lib/auth/origem-de-retorno";
import { respostaDePonte } from "@/lib/auth/ponte-de-volta";
import { marcaDaSaida } from "@/lib/branding/saida";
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
/** O token já conferido contra o e-mail ATUAL da conta, ou `null` (e auditado). */
async function contaDoToken(t: string | null, requestId: string | null) {
  const lido = lerToken(t);
  if (!lido) return null;
  const admin = createAdminClient();
  const { data } = await admin.auth.admin.getUserById(lido.userId);
  const user = data?.user;
  if (!user?.email || !tokenConfere(lido, user.email)) {
    await audit({
      action: "auth.email_link_rejected",
      metadata: { type: "confirmar_email", reason: user ? "assinatura_ou_validade" : "sem_conta" },
      requestId,
    });
    return null;
  }
  return user;
}

function origemDa(request: NextRequest) {
  const url = request.nextUrl;
  return origemDeRetorno(
    `${url.protocol}//${request.headers.get("host") ?? url.host}`,
    env.NEXT_PUBLIC_APP_URL,
    process.env.NODE_ENV === "development",
  );
}

const escapar = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * GET só MOSTRA o botão; quem confirma é o POST (auditoria run-6, reforço).
 * Filtros de e-mail abrem os links da mensagem sozinhos para conferir: com o GET
 * confirmando, a conta do checkout — criada com a senha de quem comprou —
 * ficava "confirmada" sem o dono da caixa ter clicado em nada.
 */
export async function GET(request: NextRequest) {
  const requestId = request.headers.get("x-request-id");
  const ir = (path: string) => NextResponse.redirect(new URL(path, origemDa(request)));
  const t = request.nextUrl.searchParams.get("t");
  const user = await contaDoToken(t, requestId);
  if (!user || !t) return ir("/login?error=link_invalido");
  // Já confirmado: ponte, e não 302 — o clique vem do webmail e o cookie `Strict` não
  // viaja no salto direto (ver `lib/auth/ponte-de-volta.ts`).
  if (!precisaConfirmarEmail(user))
    return respostaDePonte("/app", (await marcaDaSaida(null)).nome, "Entrando no sistema…");

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Confirmar e-mail</title>
<style>body{font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f5f5f5;color:#111}
main{background:#fff;border-radius:16px;padding:32px;max-width:420px;text-align:center}
button{margin-top:16px;padding:12px 24px;border:0;border-radius:999px;background:#111;color:#fff;font-size:16px;cursor:pointer}</style>
</head><body><main data-testid="confirmar-email-link">
<h1 style="font-size:22px;margin:0 0 8px">Confirme seu e-mail</h1>
<p style="margin:0;color:#555">Clique no botão para confirmar <strong>${escapar(user.email ?? "")}</strong>.</p>
<form method="post" action="/auth/confirmar-email">
<input type="hidden" name="t" value="${escapar(t)}">
<button type="submit" data-testid="confirmar-email-botao">Confirmar meu e-mail</button>
</form></main></body></html>`;
  return new NextResponse(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

export async function POST(request: NextRequest) {
  const requestId = request.headers.get("x-request-id");
  // 303: depois de um POST, o navegador segue com GET.
  const ir = (path: string) => NextResponse.redirect(new URL(path, origemDa(request)), 303);
  const form = await request.formData().catch(() => null);
  const t = typeof form?.get("t") === "string" ? (form!.get("t") as string) : null;
  const user = await contaDoToken(t, requestId);
  if (!user) return ir("/login?error=link_invalido");

  if (precisaConfirmarEmail(user)) {
    // Conta com outra forma de entrar ligada: confirmar REIVINDICA (derruba o que
    // o comprador deixou). Aí a pessoa vai à Equipe, como no retorno pelo Google.
    const vaiReivindicar = contaDoCheckoutAReivindicar(user);
    if (!(await marcarEmailConfirmado(user.id))) return ir("/confirmar-email");
    await audit({ action: "auth.email_confirmado", actorUserId: user.id, metadata: {}, requestId });
    if (vaiReivindicar) return ir("/app/team?aviso=conta-reivindicada");
  }
  // Com sessão aberta neste navegador, o `/app` leva direto; sem, o login.
  return ir("/app");
}
