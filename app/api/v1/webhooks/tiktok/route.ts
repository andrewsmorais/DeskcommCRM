/**
 * Webhook do TikTok (app da instalação). Público no proxy: quem autentica é a assinatura
 * `TikTok-Signature`, dentro de `lib/channels/diretas/webhook-do-app.ts`.
 */
import { randomUUID } from "node:crypto";

import { receberWebhookDoApp } from "@/lib/channels/diretas/webhook-do-app";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  return receberWebhookDoApp("tiktok", req, randomUUID());
}
