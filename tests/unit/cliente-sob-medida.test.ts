// @vitest-environment node
/**
 * POST /api/v1/admin/tenants/sob-medida (pedido do dono, 30/12/2026):
 *   1. empresa → plano → e-mail, nesta ordem, e o e-mail conta o que ficou gravado;
 *   2. plano que falha não manda acesso nenhum;
 *   3. repetir com o plano já ativo não cobra de novo, e o acesso já enviado não repete;
 *   4. CPF errado e o e-mail do próprio dono param antes de criar qualquer coisa.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CHAVE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const passos: string[] = [];
const estado = {
  assinatura: null as Record<string, unknown> | null,
  conviteEnviado: false,
  planoFalha: false,
  leituraFalha: false,
  settings: { plan: "standard" } as Record<string, unknown>,
  convite: null as Record<string, unknown> | null,
};
let emitido: Record<string, unknown> | null = null;

function tabela(nome: string) {
  const b: Record<string, unknown> = {};
  Object.assign(b, {
    select: () => b,
    eq: () => b,
    maybeSingle: async () => ({
      data:
        nome === "organizations" && estado.leituraFalha
          ? null
          : nome === "subscriptions"
          ? estado.assinatura
          : nome === "team_invites"
            ? { email_dispatched: estado.conviteEnviado }
            : { settings: estado.settings },
      error: null,
    }),
    update: (v: Record<string, unknown>) => {
      if (nome === "organizations") estado.settings = v.settings as Record<string, unknown>;
      if (nome === "team_invites") estado.conviteEnviado = v.email_dispatched === true;
      return b;
    },
    upsert: async (v: Record<string, unknown>) => {
      estado.convite = v;
      return { error: null };
    },
    then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r),
  });
  return b;
}

const rpc = vi.fn(async (_n: string, _p: Record<string, unknown>) => {
  passos.push("empresa");
  return {
    data: {
      id: ORG,
      slug: "ana",
      display_name: "Ana Souza",
      created: true,
      invite_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      issued_at: Math.floor(Date.now() / 1000),
    },
    error: null,
  };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc, from: tabela }) }));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/auth/server", () => ({ mfaEmDivida: async () => false }));
vi.mock("@/lib/auth/requirePlatformAdmin", () => ({
  requirePlatformAdminParaEscrita: async () => ({
    user: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", email: "dono@plataforma.com" },
  }),
}));
vi.mock("@/lib/asaas", () => ({ linkDaPrimeiraFatura: async () => "https://www.asaas.com/i/x" }));
vi.mock("@/lib/billing/plano-sob-medida", () => ({
  ativarPlanoSobMedida: async (p: {
    pedido: Record<string, unknown>;
    contato: Record<string, unknown>;
  }) => {
    passos.push("plano");
    if (estado.planoFalha)
      return { ok: false, code: "upstream_unavailable", message: "Asaas fora", status: 503 };
    estado.assinatura = {
      limites_personalizados: p.pedido.limites,
      recursos_desligados: p.pedido.recursos_desligados,
      extras: p.pedido.extras,
      contracted_amount_cents: p.pedido.valor_mensal_cents,
      asaas_subscription_id: "sub_1",
    };
    expect(p.pedido.cpf_cnpj).toBe("52998224725");
    expect(p.contato.telefone).toBe("12988887777");
    return { ok: true, dados: { link_da_fatura: "https://www.asaas.com/i/x" } };
  },
}));
vi.mock("@/lib/auth/issue-invite", () => ({
  issueInvite: async (p: Record<string, unknown> & { mensagem: (c: unknown) => unknown }) => {
    passos.push("acesso");
    const { NEUTROS_DE_SAIDA: _n } = await import("@/lib/branding/saida");
    emitido = {
      ...p,
      email: p.mensagem({
        acceptUrl: "https://crm.exemplo/team/accept-invite/t",
        expiresAt: new Date("2027-01-06T12:00:00Z"),
        marca: { nome: "ChatAI", accent: "#111", accentFg: "#fff", logoUrl: null },
      }),
    };
    return { accept_url: "https://crm.exemplo/t", expires_at: "2027-01-06", email_dispatched: true };
  },
}));

const { POST } = await import("@/app/api/v1/admin/tenants/sob-medida/route");

const CORPO = {
  nome_completo: "Ana Souza",
  email: "Ana@Loja.com",
  documento: "529.982.247-25",
  telefone: "+55 (12) 98888-7777",
  whatsapp_do_agente: "12 98166-7389",
  plano: {
    valor_mensal_cents: 19900,
    limites: { whatsapp: 1, agentes_ia: 7, chatbots: 9, pipelines: 2, usuarios: 1 },
    recursos_desligados: ["follow_up"],
    extras: ["ligacoes"],
    cobrar_no_asaas: true,
    primeiro_vencimento: "2099-01-10",
  },
};
const pedir = (corpo: unknown = CORPO, chave: string | null = CHAVE) =>
  POST(
    new Request("http://x/api", {
      method: "POST",
      headers: chave ? { "Idempotency-Key": chave } : {},
      body: JSON.stringify(corpo),
    }) as never,
  );

beforeEach(() => {
  passos.length = 0;
  rpc.mockClear();
  emitido = null;
  Object.assign(estado, {
    assinatura: null,
    conviteEnviado: false,
    planoFalha: false,
    leituraFalha: false,
    settings: { plan: "standard" },
    convite: null,
  });
});

describe("cliente com plano sob medida", () => {
  it("cria a conta, ativa o plano e só então manda o acesso, com os benefícios escolhidos", async () => {
    const res = await pedir();
    expect(res.status).toBe(201);
    expect(passos).toEqual(["empresa", "plano", "acesso"]);
    const { data } = await res.json();
    expect(data.acesso.email_enviado).toBe(true);
    expect(data.link_da_fatura).toContain("asaas.com");

    const email = emitido!.email as { text: string };
    expect(email.text).toContain("7 agentes de IA");
    expect(email.text).toContain("9 chatbots");
    expect(email.text).toContain("Ligações por IA");
    expect(email.text).toContain("(12) 98166-7389");
    expect(email.text).not.toMatch(/follow-up/i);
    expect(email.text).toMatch(/199,00/);

    expect(estado.settings).toMatchObject({
      plan: "standard",
      cliente_sob_medida: { nome: "Ana Souza", email: "ana@loja.com", telefone: "12988887777" },
    });
    // Sete dias, não as 24 h do convite de equipe.
    expect(Date.parse(String(estado.convite!.expires_at)) - Date.now()).toBeGreaterThan(6 * 86_400_000);
  });

  it("plano que falha não manda acesso", async () => {
    estado.planoFalha = true;
    expect((await pedir()).status).toBe(503);
    expect(passos).toEqual(["empresa", "plano"]);
  });

  it("leitura da conta que falha não apaga o que o cliente já configurou", async () => {
    estado.settings = { plan: "standard", marca: "do cliente" };
    estado.leituraFalha = true;
    expect((await pedir()).status).toBe(500);
    expect(estado.settings).toEqual({ plan: "standard", marca: "do cliente" });
    expect(passos).toEqual(["empresa"]);
  });

  it("repetir não cobra de novo nem manda o e-mail outra vez", async () => {
    await pedir();
    passos.length = 0;
    expect((await pedir()).status).toBe(201);
    expect(passos).toEqual(["empresa", "acesso"]);
    expect(emitido!.dispatch).toBe(false);
  });

  it.each([
    ["CPF com dígito trocado", { ...CORPO, documento: "529.982.247-26" }, CHAVE, 422],
    ["o e-mail do próprio dono", { ...CORPO, email: "Dono@plataforma.com" }, CHAVE, 422],
    ["só o primeiro nome", { ...CORPO, nome_completo: "Ana" }, CHAVE, 422],
    ["sem chave de repetição", CORPO, null, 400],
  ])("recusa sem criar nada: %s", async (_nome, corpo, chave, status) => {
    expect((await pedir(corpo, chave)).status).toBe(status);
    expect(rpc).not.toHaveBeenCalled();
  });
});
