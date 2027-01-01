/**
 * O recado que precisa chegar a uma pessoa: erro que o assistente não resolveu, elogio e
 * sugestão. Vai por e-mail ao suporte da instalação; sem e-mail configurado, fica só na tela
 * Admin › Perguntas da ajuda, onde a linha já foi gravada. Nunca lança.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { emailDeSuporte } from "@/lib/branding/saida";
import { sendEmail } from "@/lib/email/roteador";
import { logger } from "@/lib/logger";

type Recado = {
  tipo: "erro" | "elogio";
  organizationId: string;
  deQuem: string | null;
  mensagem: string;
  resposta?: string;
};

const html = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");

export async function avisarEquipe(admin: SupabaseClient, r: Recado): Promise<void> {
  try {
    const para = await emailDeSuporte();
    if (!para) return;
    const { data } = await admin.from("organizations").select("display_name").eq("id", r.organizationId).maybeSingle();
    const nomeDaEmpresa = typeof data?.display_name === "string" ? data.display_name : "Empresa";
    const empresa = nomeDaEmpresa.replace(/\s+/g, " ").slice(0, 80);
    const partes: Array<[string, string]> = [
      ["Empresa", empresa],
      ["Quem escreveu", r.deQuem ?? "não informado"],
      [r.tipo === "erro" ? "O que aconteceu" : "Mensagem", r.mensagem],
      ...(r.resposta ? ([["O que o assistente respondeu", r.resposta]] as Array<[string, string]>) : []),
    ];
    const envio = await sendEmail({
      to: para,
      subject: `${r.tipo === "erro" ? "Erro relatado" : "Elogio ou sugestão"}: ${empresa}`,
      text: partes.map(([t, v]) => `${t}:\n${v}`).join("\n\n"),
      html: partes.map(([t, v]) => `<p><strong>${t}</strong><br>${html(v)}</p>`).join(""),
      ...(r.deQuem ? { replyTo: r.deQuem } : {}),
    });
    if (!envio.ok && envio.error !== "not_configured")
      logger.warn("[ajuda] aviso à equipe não saiu", { organization_id: r.organizationId, error: envio.error });
  } catch (err) {
    logger.warn("[ajuda] aviso à equipe falhou", {
      organization_id: r.organizationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
