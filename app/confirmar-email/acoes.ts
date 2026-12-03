"use server";

import { headers } from "next/headers";

import { audit } from "@/lib/audit";
import { enviarLinkDeConfirmacao, type ResultadoDoEnvio } from "@/lib/auth/confirmacao-de-email";
import { createClient } from "@/lib/supabase/server";

/**
 * Manda (ou manda de novo) o link de confirmação para o e-mail da conta DA
 * SESSÃO. Não recebe nada do navegador: nem id, nem endereço. O intervalo
 * mínimo entre envios mora em `enviarLinkDeConfirmacao`.
 */
export async function enviarLinkDeNovo(): Promise<ResultadoDoEnvio> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, motivo: "sem_conta" };

  const r = await enviarLinkDeConfirmacao(user.id);
  if (r.ok && !r.ja_confirmado) {
    const hdrs = await headers();
    await audit({
      action: "auth.email_confirmacao_enviada",
      actorUserId: user.id,
      metadata: {},
      requestId: hdrs.get("x-request-id"),
    });
  }
  return r;
}
