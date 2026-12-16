/**
 * Stateless HMAC-SHA256 invite token. Self-contained payload, signed and
 * base64url-encoded — no DB row required to issue. Verified at accept time.
 *
 * Format: `<body>.<sig>` where
 *   - body = base64url(JSON({invite_id, email, organization_id, role, exp}))
 *   - sig  = base64url(HMAC_SHA256(secret, body))
 *
 * A CHAVE (auditoria de 14/12/2026). Era `INVITE_TOKEN_SECRET` →
 * `INTERNAL_SECRET` → `"dev-fallback"`. Na prática quase nenhuma instalação
 * define a primeira, então a chave era o `INTERNAL_SECRET` — o Bearer do
 * agendador, que o runbook do relógio manda colar fora da instalação — e, sem
 * ele, um texto fixo que está no código aberto. Com ela qualquer um assinava um
 * convite para QUALQUER organização, com papel `admin`: o aceite tira
 * organização e papel do token. Agora é `INVITE_TOKEN_SECRET`, se o operador
 * definiu uma com tamanho de segredo, ou a chave derivada de
 * `lib/auth/chave-de-assinatura.ts` (rótulo `convite-de-equipe`). Sem nenhuma
 * das duas, lança: melhor não emitir convite que emitir um que qualquer um
 * fabrica. Convites enviados antes da atualização deixam de valer; o botão de
 * copiar o link na aba Equipe re-assina com a chave nova.
 *
 * Verification uses `timingSafeEqual` to avoid timing oracles.
 */
import { z } from "zod";
import { interfaceSettingsSchema, type InterfaceSettings } from "@/lib/navigation/interface";
import { createHmac, timingSafeEqual } from "node:crypto";

import { ROTULOS_DE_ASSINATURA, chaveDeAssinatura } from "@/lib/auth/chave-de-assinatura";

const SECRET = (): string => {
  const explicita = process.env.INVITE_TOKEN_SECRET?.trim() ?? "";
  if (explicita.length >= 32) return explicita;
  const derivada = chaveDeAssinatura(ROTULOS_DE_ASSINATURA.conviteDeEquipe);
  if (derivada.length < 64) throw new Error("chave de assinatura do convite ausente");
  return derivada;
};

export interface InvitePayload {
  interface_settings?: InterfaceSettings;
  invite_id: string;
  email: string;
  organization_id: string;
  role: string;
  exp: number; // epoch seconds
  iat?: number;
  invited_by?: string;
}

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

export function signInviteToken(payload: InvitePayload): string {
  const json = JSON.stringify(payload);
  const body = b64url(Buffer.from(json, "utf8"));
  const sig = b64url(createHmac("sha256", SECRET()).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyInviteToken(token: string): InvitePayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  let segredo: string;
  try {
    segredo = SECRET();
  } catch {
    return null;
  }
  const expected = b64url(createHmac("sha256", segredo).update(body).digest());
  if (sig.length !== expected.length) return null;

  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    return null;
  }

  let payload: InvitePayload;
  try {
    const json = Buffer.from(body, "base64url").toString("utf8");
    payload = JSON.parse(json) as InvitePayload;
  } catch {
    return null;
  }

  const checked = z
    .object({
      invite_id: z.string().uuid(),
      email: z.string().email(),
      organization_id: z.string().uuid(),
      role: z.enum(["viewer", "agent", "manager", "admin"]),
      exp: z.number().int().positive(),
      iat: z.number().int().positive().optional(),
      invited_by: z.string().uuid().optional(),
      interface_settings: interfaceSettingsSchema.optional(),
    })
    .safeParse(payload);
  if (!checked.success) return null;
  payload = checked.data;

  if (payload.exp * 1000 < Date.now()) return null;
  return payload;
}

export const INVITE_TTL_SECONDS = 60 * 60 * 24; // 24h
