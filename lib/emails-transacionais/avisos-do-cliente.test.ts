import { describe, expect, it, vi } from "vitest";

import type { DepsDosEmails } from "@/lib/emails-transacionais/aplicar";
import {
  avisosPelaData,
  enviarAvisosDoCliente,
  type AssinaturaDoAviso,
} from "@/lib/emails-transacionais/avisos-do-cliente";

const AGORA = Date.parse("2027-01-10T15:00:00Z"); // 12h em Brasília
const ha = (horas: number) => new Date(AGORA - horas * 3_600_000).toISOString();

const base: AssinaturaDoAviso = {
  organization_id: "org-1",
  plan_type: "impulso",
  status: "active",
  billing_type: "CREDIT_CARD",
  billing_cycle: "monthly",
  contracted_amount_cents: 14990,
  contracted_at: ha(24 * 60),
  current_period_start: ha(24 * 60),
  current_period_end: ha(-24 * 20),
  updated_at: ha(24 * 20),
  canceled_at: null,
  asaas_subscription_id: "sub_1",
  asaas_payment_id: "pay_1",
};

function montar(
  o: {
    pendente?: boolean;
    fatura?: string | null;
    whatsapp?: boolean;
    emailDePlano?: boolean;
    valorPago?: number | null;
    envioFalha?: boolean;
    agora?: number;
  } = {},
) {
  const livro = new Set<string>();
  const enviar = vi.fn<DepsDosEmails["enviar"]>(async () =>
    o.envioFalha ? { ok: false, error: "fora" } : { ok: true },
  );
  const confirmarEmail = vi.fn(async (..._a: unknown[]) => ({ ok: true as const }));
  const d = {
    db: {
      destinatario: async () => ({
        userId: "u1",
        email: "ana@x.com",
        nome: "Ana Souza",
        emailPendente: o.pendente ?? false,
      }),
      jaEnviou: async (_o: string, k: string) => livro.has(k),
      reservar: async (e: { dedupeKey: string }) => {
        if (livro.has(e.dedupeKey)) return "ja_registrado" as const;
        livro.add(e.dedupeKey);
        return "reservado" as const;
      },
      devolver: async (_o: string, k: string) => void livro.delete(k),
    },
    enviar,
    confirmarEmail,
    marca: async () => ({ nome: "Loja", accent: "#000000", accentFg: "#ffffff", logoUrl: null }),
    contato: async () => ({ email: "s@x.com", whatsapp: "5512981667389" }),
    urlDoApp: "https://app.x.com",
    agora: () => new Date(o.agora ?? AGORA),
  } as unknown as DepsDosEmails;
  const ler = {
    fatura: async () =>
      o.fatura === null ? null : { url: o.fatura ?? "https://www.asaas.com/i/abc" },
    valorPago: async () => o.valorPago ?? null,
    jaConectouWhatsapp: async () => o.whatsapp ?? false,
    emailDePlanoDesde: async () => o.emailDePlano ?? false,
  };
  const rodar = (a: Partial<AssinaturaDoAviso>) =>
    enviarAvisosDoCliente(d, [{ ...base, ...a }], ler);
  return { rodar, enviar, confirmarEmail };
}

describe("quando cada aviso cabe", () => {
  const casos: [string, Partial<AssinaturaDoAviso>, string[]][] = [
    ["assinatura antiga e em dia", {}, []],
    ["Pix de 1 hora", { status: "pending", billing_type: "PIX", contracted_at: ha(1) }, []],
    ["Pix de 3 horas", { status: "pending", billing_type: "PIX", contracted_at: ha(3) }, ["pix_pendente"]],
    ["Pix de 3 dias", { status: "pending", billing_type: "PIX", contracted_at: ha(72) }, []],
    ["cartão pendente não é Pix", { status: "pending", contracted_at: ha(3) }, []],
    ["1 dia de conta", { status: "trialing", contracted_at: ha(30), current_period_end: ha(-138) }, ["confirmar_email"]],
    ["teste a 40h do fim", { status: "trialing", contracted_at: ha(128), current_period_end: ha(-40) }, ["teste_acabando"]],
    ["teste a 3 dias do fim", { status: "trialing", contracted_at: ha(125), current_period_end: ha(-72) }, []],
    ["pagou há 1 hora", { current_period_start: ha(15), updated_at: ha(1) }, ["pagamento_recebido"]],
    ["atrasou hoje", { status: "past_due", updated_at: ha(2) }, ["pagamento_atrasado"]],
    ["atraso de 3 dias", { status: "past_due", updated_at: ha(74) }, ["pagamento_atrasado_2"]],
    ["Pix nunca pago não insiste", { status: "past_due", billing_type: "PIX", asaas_payment_id: null, updated_at: ha(74) }, []],
    ["cancelada", { status: "past_due", canceled_at: ha(1), updated_at: ha(2) }, []],
    ["plano combinado, sem Asaas", { status: "trialing", asaas_subscription_id: null, contracted_at: ha(30) }, []],
  ];
  it.each(casos)("%s", (_n, a, esperado) => {
    expect(avisosPelaData({ ...base, ...a }, AGORA)).toEqual(esperado);
  });
});

describe("enviar", () => {
  it("cada aviso sai uma vez só, e o WhatsApp de suporte vai em todos", async () => {
    const m = montar();
    const a = { status: "past_due", updated_at: ha(2) };
    expect(await m.rodar(a)).toEqual({ enviados: 1, falhas: 0 });
    expect(await m.rodar(a)).toEqual({ enviados: 0, falhas: 0 });
    const e = m.enviar.mock.calls[0]![0];
    expect(e.subject).toBe("Não recebemos o pagamento do seu plano Impulso");
    expect(e.text).toContain("no seu cartão");
    expect(e.text).toContain("https://www.asaas.com/i/abc");
    expect(e.text).toContain("https://wa.me/5512981667389");
  });

  it("Pix não pago leva o link da fatura; sem o link, espera a próxima rodada", async () => {
    const a = { status: "pending", billing_type: "PIX", contracted_at: ha(3), asaas_payment_id: null };
    const sem = montar({ fatura: null });
    expect(await sem.rodar(a)).toEqual({ enviados: 0, falhas: 0 });
    const com = montar({ pendente: true });
    expect((await com.rodar(a)).enviados).toBe(1);
    expect(com.enviar.mock.calls[0]![0].text).toContain("https://www.asaas.com/i/abc");
  });

  it("recibo não repete o e-mail do plano no primeiro pagamento", async () => {
    const a = { current_period_start: ha(15), updated_at: ha(1) };
    expect((await montar({ emailDePlano: true }).rodar(a)).enviados).toBe(0);
    expect((await montar({ pendente: true }).rodar(a)).enviados).toBe(0);
    const m = montar();
    expect((await m.rodar(a)).enviados).toBe(1);
    expect(m.enviar.mock.calls[0]![0].subject).toBe("Pagamento confirmado: plano Impulso");
  });

  it("o recibo mostra o que entrou, não o valor do contrato (run-11, PG-6)", async () => {
    const a = { current_period_start: ha(15), updated_at: ha(1) };
    const m = montar({ valorPago: 12990 });
    await m.rodar(a);
    expect(m.enviar.mock.calls[0]![0].text).toContain("Valor: R$\u00a0129,90");
  });

  it("descida agendada paga adiantada: recibo do plano novo, com a data (run-11, PG-6)", async () => {
    const a = {
      current_period_start: ha(-24 * 5),
      current_period_end: ha(-24 * 35),
      updated_at: ha(1),
      troca_tipo: "downgrade",
      troca_plano: "essencial",
      troca_efetiva_em: ha(-24 * 5),
    };
    const m = montar({ valorPago: 8990 });
    await m.rodar(a);
    const texto = m.enviar.mock.calls[0]![0].text;
    expect(texto).toContain("Valor: R$\u00a089,90");
    expect(texto).toContain("já é do plano Essencial, que passa a valer em 15/01/2027");
    // Sem resposta do Asaas, melhor sem valor do que com o do plano maior.
    const sem = montar({ valorPago: null });
    await sem.rodar(a);
    expect(sem.enviar.mock.calls[0]![0].text).not.toContain("149,90");
  });

  it("sem saber a forma de pagamento, o atraso não culpa o cartão (run-11, PG-6)", async () => {
    const m = montar();
    await m.rodar({ status: "past_due", updated_at: ha(2), billing_type: null });
    expect(m.enviar.mock.calls[0]![0].text).not.toContain("cartão");
  });

  it("lembra de confirmar o e-mail só quem ainda não confirmou", async () => {
    const a = { status: "trialing", contracted_at: ha(30), current_period_end: ha(-138) };
    const falta = montar({ pendente: true });
    await falta.rodar(a);
    await falta.rodar(a);
    expect(falta.confirmarEmail).toHaveBeenCalledTimes(1);
    expect(falta.confirmarEmail).toHaveBeenCalledWith("u1", { lembrete: true });
    const ok = montar();
    await ok.rodar(a);
    expect(ok.confirmarEmail).not.toHaveBeenCalled();
  });

  it("WhatsApp: só para quem nunca conectou", async () => {
    const a = { status: "trialing", contracted_at: ha(50), current_period_end: ha(-118) };
    const falta = montar();
    await falta.rodar(a);
    expect(falta.enviar.mock.calls[0]![0].subject).toBe("Ana, falta conectar o seu WhatsApp");
    const ja = montar({ whatsapp: true });
    await ja.rodar(a);
    expect(ja.enviar).not.toHaveBeenCalled();
  });

  it("de madrugada não envia; envio que falha volta na próxima rodada", async () => {
    const a = { status: "past_due", updated_at: ha(2) };
    const noite = montar({ agora: Date.parse("2027-01-10T06:00:00Z") });
    expect(await noite.rodar(a)).toEqual({ enviados: 0, falhas: 0 });
    const falha = montar({ envioFalha: true });
    expect((await falha.rodar(a)).falhas).toBe(1);
    expect((await falha.rodar(a)).falhas).toBe(1);
  });
});
