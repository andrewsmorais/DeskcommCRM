import { describe, expect, it, vi } from "vitest";

import type { DepsDosEmails } from "@/lib/emails-transacionais/aplicar";
import {
  enviarLembretesDePix,
  marcoDoLembrete,
  type AssinaturaNoPix,
} from "@/lib/emails-transacionais/lembrete-pix";

const assinatura: AssinaturaNoPix = {
  organization_id: "org-1",
  plan_type: "essencial",
  contracted_amount_cents: 9700,
  current_period_end: "2027-01-10T00:00:00.000Z",
  asaas_subscription_id: "sub_1",
};

function deps(agora: string) {
  const livro = new Set<string>();
  const enviar = vi.fn<DepsDosEmails["enviar"]>(async () => ({ ok: true }));
  const d = {
    db: {
      destinatario: async () => ({ userId: "u1", email: "maria@exemplo.com", nome: "Maria Silva" }),
      jaEnviou: async (_o: string, k: string) => livro.has(k),
      reservar: async (e: { dedupeKey: string }) => {
        if (livro.has(e.dedupeKey)) return "ja_registrado" as const;
        livro.add(e.dedupeKey);
        return "reservado" as const;
      },
      devolver: async (_o: string, k: string) => void livro.delete(k),
    },
    enviar,
    marca: async () => ({ nome: "Loja", accent: "#000000", accentFg: "#ffffff", logoUrl: null }),
    contato: async () => ({ email: "", whatsapp: "" }),
    urlDoApp: "https://app.exemplo.com",
    agora: () => new Date(agora),
  } as unknown as DepsDosEmails;
  return { d, enviar };
}

const semFatura = async () => null;

describe("aviso de vencimento do Pix", () => {
  it("cai em 7 dias, 5 dias e no dia", () => {
    expect([8, 7, 6, 5, 4, 3, 1, 0, -1].map(marcoDoLembrete)).toEqual([
      null, 7, 7, 5, 5, null, null, 0, null,
    ]);
  });

  it("manda uma vez por marco, com o link para pagar", async () => {
    const { d, enviar } = deps("2027-01-03T13:00:00Z");
    expect(await enviarLembretesDePix(d, [assinatura], semFatura)).toEqual({ enviados: 1, falhas: 0 });
    expect(await enviarLembretesDePix(d, [assinatura], semFatura)).toEqual({ enviados: 0, falhas: 0 });
    const email = enviar.mock.calls[0]![0];
    expect(email.subject).toBe("Seu plano Essencial vence em 7 dias");
    expect(email.text).toContain("https://app.exemplo.com/app/settings/billing");
    expect(email.text).toContain("10/01/2027");
  });

  it("no dia diz que vence hoje e usa o link da fatura", async () => {
    const { d, enviar } = deps("2027-01-10T13:00:00Z");
    await enviarLembretesDePix(d, [assinatura], async () => ({
      paga: false,
      url: "https://www.asaas.com/i/abc",
      valorEmCentavos: 9700,
    }));
    expect(enviar.mock.calls[0]![0].subject).toBe("Seu plano Essencial vence hoje");
    expect(enviar.mock.calls[0]![0].text).toContain("https://www.asaas.com/i/abc");
  });

  it("não cobra quem já pagou nem manda antes das 9h de Brasília", async () => {
    const pago = deps("2027-01-03T13:00:00Z");
    await enviarLembretesDePix(pago.d, [assinatura], async () => ({
      paga: true,
      url: null,
      valorEmCentavos: null,
    }));
    expect(pago.enviar).not.toHaveBeenCalled();
    const cedo = deps("2027-01-03T10:00:00Z");
    await enviarLembretesDePix(cedo.d, [assinatura], semFatura);
    expect(cedo.enviar).not.toHaveBeenCalled();
  });
});
