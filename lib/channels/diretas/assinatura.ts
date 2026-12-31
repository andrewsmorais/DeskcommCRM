/** A prova de origem de cada rede. Tudo falha fechado e compara em tempo constante. */
import { createHmac, timingSafeEqual } from "node:crypto";

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Meta: `X-Hub-Signature-256: sha256=<hex>`, HMAC do corpo cru com o segredo do app. */
export function assinaturaDaMeta(corpo: string, cabecalho: string | null, segredo: string): boolean {
  if (!cabecalho?.startsWith("sha256=") || !segredo) return false;
  return iguais(cabecalho.slice(7), createHmac("sha256", segredo).update(corpo, "utf8").digest("hex"));
}

const VALIDADE_S = 5 * 60;

/** TikTok: `TikTok-Signature: t=<segundos>,s=<hex>`, HMAC de `t.corpo` com o segredo do app. */
export function assinaturaDoTikTok(
  corpo: string,
  cabecalho: string | null,
  segredo: string,
  agora = Date.now(),
): boolean {
  if (!cabecalho || !segredo) return false;
  const partes = new Map(
    cabecalho.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const;
    }),
  );
  const t = partes.get("t") ?? "";
  const s = partes.get("s") ?? "";
  if (!/^\d{10}$/.test(t) || !s) return false;
  // Entrega antiga reapresentada por terceiro não vale.
  if (Math.abs(agora / 1000 - Number(t)) > VALIDADE_S) return false;
  return iguais(s, createHmac("sha256", segredo).update(`${t}.${corpo}`, "utf8").digest("hex"));
}

/** Telegram: não assina o corpo; devolve o segredo que NÓS demos ao registrar o robô. */
export const CABECALHO_DO_TELEGRAM = "x-telegram-bot-api-secret-token";
export function segredoDoTelegram(cabecalho: string | null, segredo: string | null): boolean {
  return Boolean(cabecalho && segredo && segredo.length >= 16 && iguais(cabecalho, segredo));
}
