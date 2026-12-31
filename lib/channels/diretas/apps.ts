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
  /** Instagram e Messenger: a configuração do login. No Instagram, `null` = app antigo. */
  configuracaoId: string | null;
}

const limpo = (v: { valor: string | null }): string => (v.valor ?? "").trim();

/** `null` = o dono da plataforma ainda não cadastrou o app desta rede. */
export async function appDaRede(rede: "instagram" | "facebook" | "tiktok"): Promise<AppDaRede | null> {
  if (rede === "instagram") {
    const [id, segredo, configuracao] = (
      await Promise.all([
        valorDaInstalacao("INSTAGRAM_APP_ID"),
        valorDaInstalacao("INSTAGRAM_APP_SECRET"),
        valorDaInstalacao("INSTAGRAM_CONFIGURACAO_ID"),
      ])
    ).map(limpo);
    return id && segredo
      ? { id, segredo, linkDeAutorizacao: null, configuracaoId: configuracao || null }
      : null;
  }
  if (rede === "facebook") {
    // O mesmo app do Instagram; só a configuração do login é outra.
    const [id, segredo, configuracao] = (
      await Promise.all([
        valorDaInstalacao("INSTAGRAM_APP_ID"),
        valorDaInstalacao("INSTAGRAM_APP_SECRET"),
        valorDaInstalacao("FACEBOOK_CONFIGURACAO_ID"),
      ])
    ).map(limpo);
    return id && segredo && configuracao
      ? { id, segredo, linkDeAutorizacao: null, configuracaoId: configuracao }
      : null;
  }
  const [id, segredo, link] = (
    await Promise.all([
      valorDaInstalacao("TIKTOK_APP_ID"),
      valorDaInstalacao("TIKTOK_APP_SECRET"),
      valorDaInstalacao("TIKTOK_LINK_DE_AUTORIZACAO"),
    ])
  ).map(limpo);
  return id && segredo && link ? { id, segredo, linkDeAutorizacao: link, configuracaoId: null } : null;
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
