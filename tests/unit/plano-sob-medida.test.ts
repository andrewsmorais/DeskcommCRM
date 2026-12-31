// @vitest-environment node
/**
 * Plano sob medida pelo painel do dono (pedido de 09/12/2026), na rota real
 * POST /api/v1/admin/tenants/[id]/plano, com banco e Asaas simulados.
 *
 *   1. aceita números ABAIXO do pacote do Escala (0579), de 1 a 1000;
 *   2. com `cobrar_no_asaas`, cria a recorrência MENSAL no Asaas com o valor
 *      combinado, liga a linha a ela e devolve o link da 1ª fatura;
 *   3. empresa que nunca pagou pelo Asaas e sem CPF/CNPJ: 422 pedindo o
 *      documento, e nada é gravado;
 *   4. a recorrência nova nasce ANTES de a antiga sair: se cancelar a antiga
 *      falha, a nova é desfeita (a empresa nunca fica com duas, nem com nenhuma);
 *   5. se gravar a linha falha, a recorrência nova é desfeita;
 *   6. pedir cobrança no Asaas sem o primeiro vencimento é 422.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const estado = {
  assinatura: null as Record<string, unknown> | null,
  clienteSalvo: null as string | null,
  upserts: [] as Record<string, unknown>[],
  inserts: [] as Array<{ tabela: string; linha: Record<string, unknown> }>,
  falhaNoUpsert: false,
  /** Outra proposta trocou o `updated_at` antes desta (duas abas). */
  outraPropostaVenceu: false,
  /** Sem linha ainda, outra proposta criou primeiro (23505). */
  chaveUnicaTomada: false,
  reivindicacoes: 0,
};
const asaas = {
  criadas: [] as Record<string, unknown>[],
  apagadas: [] as string[],
  clientes: [] as Record<string, unknown>[],
  falhaAoCancelarAntiga: false,
};

function consulta(tabela: string) {
  const b: Record<string, unknown> = {};
  const resultado = () => {
    if (tabela === "organizations")
      return { data: { id: ORG, slug: "loja", display_name: "Loja da Ana", legal_name: "Loja da Ana LTDA" }, error: null };
    if (tabela === "plans") return { data: { id: "plano-escala" }, error: null };
    if (tabela === "subscriptions") return { data: estado.assinatura, error: null };
    if (tabela === "asaas_customers")
      return { data: estado.clienteSalvo ? { asaas_customer_id: estado.clienteSalvo } : null, error: null };
    if (tabela === "user_organizations") return { data: { user_id: "u1" }, error: null };
    return { data: null, error: null };
  };
  // A gravação da linha: `update(...).eq(org)` (há linha) ou `insert` (não há).
  // A reivindicação é um `update({ updated_at })` encadeado até `.select("id")`.
  let alteracao: Record<string, unknown> | null = null;
  const gravarLinha = (linha: Record<string, unknown>) => {
    if (estado.falhaNoUpsert) return { error: { message: "falhou" } };
    if (estado.chaveUnicaTomada) return { error: { code: "23505", message: "duplicate key" } };
    estado.upserts.push(linha);
    return { error: null };
  };
  Object.assign(b, {
    select: () => {
      if (alteracao) {
        estado.reivindicacoes += 1;
        const venceu = !estado.outraPropostaVenceu;
        return Promise.resolve({ data: venceu ? [{ id: "s1" }] : [], error: null });
      }
      return b;
    },
    eq: () => b,
    is: () => b,
    order: () => b,
    limit: () => b,
    maybeSingle: async () => resultado(),
    update: (a: Record<string, unknown>) => {
      alteracao = a;
      return b;
    },
    then: (r: (v: unknown) => unknown) =>
      Promise.resolve(alteracao ? gravarLinha(alteracao) : resultado()).then(r),
    insert: async (linha: Record<string, unknown>) => {
      if (tabela === "subscriptions") return gravarLinha(linha);
      estado.inserts.push({ tabela, linha });
      return { error: null };
    },
  });
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => consulta(t),
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { email: "ana@loja.com", user_metadata: { full_name: "Ana", phone: "11988887777" } } },
        }),
      },
    },
  }),
}));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/auth/requirePlatformAdmin", () => ({
  requirePlatformAdmin: async () => ({ user: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" } }),
  requirePlatformAdminParaEscrita: async () => ({ user: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" } }),
}));
vi.mock("@/lib/billing", () => ({ getOrganizationBilling: async () => ({ ok: true, billing: null }) }));
vi.mock("@/lib/asaas", () => ({
  apagarCobranca: async () => undefined,
  clienteDaOrganizacao: async (p: Record<string, unknown>) => {
    asaas.clientes.push(p);
    if (!p.cpfCnpj) throw new Error("asaas_cpf_cnpj_required");
    return "cus_novo";
  },
  criarAssinaturaMensal: async (p: Record<string, unknown>) => {
    asaas.criadas.push(p);
    return "sub_nova";
  },
  deleteSubscription: async (id: string) => {
    if (id === "sub_antiga" && asaas.falhaAoCancelarAntiga) throw new Error("asaas_cancel_failed");
    asaas.apagadas.push(id);
    return { ok: true, deleted: true };
  },
  linkDaPrimeiraFatura: async () => "https://www.asaas.com/i/abc123",
}));

const { POST } = await import("@/app/api/v1/admin/tenants/[id]/plano/route");

const ABAIXO = { whatsapp: 1, agentes_ia: 4, chatbots: 2, pipelines: 2, usuarios: 3 };
const pedir = (body: Record<string, unknown>) =>
  POST(
    new Request(`http://localhost/api/v1/admin/tenants/${ORG}/plano`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: ORG }) },
  );
const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => {
  estado.assinatura = null;
  estado.clienteSalvo = null;
  estado.upserts = [];
  estado.inserts = [];
  estado.falhaNoUpsert = false;
  estado.outraPropostaVenceu = false;
  estado.chaveUnicaTomada = false;
  estado.reivindicacoes = 0;
  asaas.criadas = [];
  asaas.apagadas = [];
  asaas.clientes = [];
  asaas.falhaAoCancelarAntiga = false;
});

describe("POST /api/v1/admin/tenants/[id]/plano — plano sob medida", () => {
  it("aceita números abaixo do pacote, sem Asaas, com a data final", async () => {
    const res = await pedir({ ate: daqui(30), valor_mensal_cents: 19990, limites: ABAIXO });
    expect(res.status).toBe(200);
    expect(estado.upserts[0]).toMatchObject({
      limites_personalizados: ABAIXO,
      asaas_subscription_id: null,
      contracted_amount_cents: 19990,
    });
    expect(asaas.criadas).toHaveLength(0);
  });

  it("proposta nova não herda o pagamento nem a data do plano anterior (run-11, PG-2)", async () => {
    estado.assinatura = {
      id: "s1",
      plan_type: "escala",
      status: "active",
      asaas_subscription_id: null,
      asaas_payment_id: "pay_antigo",
      updated_at: "2026-12-01T00:00:00Z",
    };
    expect(
      (await pedir({ ate: daqui(30), valor_mensal_cents: 19990, limites: ABAIXO })).status,
    ).toBe(200);
    // Com o id antigo, o cron mandava "Recebemos o seu pagamento" sem ninguém pagar.
    expect(estado.upserts[0]).toMatchObject({ asaas_payment_id: null });
    expect(estado.upserts[0]!.expires_at).toBe(estado.upserts[0]!.current_period_end);
  });

  it("recusa zero em qualquer número", async () => {
    const res = await pedir({ ate: daqui(30), valor_mensal_cents: 19990, limites: { ...ABAIXO, whatsapp: 0 } });
    expect(res.status).toBe(422);
    expect(estado.upserts).toHaveLength(0);
  });

  it("cria a cobrança mensal no Asaas, liga a linha a ela e devolve o link da fatura", async () => {
    estado.clienteSalvo = "cus_existente";
    const venc = daqui(3);
    const res = await pedir({
      valor_mensal_cents: 19990,
      limites: ABAIXO,
      cobrar_no_asaas: true,
      primeiro_vencimento: venc,
    });
    expect(res.status).toBe(200);
    const corpo = await res.json();
    expect(corpo.data).toMatchObject({ cobranca: "asaas_mensal", link_da_fatura: "https://www.asaas.com/i/abc123" });
    expect(asaas.criadas[0]).toMatchObject({
      cliente: "cus_existente",
      valorCents: 19990,
      primeiroVencimento: venc,
      organizationId: ORG,
    });
    expect(estado.upserts[0]).toMatchObject({
      asaas_subscription_id: "sub_nova",
      asaas_customer_id: "cus_existente",
      status: "active",
    });
    // acesso até o vencimento + 5 dias de folga
    const fim = Date.parse(estado.upserts[0]!.current_period_end as string);
    expect(Math.round((fim - Date.parse(`${venc}T23:59:59-03:00`)) / 86_400_000)).toBe(5);
    // cliente já existia: não procurou nem criou outro
    expect(asaas.clientes).toHaveLength(0);
  });

  it("sem cliente no Asaas e sem CPF/CNPJ: pede o documento e não grava nada", async () => {
    const res = await pedir({
      valor_mensal_cents: 19990,
      limites: ABAIXO,
      cobrar_no_asaas: true,
      primeiro_vencimento: daqui(3),
    });
    expect(res.status).toBe(422);
    const corpo = await res.json();
    expect(corpo.error.message).toMatch(/CPF ou CNPJ/);
    expect(asaas.criadas).toHaveLength(0);
    expect(estado.upserts).toHaveLength(0);
  });

  it("com CPF/CNPJ, cria o cliente pela organização e guarda o id dele", async () => {
    const res = await pedir({
      valor_mensal_cents: 19990,
      limites: ABAIXO,
      cobrar_no_asaas: true,
      primeiro_vencimento: daqui(3),
      cpf_cnpj: "123.456.789-09",
    });
    expect(res.status).toBe(200);
    expect(asaas.clientes[0]).toMatchObject({ organizationId: ORG, email: "ana@loja.com", telefone: "11988887777" });
    expect(estado.inserts).toContainEqual({
      tabela: "asaas_customers",
      linha: expect.objectContaining({ organization_id: ORG, asaas_customer_id: "cus_novo" }),
    });
  });

  it("a forma de pagamento do plano anterior não sobra (senão quem não paga recebe aviso de Pix)", async () => {
    estado.assinatura = { plan_type: "impulso", status: "canceled", billing_type: "PIX" };
    const res = await pedir({ valor_mensal_cents: 0, limites: ABAIXO, ate: daqui(300) });
    expect(res.status).toBe(200);
    expect(estado.upserts[0]).toMatchObject({ billing_type: null, asaas_subscription_id: null });
  });

  it("se cancelar a recorrência antiga falha, desfaz a nova e não grava", async () => {
    estado.clienteSalvo = "cus_existente";
    estado.assinatura = { plan_type: "impulso", status: "active", asaas_subscription_id: "sub_antiga" };
    asaas.falhaAoCancelarAntiga = true;
    const res = await pedir({
      valor_mensal_cents: 19990,
      limites: ABAIXO,
      cobrar_no_asaas: true,
      primeiro_vencimento: daqui(3),
      substituir_assinatura_asaas: true,
    });
    expect(res.status).toBe(503);
    expect(asaas.apagadas).toEqual(["sub_nova"]);
    expect(estado.upserts).toHaveLength(0);
  });

  it("se gravar a linha falha, desfaz a recorrência nova", async () => {
    estado.clienteSalvo = "cus_existente";
    estado.falhaNoUpsert = true;
    const res = await pedir({
      valor_mensal_cents: 19990,
      limites: ABAIXO,
      cobrar_no_asaas: true,
      primeiro_vencimento: daqui(3),
    });
    expect(res.status).toBe(500);
    expect(asaas.apagadas).toEqual(["sub_nova"]);
  });

  it("cobrança no Asaas sem o primeiro vencimento é 422", async () => {
    const res = await pedir({ valor_mensal_cents: 19990, limites: ABAIXO, cobrar_no_asaas: true });
    expect(res.status).toBe(422);
    expect(asaas.criadas).toHaveLength(0);
  });

  // Auditoria de 09/12/2026: "viva" é a recorrência que ninguém cancelou, e não
  // uma lista de situações. `pending` (checkout sem a 1ª fatura paga) e
  // `suspended` (estorno/chargeback) seguem cobrando no Asaas.
  for (const status of ["pending", "suspended"] as const) {
    it(`assinatura '${status}' com recorrência acesa também exige confirmação`, async () => {
      estado.clienteSalvo = "cus_existente";
      estado.assinatura = { plan_type: "impulso", status, asaas_subscription_id: "sub_antiga", canceled_at: null };
      const res = await pedir({
        valor_mensal_cents: 19990,
        limites: ABAIXO,
        cobrar_no_asaas: true,
        primeiro_vencimento: daqui(3),
      });
      expect(res.status).toBe(409);
      expect(asaas.criadas).toHaveLength(0);
      expect(estado.upserts).toHaveLength(0);
    });

    it(`assinatura '${status}' confirmada: a recorrência antiga é cancelada antes de trocar`, async () => {
      estado.clienteSalvo = "cus_existente";
      estado.assinatura = { plan_type: "impulso", status, asaas_subscription_id: "sub_antiga", canceled_at: null };
      const res = await pedir({
        valor_mensal_cents: 19990,
        limites: ABAIXO,
        cobrar_no_asaas: true,
        primeiro_vencimento: daqui(3),
        substituir_assinatura_asaas: true,
      });
      expect(res.status).toBe(200);
      expect(asaas.apagadas).toContain("sub_antiga");
    });
  }

  it("recorrência já cancelada (canceled_at) não trava nem é cancelada de novo", async () => {
    estado.clienteSalvo = "cus_existente";
    estado.assinatura = {
      plan_type: "impulso",
      status: "past_due",
      asaas_subscription_id: "sub_antiga",
      canceled_at: "2026-12-01T00:00:00Z",
    };
    const res = await pedir({
      valor_mensal_cents: 19990,
      limites: ABAIXO,
      cobrar_no_asaas: true,
      primeiro_vencimento: daqui(3),
    });
    expect(res.status).toBe(200);
    expect(asaas.apagadas).not.toContain("sub_antiga");
  });

  // Auditoria de 11/12/2026: duas propostas para a mesma empresa ao mesmo tempo
  // (duas abas). A que chega depois não pode criar recorrência no Asaas que
  // nenhuma linha acompanhe.
  describe("duas propostas ao mesmo tempo", () => {
    const proposta = {
      valor_mensal_cents: 19990,
      limites: ABAIXO,
      cobrar_no_asaas: true,
      primeiro_vencimento: daqui(3),
    };

    it("com linha: a que perdeu a vez recebe 409 sem criar nada no Asaas", async () => {
      estado.clienteSalvo = "cus_existente";
      estado.assinatura = { plan_type: "impulso", status: "canceled", updated_at: "2026-12-10T10:00:00Z" };
      estado.outraPropostaVenceu = true;
      const res = await pedir(proposta);
      expect(res.status).toBe(409);
      expect(estado.reivindicacoes).toBe(1);
      expect(asaas.criadas).toHaveLength(0);
      expect(estado.upserts).toHaveLength(0);
    });

    it("com linha: a que ganhou a vez grava normalmente", async () => {
      estado.clienteSalvo = "cus_existente";
      estado.assinatura = { plan_type: "impulso", status: "canceled", updated_at: "2026-12-10T10:00:00Z" };
      const res = await pedir(proposta);
      expect(res.status).toBe(200);
      expect(estado.reivindicacoes).toBe(1);
      expect(estado.upserts[0]).toMatchObject({ asaas_subscription_id: "sub_nova" });
    });

    it("sem linha: se a outra criou primeiro, desfaz a recorrência nova e devolve 409", async () => {
      estado.clienteSalvo = "cus_existente";
      estado.chaveUnicaTomada = true;
      const res = await pedir(proposta);
      expect(res.status).toBe(409);
      expect(asaas.criadas).toHaveLength(1);
      expect(asaas.apagadas).toEqual(["sub_nova"]);
      expect(estado.upserts).toHaveLength(0);
    });
  });
});
