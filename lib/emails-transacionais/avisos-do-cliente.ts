/**
 * Os avisos que dependem do TEMPO, e não de um evento: o que aconteceu (ou deixou
 * de acontecer) desde a contratação. Um cron de hora em hora olha as assinaturas
 * e `avisoDaVez` diz qual cabe. Cada aviso sai uma vez só (chave no livro) e tem
 * uma janela: assinatura antiga não recebe aviso atrasado.
 *
 *   Pix gerado e não pago ........ 2 horas depois
 *   e-mail não confirmado ........ 1 dia depois
 *   WhatsApp não conectado ....... 2 dias depois
 *   teste grátis acabando ........ 2 dias antes da primeira cobrança (cartão)
 *   pagamento recebido ........... a cada pagamento
 *   pagamento que não entrou ..... no atraso e 3 dias depois
 *
 * O vencimento do Pix mora em `lembrete-pix.ts`.
 */
import { planoComercial, type PlanoComercial } from "@/lib/billing/catalogo";
import {
  entregar,
  type DepsDosEmails,
  type Destinatario,
  type TipoDeEmail,
} from "@/lib/emails-transacionais/aplicar";
import { hojeNoBrasil } from "@/lib/emails-transacionais/lembrete-pix";
import {
  montarPagamentoAtrasado,
  montarPagamentoRecebido,
  montarPixPendente,
  montarTesteAcabando,
  montarWhatsappNaoConectado,
  type CicloDeCobranca,
  type EmailMontado,
} from "@/lib/emails-transacionais/modelos";

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

export type AssinaturaDoAviso = {
  organization_id: string;
  plan_type: string | null;
  status: string | null;
  billing_type: string | null;
  billing_cycle: string | null;
  contracted_amount_cents: number | null;
  contracted_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  updated_at: string | null;
  canceled_at: string | null;
  asaas_subscription_id: string | null;
  asaas_payment_id: string | null;
  troca_tipo?: string | null;
  troca_plano?: string | null;
  troca_efetiva_em?: string | null;
};

export type Aviso =
  | "pix_pendente"
  | "confirmar_email"
  | "whatsapp_nao_conectado"
  | "teste_acabando"
  | "pagamento_recebido"
  | "pagamento_atrasado"
  | "pagamento_atrasado_2";

/** O que o cron precisa além do que os outros e-mails já usam. */
export type LeiturasDosAvisos = {
  /** A fatura em aberto. `null` = não há, ou o Asaas não respondeu. */
  fatura(organizationId: string): Promise<{ url: string } | null>;
  /** Quanto entrou neste pagamento, em centavos. `null` = o Asaas não respondeu. */
  valorPago(pagamentoId: string): Promise<number | null>;
  /** Algum número já foi conectado nesta organização? */
  jaConectouWhatsapp(organizationId: string): Promise<boolean>;
  /** Algum e-mail de plano saiu desde este instante? */
  emailDePlanoDesde(organizationId: string, desde: string): Promise<boolean>;
};

/** Há quanto tempo, em ms; sem data, nunca cai em janela nenhuma. */
function desde(v: string | null, agora: number): number {
  const t = v ? Date.parse(v) : Number.NaN;
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : agora - t;
}

/** Quais avisos cabem agora, só pelas datas e pela situação. */
export function avisosPelaData(a: AssinaturaDoAviso, agora: number): Aviso[] {
  // Plano combinado sem Asaas não tem cobrança; cancelada não recebe mais nada.
  if (!a.asaas_subscription_id || a.canceled_at) return [];
  const idade = desde(a.contracted_at, agora);
  const avisos: Aviso[] = [];

  if (a.status === "pending" && a.billing_type === "PIX") {
    if (idade >= 2 * HORA_MS && idade < 2 * DIA_MS) avisos.push("pix_pendente");
    return avisos;
  }
  if (a.status === "past_due") {
    const atraso = desde(a.updated_at, agora);
    if (atraso >= 0 && atraso < 2 * DIA_MS) avisos.push("pagamento_atrasado");
    // Quem nunca pagou o primeiro Pix já recebeu dois avisos: não insistir.
    const nuncaPagouPix = a.billing_type === "PIX" && !a.asaas_payment_id;
    if (atraso >= 3 * DIA_MS && atraso < 5 * DIA_MS && !nuncaPagouPix)
      avisos.push("pagamento_atrasado_2");
    return avisos;
  }
  if (a.status !== "trialing" && a.status !== "active") return avisos;

  if (idade >= DIA_MS && idade < 4 * DIA_MS) avisos.push("confirmar_email");
  if (idade >= 2 * DIA_MS && idade < 5 * DIA_MS) avisos.push("whatsapp_nao_conectado");
  if (a.status === "trialing" && a.billing_type === "CREDIT_CARD") {
    const falta = -desde(a.current_period_end, agora);
    if (falta > 12 * HORA_MS && falta <= 2 * DIA_MS) avisos.push("teste_acabando");
  }
  if (
    a.status === "active" &&
    a.asaas_payment_id &&
    // Meia hora de folga: no primeiro pagamento, o e-mail do plano sai antes.
    desde(a.updated_at, agora) >= HORA_MS / 2 &&
    desde(a.updated_at, agora) < 3 * DIA_MS &&
    desde(a.current_period_start, agora) < 35 * DIA_MS
  )
    avisos.push("pagamento_recebido");
  return avisos;
}

const TIPO: Record<Aviso, TipoDeEmail> = {
  pix_pendente: "pix_pendente",
  confirmar_email: "confirmar_email",
  whatsapp_nao_conectado: "whatsapp_nao_conectado",
  teste_acabando: "teste_acabando",
  pagamento_recebido: "pagamento_recebido",
  pagamento_atrasado: "pagamento_atrasado",
  pagamento_atrasado_2: "pagamento_atrasado",
};

function chaveDoAviso(aviso: Aviso, a: AssinaturaDoAviso): string {
  // Pagamento se repete a cada ciclo; o resto é uma vez por contratação.
  const porCiclo = aviso.startsWith("pagamento_");
  return `${aviso}:${a.asaas_subscription_id}${porCiclo ? `:${(a.current_period_start ?? "").slice(0, 10)}` : ""}`;
}

const CICLOS = ["monthly", "quarterly", "yearly"];

function data(v: string | null): Date | null {
  const t = v ? Date.parse(v) : Number.NaN;
  return Number.isNaN(t) ? null : new Date(t);
}

/** O período pago já é o da descida de plano, que ainda não começou? */
function descidaPagaAdiantada(
  a: AssinaturaDoAviso,
  agora: number,
): { plano: PlanoComercial; em: Date } | null {
  const novo = a.troca_tipo === "downgrade" ? planoComercial(a.troca_plano ?? "") : null;
  const em = data(a.troca_efetiva_em ?? null);
  if (!novo || !em || em.getTime() <= agora) return null;
  const inicio = (a.current_period_start ?? "").slice(0, 10);
  return inicio >= em.toISOString().slice(0, 10) ? { plano: novo, em } : null;
}

async function prepararEmail(
  deps: DepsDosEmails,
  ler: LeiturasDosAvisos,
  aviso: Exclude<Aviso, "confirmar_email">,
  a: AssinaturaDoAviso,
  plano: PlanoComercial,
  quem: Destinatario,
  marca: Awaited<ReturnType<DepsDosEmails["marca"]>>,
): Promise<(() => EmailMontado) | null> {
  const org = a.organization_id;
  const base = {
    marca,
    nome: quem.nome?.trim().split(/\s+/)[0] || null,
    plano,
    urlDoApp: deps.urlDoApp,
    resumo: {
      ciclo: CICLOS.includes(a.billing_cycle ?? "") ? (a.billing_cycle as CicloDeCobranca) : null,
      valorEmCentavos: a.contracted_amount_cents,
      proximaCobranca: data(a.current_period_end),
      forma:
        a.billing_type === "PIX" || a.billing_type === "CREDIT_CARD"
          ? (a.billing_type as "PIX" | "CREDIT_CARD")
          : null,
    },
  };
  switch (aviso) {
    case "pix_pendente": {
      // Sem o link não há o que pagar; a próxima rodada tenta de novo.
      const fatura = await ler.fatura(org);
      return fatura ? () => montarPixPendente({ ...base, link: fatura.url }) : null;
    }
    case "whatsapp_nao_conectado":
      if (quem.emailPendente || (await ler.jaConectouWhatsapp(org))) return null;
      return () => montarWhatsappNaoConectado(base);
    case "teste_acabando":
      return () => montarTesteAcabando(base);
    case "pagamento_recebido":
      // O e-mail do plano já é o recibo do primeiro pagamento; e quem ainda não
      // confirmou o e-mail recebe os dois juntos quando confirmar.
      if (quem.emailPendente) return null;
      if (!a.current_period_start || (await ler.emailDePlanoDesde(org, a.current_period_start)))
        return null;
      {
        // O recibo diz o que ENTROU: numa descida agendada paga adiantada, o
        // contratado ainda é o do plano maior.
        const descida = descidaPagaAdiantada(a, deps.agora().getTime());
        const pago = a.asaas_payment_id ? await ler.valorPago(a.asaas_payment_id) : null;
        return () =>
          montarPagamentoRecebido({
            ...base,
            plano: descida?.plano ?? plano,
            valeAPartirDe: descida?.em ?? null,
            resumo: {
              ...base.resumo,
              valorEmCentavos: pago ?? (descida ? null : base.resumo.valorEmCentavos),
            },
          });
      }
    case "pagamento_atrasado":
    case "pagamento_atrasado_2": {
      const fatura = await ler.fatura(org);
      return () =>
        montarPagamentoAtrasado({
          ...base,
          nuncaPagou: !a.asaas_payment_id,
          link: fatura?.url ?? `${deps.urlDoApp}/app/settings/billing`,
        });
    }
  }
}

export async function enviarAvisosDoCliente(
  deps: DepsDosEmails,
  assinaturas: AssinaturaDoAviso[],
  ler: LeiturasDosAvisos,
): Promise<{ enviados: number; falhas: number }> {
  let enviados = 0;
  let falhas = 0;
  const { hora } = hojeNoBrasil(deps.agora());
  // Nada de madrugada: as janelas têm folga para esperar o dia.
  if (hora < 8 || hora >= 21) return { enviados, falhas };

  for (const a of assinaturas) {
    const plano = planoComercial(a.plan_type ?? "");
    if (!plano) continue;
    for (const aviso of avisosPelaData(a, deps.agora().getTime())) {
      const org = a.organization_id;
      const dedupeKey = chaveDoAviso(aviso, a);
      try {
        if (await deps.db.jaEnviou(org, dedupeKey)) continue;
        const quem = await deps.db.destinatario(org, null);
        if (!quem) continue;

        if (aviso === "confirmar_email") {
          if (!quem.emailPendente) continue;
          const reserva = await deps.db.reservar({
            organizationId: org,
            tipo: "confirmar_email",
            dedupeKey,
            planType: null,
            userId: quem.userId,
          });
          if (reserva === "ja_registrado") continue;
          const r = await deps.confirmarEmail(quem.userId, { lembrete: true });
          if (r.ok) enviados++;
          else {
            await deps.db.devolver(org, dedupeKey);
            if (r.motivo === "falha_no_envio") falhas++;
          }
          continue;
        }

        const marca = await deps.marca(org);
        const montar = await prepararEmail(deps, ler, aviso, a, plano, quem, marca);
        if (!montar) continue;
        const r = await entregar(deps, {
          org,
          tipo: TIPO[aviso],
          dedupeKey,
          // Aviso não muda o histórico de planos.
          planType: null,
          quem,
          marca,
          montar,
        });
        if (r.status === "ok") enviados++;
        else if (r.status === "retry") falhas++;
      } catch {
        falhas++;
      }
    }
  }
  return { enviados, falhas };
}
