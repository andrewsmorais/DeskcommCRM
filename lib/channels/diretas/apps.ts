/**
 * O app da instalação em cada rede. Vem de Admin › Redes sociais
 * (`platform_config`, segredo cifrado), com o `.env` como piso.
 */
import { createHmac } from "node:crypto";

import { chaveDeAssinatura, ROTULOS_DE_ASSINATURA } from "@/lib/auth/chave-de-assinatura";
import { valorDaInstalacao } from "@/lib/instalacao/config";

export interface AppDaRede {
  id: string;
  segredo: string;
  /** Só TikTok: o link de autorização que o portal deles monta, com as permissões. */
  linkDeAutorizacao: string | null;
}

async function ler(chave: string): Promise<string> {
  return ((await valorDaInstalacao(chave)).valor ?? "").trim();
}

/** `null` = o dono da plataforma ainda não cadastrou o app desta rede. */
export async function appDaRede(rede: "instagram" | "tiktok"): Promise<AppDaRede | null> {
  if (rede === "instagram") {
    const [id, segredo] = await Promise.all([ler("INSTAGRAM_APP_ID"), ler("INSTAGRAM_APP_SECRET")]);
    return id && segredo ? { id, segredo, linkDeAutorizacao: null } : null;
  }
  const [id, segredo, link] = await Promise.all([
    ler("TIKTOK_APP_ID"),
    ler("TIKTOK_APP_SECRET"),
    ler("TIKTOK_LINK_DE_AUTORIZACAO"),
  ]);
  return id && segredo && link ? { id, segredo, linkDeAutorizacao: link } : null;
}

/**
 * O "token de verificação" que a Meta pede ao cadastrar o webhook. Derivado da chave
 * de assinatura da instalação: o dono copia da tela e não precisa inventar nem guardar.
 */
export function tokenDeVerificacao(): string {
  const chave = chaveDeAssinatura(ROTULOS_DE_ASSINATURA.webhookDoInstagram);
  if (!chave) return "";
  return createHmac("sha256", chave).update("verificacao").digest("hex").slice(0, 32);
}
