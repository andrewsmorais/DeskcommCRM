/**
 * Webhook do Messenger (o mesmo app da Meta do Instagram). O GET responde à conferência que a Meta faz
 * ao cadastrar o endereço; o POST traz mensagem e comentário da Página. Público no proxy
 * (`/api/v1/webhooks/`): quem autentica é a assinatura do app, dentro de
 * `lib/channels/diretas/webhook-do-app.ts`.
 */
import { randomUUID } from "node:crypto";

import { tokenDeVerificacao } from "@/lib/channels/diretas/apps";
import { verificationChallenge } from "@/lib/channels/meta/webhook";
import { receberWebhookDoApp } from "@/lib/channels/diretas/webhook-do-app";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request): Promise<Response> {
  const desafio = verificationChallenge(new URL(req.url).searchParams, tokenDeVerificacao());
  return desafio === null
    ? new Response("forbidden", { status: 403 })
    : new Response(desafio, { status: 200, headers: { "content-type": "text/plain" } });
}

export async function POST(req: Request): Promise<Response> {
  return receberWebhookDoApp("facebook", req, randomUUID());
}
