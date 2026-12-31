import { describe, expect, it, vi } from "vitest";
import type { MarcaDeSaida } from "@/lib/branding/saida";
import type { EventRow } from "@/lib/event-log/dispatcher";
import {
  aplicaEmailTransacional,
  type AssinaturaLida,
  type DepsDosEmails,
} from "@/lib/emails-transacionais/aplicar";

const marca = {
  nome: "ChatAI Online",
  logoUrl: null,
  accent: "#2563eb",
  accentFg: "#ffffff",
  origens: { nome: "padrao", cor: "padrao" },
} as unknown as MarcaDeSaida;

const ORG = "00000000-0000-4000-8000-000000000001";
const agora = new Date("2026-10-28T12:00:00Z");

function evento(event_type: string, payload: Record<string, unknown> = {}): EventRow {
  return {
    id: "evt-1",
    organization_id: ORG,
    event_type,
    entity_kind: "x",
    entity_id: null,
    payload,
    metadata: {},
    consumed_by: [],
    attempts: 0,
  };
}

function montar(o: {
  assinatura?: Partial<AssinaturaLida> | null;
  ultimoPlano?: string | null;
  destinatario?: boolean;
  emailPendente?: boolean;
  confirmacao?: { ok: true } | { ok: false; motivo: string };
  jaRegistrado?: boolean;
  /** As boas-vindas já saíram para esta organização. */
  jaDeuBoasVindas?: boolean;
  envio?: { ok: true } | { ok: false; error: string };
}) {
  const reservas: unknown[] = [];
  const devolvidas: string[] = [];
  const enviar = vi.fn(
    async (_a: { to: string; subject: string; tipo: string }) => o.envio ?? { ok: true as const },
  );
  const confirmarEmail = vi.fn(async (_id: string) => o.confirmacao ?? { ok: true as const });
  const deps: DepsDosEmails = {
    db: {
      destinatario: async () =>
        o.destinatario === false ? null : {
              userId: "u1",
              email: "ana@x.com",
              nome: "Ana Souza",
              emailPendente: o.emailPendente ?? false,
            },
      assinatura: async () =>
        o.assinatura === null
          ? null
          : {
              plan_type: "essencial",
              status: "active",
              billing_cycle: "monthly",
              contracted_amount_cents: 19700,
              expires_at: null,
              current_period_end: null,
              ...o.assinatura,
            },
      ultimoPlano: async () => o.ultimoPlano ?? null,
      jaEnviou: async () => o.jaDeuBoasVindas ?? false,
      reservar: async (e) => {
        reservas.push(e);
        return o.jaRegistrado ? "ja_registrado" : "reservado";
      },
      devolver: async (_org, key) => {
        devolvidas.push(key);
      },
    },
    enviar,
    confirmarEmail,
    marca: async () => marca,
    contato: async () => ({ email: "suporte@x.com", whatsapp: "5512981667389" }),
    urlDoApp: "https://crm.x.com",
    agora: () => agora,
  };
  return { deps, reservas, devolvidas, enviar, confirmarEmail };
}

describe("aplicaEmailTransacional", () => {
  it("conta nova da página de vendas: o link de confirmação sai na hora", async () => {
    const m = montar({ emailPendente: true });
    const r = await aplicaEmailTransacional(m.deps, evento("conta.a_confirmar", { user_id: "u1" }));
    expect(r.status).toBe("ok");
    expect(m.confirmarEmail).toHaveBeenCalledWith("u1");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("e-mail já confirmado não recebe outro link; falha de envio tenta de novo", async () => {
    const ja = montar({});
    await aplicaEmailTransacional(ja.deps, evento("conta.a_confirmar", { user_id: "u1" }));
    expect(ja.confirmarEmail).not.toHaveBeenCalled();
    const falhou = montar({
      emailPendente: true,
      confirmacao: { ok: false, motivo: "falha_no_envio" },
    });
    const r = await aplicaEmailTransacional(
      falhou.deps,
      evento("conta.a_confirmar", { user_id: "u1" }),
    );
    expect(r.status).toBe("retry");
  });

  it("o e-mail do plano espera a confirmação e sai quando ela acontece", async () => {
    const antes = montar({ emailPendente: true, assinatura: { status: "trialing" } });
    const r = await aplicaEmailTransacional(antes.deps, evento("plano.alterado"));
    expect(r.detail).toBe("aguardando_confirmacao_do_email");
    expect(antes.enviar).not.toHaveBeenCalled();
    expect(antes.reservas).toHaveLength(0);

    const depois = montar({ assinatura: { status: "trialing" } });
    await aplicaEmailTransacional(depois.deps, evento("conta.criada", { user_id: "u1" }));
    const arg = depois.enviar.mock.calls[0]![0] as unknown as { text: string };
    expect(arg.text).toContain("Plano: Essencial");
    expect(arg.text).toContain("E-mail de acesso: ana@x.com");
    expect(arg.text).toContain("https://wa.me/5512981667389");
  });

  it("boas-vindas: envia uma vez, com o primeiro nome", async () => {
    const m = montar({ assinatura: { status: "trialing" } });
    const r = await aplicaEmailTransacional(m.deps, evento("conta.criada", { user_id: "u1" }));
    expect(r.status).toBe("ok");
    expect(m.enviar).toHaveBeenCalledOnce();
    const arg = m.enviar.mock.calls[0]![0];
    expect(arg.subject).toContain("Ana");
    expect(arg.to).toBe("ana@x.com");
  });

  it("quem escolheu plano recebe um e-mail só: boas-vindas com o plano", async () => {
    const m = montar({ assinatura: { status: "trialing", plan_type: "impulso" } });
    await aplicaEmailTransacional(m.deps, evento("conta.criada", { user_id: "u1" }));
    expect(m.reservas[0]).toMatchObject({ dedupeKey: "boas_vindas", planType: "impulso" });
    const arg = m.enviar.mock.calls[0]![0] as unknown as { subject: string; text: string };
    expect(arg.subject).toContain("Bem-vindo");
    expect(arg.subject).toContain("Impulso");
    expect(arg.text).toContain("4 números de WhatsApp");
    expect(arg.text).toContain("https://wa.me/5512981667389");
  });

  it("plano já contado num e-mail: a confirmação da conta não manda outro", async () => {
    const m = montar({ assinatura: { status: "active" }, ultimoPlano: "essencial" });
    const r = await aplicaEmailTransacional(m.deps, evento("conta.criada", { user_id: "u1" }));
    expect(r.detail).toBe("ja_no_email_do_plano");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("pagamento ainda não entrou: espera o plano ativar", async () => {
    for (const status of ["pending", "suspended"] as const) {
      const m = montar({ assinatura: { status } });
      const r = await aplicaEmailTransacional(m.deps, evento("conta.criada", { user_id: "u1" }));
      expect(r.detail).toBe("aguardando_pagamento");
      expect(m.enviar).not.toHaveBeenCalled();
    }
  });

  it("sem plano: só as boas-vindas", async () => {
    const m = montar({ assinatura: null });
    await aplicaEmailTransacional(m.deps, evento("conta.criada", { user_id: "u1" }));
    expect(m.enviar.mock.calls[0]![0].tipo).toBe("boas_vindas");
    expect(m.reservas[0]).toMatchObject({ planType: null });
  });

  it("quem já recebeu as boas-vindas não as lê de novo no e-mail do plano", async () => {
    const m = montar({ jaDeuBoasVindas: true });
    await aplicaEmailTransacional(m.deps, evento("plano.alterado"));
    const arg = m.enviar.mock.calls[0]![0] as unknown as { subject: string; text: string };
    expect(arg.subject).not.toContain("Bem-vindo");
    expect(arg.text).not.toContain("3 passos");
  });

  it("reentrega: ja_registrado não envia de novo", async () => {
    const m = montar({ jaRegistrado: true });
    const r = await aplicaEmailTransacional(m.deps, evento("conta.criada"));
    expect(r).toMatchObject({ status: "skipped", detail: "ja_enviado" });
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("sem destinatário membro: não envia", async () => {
    const m = montar({ destinatario: false });
    const r = await aplicaEmailTransacional(m.deps, evento("conta.criada", { user_id: "intruso" }));
    expect(r.status).toBe("skipped");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("plano.alterado lê o plano do banco, não do payload", async () => {
    const m = montar({ assinatura: { plan_type: "impulso" } });
    await aplicaEmailTransacional(m.deps, evento("plano.alterado", { plan_type: "essencial" }));
    const arg = m.enviar.mock.calls[0]![0];
    expect(arg.tipo).toBe("plano_contratado");
    expect(arg.subject.toLowerCase()).toContain("impulso");
  });

  it("subida de plano vira plano_melhorado", async () => {
    const m = montar({ assinatura: { plan_type: "impulso" }, ultimoPlano: "essencial" });
    await aplicaEmailTransacional(m.deps, evento("plano.alterado"));
    expect(m.enviar.mock.calls[0]![0].tipo).toBe("plano_melhorado");
  });

  it("assinatura não ativa não envia", async () => {
    const m = montar({ assinatura: { status: "suspended" } });
    const r = await aplicaEmailTransacional(m.deps, evento("plano.alterado"));
    expect(r.detail).toBe("assinatura_nao_ativa");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("Escala ativado: números da proposta e contatos, sem valor", async () => {
    const m = montar({
      assinatura: { plan_type: "escala", limites_personalizados: { whatsapp: 10 } },
      ultimoPlano: "impulso",
    });
    const r = await aplicaEmailTransacional(m.deps, evento("plano.alterado"));
    expect(r.status).toBe("ok");
    expect(m.reservas[0]).toMatchObject({ tipo: "escala_ativo", planType: "escala" });
    const arg = m.enviar.mock.calls[0]![0] as unknown as { text: string };
    expect(arg.text).toContain("10 números de WhatsApp");
    expect(arg.text).toContain("(12) 98166-7389");
    expect(arg.text).toContain("suporte@x.com");
    expect(arg.text).not.toContain("R$");
  });

  it("Escala combinado só nos recursos: não anuncia o que foi tirado (run-11, PG-6)", async () => {
    const m = montar({
      assinatura: {
        plan_type: "escala",
        limites_personalizados: { whatsapp: 6, agentes_ia: 3, chatbots: 3, pipelines: 6, usuarios: 6 },
        recursos_desligados: ["follow_up", "api"],
      },
      ultimoPlano: "essencial",
    });
    await aplicaEmailTransacional(m.deps, evento("plano.alterado"));
    const arg = m.enviar.mock.calls[0]![0] as unknown as { tipo: string; text: string };
    expect(arg.tipo).toBe("escala_ativo");
    expect(arg.text).not.toMatch(/follow-up|API/i);
  });

  it("a cobrança da subida diz o dia certo, mesmo perto da renovação (run-11, PG-6)", async () => {
    const texto = async (fim: string) => {
      const m = montar({
        assinatura: {
          plan_type: "essencial",
          current_period_end: fim,
          troca_plano: "impulso",
          troca_tipo: "upgrade",
          troca_valor_cents: 3000,
          troca_pedida_em: "2026-11-19T15:00:00.000Z",
        },
      });
      await aplicaEmailTransacional(m.deps, evento("plano.troca_pedida", { user_id: "u1" }));
      return (m.enviar.mock.calls[0]![0] as unknown as { text: string }).text;
    };
    expect(await texto("2026-12-19T00:00:00.000Z")).toContain("vence em 21/11/2026");
    expect(await texto("2026-11-21T00:00:00.000Z")).toContain("vence em 20/11/2026");
  });

  it("sair do Escala envia o e-mail de plano reduzido, como nos outros planos", async () => {
    const m = montar({ assinatura: { plan_type: "impulso" }, ultimoPlano: "escala" });
    const r = await aplicaEmailTransacional(m.deps, evento("plano.alterado"));
    expect(r.status).toBe("ok");
    expect(m.reservas[0]).toMatchObject({ tipo: "plano_reduzido", planType: "impulso" });
  });

  it("descida agendada: avisa a data, com a troca lida do banco", async () => {
    const m = montar({
      assinatura: {
        plan_type: "escala",
        troca_plano: "impulso",
        troca_tipo: "downgrade",
        troca_efetiva_em: "2026-12-19T00:00:00.000Z",
        troca_pedida_em: "2026-11-19T15:00:00.000Z",
      },
    });
    const r = await aplicaEmailTransacional(
      m.deps,
      evento("plano.troca_pedida", { user_id: "u1" }),
    );
    expect(r.status).toBe("ok");
    expect(m.reservas[0]).toMatchObject({
      tipo: "troca_agendada",
      dedupeKey: "troca_agendada:2026-11-19T15:00:00.000Z",
      planType: null,
    });
  });

  it("subida aguardando pagamento: só link do Asaas vira botão", async () => {
    const m = montar({
      assinatura: {
        plan_type: "essencial",
        troca_plano: "impulso",
        troca_tipo: "upgrade",
        troca_valor_cents: 3000,
        troca_link: "https://evil.example/pague",
        troca_pedida_em: "2026-11-19T15:00:00.000Z",
      },
    });
    const r = await aplicaEmailTransacional(m.deps, evento("plano.troca_pedida", { user_id: "u1" }));
    expect(r.status).toBe("ok");
    expect(m.reservas[0]).toMatchObject({ tipo: "troca_aguardando_pagamento" });
    const enviado = m.enviar.mock.calls[0]![0] as unknown as { html: string };
    expect(enviado.html).not.toContain("evil.example");
  });

  it("troca pedida forjada (sem troca no banco) não envia", async () => {
    const m = montar({ assinatura: { plan_type: "impulso" } });
    const r = await aplicaEmailTransacional(m.deps, evento("plano.troca_pedida", { user_id: "u1" }));
    expect(r.detail).toBe("sem_troca_pedida");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("reembolso forjado (assinatura não suspensa) não envia", async () => {
    const m = montar({ assinatura: { status: "active" } });
    const r = await aplicaEmailTransacional(
      m.deps,
      evento("reembolso.confirmado", { value: 197, payment_id: "pay_1" }),
    );
    expect(r.detail).toBe("sem_estorno_na_assinatura");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("reembolso confirmado envia, com chave por pagamento", async () => {
    const m = montar({ assinatura: { status: "suspended" } });
    const r = await aplicaEmailTransacional(
      m.deps,
      evento("reembolso.confirmado", { value: 197, payment_id: "pay_1", billing_type: "PIX" }),
    );
    expect(r.status).toBe("ok");
    expect(m.reservas[0]).toMatchObject({ dedupeKey: "reembolso:pay_1" });
  });

  it("cancelamento forjado (assinatura não cancelada) não envia", async () => {
    const m = montar({ assinatura: { status: "active" } });
    const r = await aplicaEmailTransacional(m.deps, evento("assinatura.cancelada", { user_id: "u1" }));
    expect(r.detail).toBe("sem_cancelamento");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("cancelamento confirmado envia, com chave pelo fim do período pago", async () => {
    const m = montar({
      assinatura: { status: "canceled", current_period_end: "2026-11-24T12:00:00.000Z" },
    });
    const r = await aplicaEmailTransacional(m.deps, evento("assinatura.cancelada", { user_id: "u1" }));
    expect(r.status).toBe("ok");
    expect(m.enviar.mock.calls[0]![0]).toMatchObject({ tipo: "cancelamento", to: "ana@x.com" });
    expect(m.reservas[0]).toMatchObject({
      tipo: "cancelamento",
      dedupeKey: "cancelamento:2026-11-24T12:00:00.000Z",
    });
  });

  it("reentrega do cancelamento não duplica o e-mail", async () => {
    const m = montar({ assinatura: { status: "canceled" }, jaRegistrado: true });
    const r = await aplicaEmailTransacional(m.deps, evento("assinatura.cancelada", {}));
    expect(r.detail).toBe("ja_enviado");
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("falha de envio devolve a reserva e pede nova tentativa", async () => {
    const m = montar({ envio: { ok: false, error: "send_failed" } });
    const r = await aplicaEmailTransacional(m.deps, evento("conta.criada"));
    expect(r.status).toBe("retry");
    expect(r.retry_at).toBe(new Date(agora.getTime() + 300_000).toISOString());
    expect(m.devolvidas).toEqual(["boas_vindas"]);
  });

  it("e-mail não configurado: consome o evento sem reprocessar", async () => {
    const m = montar({ envio: { ok: false, error: "not_configured" } });
    const r = await aplicaEmailTransacional(m.deps, evento("conta.criada"));
    expect(r).toMatchObject({ status: "skipped", detail: "email_nao_configurado" });
    expect(m.devolvidas).toEqual(["boas_vindas"]);
  });
});
