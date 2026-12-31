/**
 * A volta da autorização: devolve a pessoa para Conexões › Redes sociais com um código
 * que a tela sabe explicar.
 *
 * É uma PÁGINA que navega, e não um 302: vinda de outro site, a navegação não carrega o
 * cookie de sessão (`SameSite=Strict`), e o redirecionamento cairia no login.
 */
import { NextResponse } from "next/server";

import { opcoesDoVinculo } from "@/lib/auth/cookie-de-vinculo";
import { env } from "@/lib/env";

import { caminhoDaVolta, type RedePorAutorizacao } from "./conectar";

export const COOKIE_DAS_REDES = "redes_oauth_vinculo";

export type DesfechoDaVolta =
  | "conectada"
  | "conectada_sem_pagina"
  | "nenhuma_conta"
  | "nenhuma_pagina"
  | "cancelada"
  | "falhou"
  | "nao_verificavel"
  | "permissao_incompleta"
  | "conta_de_outra_empresa"
  | "rede_nao_configurada";

export function voltarParaRedes(rede: RedePorAutorizacao, desfecho: DesfechoDaVolta): NextResponse {
  const q = new URLSearchParams({ aba: "sociais", rede, desfecho });
  const destino = new URL(`/app/connections?${q}`, env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").toString();
  const seguro = destino.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const resposta = new NextResponse(
    `<!doctype html><html lang="pt-br"><head><meta charset="utf-8"><meta name="robots" content="noindex">` +
      `<noscript><meta http-equiv="refresh" content="0;url=${seguro}"></noscript><title>Voltando…</title></head>` +
      `<body><p>Voltando para as suas conexões…</p><script>location.replace(${JSON.stringify(destino).replace(/</g, "\\u003c")})</script>` +
      `<noscript><p><a href="${seguro}">Continuar</a></p></noscript></body></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
  resposta.cookies.set(COOKIE_DAS_REDES, "", opcoesDoVinculo(caminhoDaVolta(rede), 0));
  return resposta;
}
