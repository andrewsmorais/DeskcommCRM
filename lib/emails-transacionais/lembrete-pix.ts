/**
 * Aviso de vencimento de quem paga por Pix: 7 dias antes, 5 dias antes e no dia.
 *
 * "Não pagou" vem da própria assinatura: quando a fatura é paga, o webhook da
 * página de vendas empurra `current_period_end` para o ciclo seguinte, e ela sai
 * sozinha desta janela. O Asaas é consultado só para achar o link daquela fatura
 * (e para calar o aviso se ela já consta como paga e o webhook atrasou).
 */
import { planoComercial } from "@/lib/billing/catalogo";
import { entregar, type DepsDosEmails } from "@/lib/emails-transacionais/aplicar";
import { montarLembreteDeVencimento } from "@/lib/emails-transacionais/modelos";

export type CobrancaDoCiclo = { paga: boolean; url: string | null; valorEmCentavos: number | null };

export type AssinaturaNoPix = {
  organization_id: string;
  plan_type: string | null;
  contracted_amount_cents: number | null;
  current_period_end: string;
  asaas_subscription_id: string | null;
};

/** Qual dos três avisos cabe hoje. A folga de um dia cobre uma rodada perdida. */
export function marcoDoLembrete(diasQueFaltam: number): 7 | 5 | 0 | null {
  if (diasQueFaltam === 7 || diasQueFaltam === 6) return 7;
  if (diasQueFaltam === 5 || diasQueFaltam === 4) return 5;
  return diasQueFaltam === 0 ? 0 : null;
}

const FUSO = "America/Sao_Paulo";

export function hojeNoBrasil(agora: Date): { dia: string; hora: number } {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(agora);
  const hora = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: FUSO, hour: "2-digit", hourCycle: "h23" }).format(
      agora,
    ),
  );
  return { dia, hora };
}

export async function enviarLembretesDePix(
  deps: DepsDosEmails,
  assinaturas: AssinaturaNoPix[],
  cobranca: (subscriptionId: string, vencimento: string) => Promise<CobrancaDoCiclo | null>,
): Promise<{ enviados: number; falhas: number }> {
  const { dia, hora } = hojeNoBrasil(deps.agora());
  let enviados = 0;
  let falhas = 0;
  // Ninguém recebe cobrança de madrugada.
  if (hora < 9) return { enviados, falhas };

  for (const a of assinaturas) {
    // O vencimento é um dia do calendário, gravado à meia-noite UTC.
    const vencimento = a.current_period_end.slice(0, 10);
    const dias = Math.round((Date.parse(vencimento) - Date.parse(dia)) / 86_400_000);
    const marco = marcoDoLembrete(dias);
    const plano = planoComercial(a.plan_type ?? "");
    if (marco === null || !plano) continue;
    try {
      const chave = `lembrete_pix:${vencimento}:${marco}`;
      if (await deps.db.jaEnviou(a.organization_id, chave)) continue;
      const fatura = a.asaas_subscription_id
        ? await cobranca(a.asaas_subscription_id, vencimento)
        : null;
      if (fatura?.paga) continue;
      const quem = await deps.db.destinatario(a.organization_id, null);
      if (!quem) continue;
      const marca = await deps.marca(a.organization_id);
      const r = await entregar(deps, {
        org: a.organization_id,
        tipo: "lembrete_vencimento",
        dedupeKey: chave,
        // Aviso de cobrança não muda o histórico de planos.
        planType: null,
        quem,
        marca,
        montar: () =>
          montarLembreteDeVencimento({
            marca,
            nome: quem.nome?.trim().split(/\s+/)[0] || null,
            plano,
            diasQueFaltam: dias,
            vencimento: new Date(`${vencimento}T00:00:00.000Z`),
            valorEmCentavos: fatura?.valorEmCentavos ?? a.contracted_amount_cents,
            linkDePagamento: fatura?.url ?? `${deps.urlDoApp}/app/settings/billing`,
          }),
      });
      if (r.status === "ok") enviados++;
      else if (r.status === "retry") falhas++;
    } catch {
      falhas++;
    }
  }
  return { enviados, falhas };
}
