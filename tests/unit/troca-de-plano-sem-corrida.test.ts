/**
 * Troca de plano: dois pedidos ao mesmo tempo não deixam o Asaas e o banco
 * discordando, e a descida com a renovação já paga não se desfaz.
 *
 * Auditoria de 21/11/2026, dois achados na mesma rota:
 *
 *   1. POST/DELETE mudavam a recorrência no Asaas ANTES de gravar e desfaziam
 *      quando o banco recusava. Com dois pedidos juntos (clique duplo), os dois
 *      mexiam no Asaas e o desfazer do perdedor — com o valor que ELE tinha
 *      lido — sobrescrevia o vencedor. Reproduzido: banco no Escala, Asaas
 *      cobrando 8990. Agora só quem reivindica a linha (trava curta, migration
 *      0568) mexe no Asaas; o outro recebe 409 sem chamada nenhuma.
 *   2. A renovação do período da descida sai com o preço menor. Paga (até
 *      adiantada), desistir da descida devolvia o plano maior por um período
 *      pago pelo menor.
 *
 * O banco falso aplica UPDATE só quando todo filtro confere e, como o gatilho
 * `update_subscriptions_updated_at` do baseline, reescreve `updated_at` em
 * todo UPDATE — é por isso que o `updated_at` sozinho não servia de trava.
 */
import { describe, expect, it, vi } from "vitest";

type Linha = Record<string, unknown>;

const M = vi.hoisted(() => ({
  linha: null as unknown as Record<string, unknown>,
  valorNoAsaas: 0,
  chamadasAoAsaas: 0,
  renovacaoPaga: false,
  leuRenovacao: 0,
  relogio: 0,
}));

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({
    ok: true,
    user: { id: "aaaaaaaa-0000-4000-8000-00000000000a" },
    org: { orgId: "bbbbbbbb-0000-4000-8000-00000000000b", name: "Teste", role: "admin" },
  })),
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/billing/uso-do-plano", async (original) => ({
  ...(await original<typeof import("@/lib/billing/uso-do-plano")>()),
  lerUsoDoPlano: vi.fn(async () => ({
    whatsapp: 1,
    pipelines: 1,
    agentes_ia: 1,
    chatbots: 1,
    usuarios: 1,
  })),
}));
vi.mock("@/lib/asaas", () => ({
  atualizarValorDaAssinatura: vi.fn(async (_id: string, centavos: number) => {
    M.chamadasAoAsaas++;
    await dormir(40);
    M.valorNoAsaas = centavos;
  }),
  clienteDaAssinatura: vi.fn(async () => {
    M.chamadasAoAsaas++;
    return "cus_teste";
  }),
  criarCobrancaAvulsa: vi.fn(async () => {
    M.chamadasAoAsaas++;
    return { id: "pay_teste", link: "https://www.asaas.com/i/teste" };
  }),
  apagarCobranca: vi.fn(async () => {
    M.chamadasAoAsaas++;
  }),
  renovacaoPagaDesde: vi.fn(async () => {
    M.leuRenovacao++;
    return M.renovacaoPaga;
  }),
}));

const PLANOS = [
  { id: "plan-ess", slug: "essencial", name: "Essencial", limits: {}, price_monthly: 8990, price_quarterly: 24273, price_yearly: 86304 },
  { id: "plan-imp", slug: "impulso", name: "Impulso", limits: {}, price_monthly: 14990, price_quarterly: 40473, price_yearly: 143904 },
  { id: "plan-esc", slug: "escala", name: "Escala", limits: {}, price_monthly: 34990, price_quarterly: 94473, price_yearly: 335904 },
];

vi.mock("@/lib/supabase/admin", () => {
  function consulta(tabela: string) {
    const st = {
      op: "select" as "select" | "update",
      set: null as Linha | null,
      eq: [] as Array<[string, unknown]>,
      ou: null as string | null,
      em: null as [string, unknown[]] | null,
    };
    const confere = (l: Linha) => {
      if (!st.eq.every(([c, v]) => l[c] === v)) return false;
      if (st.ou) {
        // Só a forma que a rota usa: "col.is.null,col.lt.<iso>".
        const [nulo, menor] = st.ou.split(",");
        const col = nulo!.split(".")[0]!;
        const limite = menor!.slice(`${col}.lt.`.length);
        const v = l[col];
        if (!(v === null || v === undefined || String(v) < limite)) return false;
      }
      return true;
    };
    const rodar = async (um: boolean) => {
      await dormir(1);
      if (tabela === "plans") {
        let lista = PLANOS.filter((p) => st.eq.every(([c, v]) => (p as Linha)[c] === v));
        if (st.em) lista = lista.filter((p) => st.em![1].includes((p as Linha)[st.em![0]]));
        return um ? { data: lista[0] ?? null, error: null } : { data: lista, error: null };
      }
      if (tabela !== "subscriptions") return { data: null, error: { message: `tabela ${tabela}` } };
      if (st.op === "select") return { data: confere(M.linha) ? { ...M.linha } : null, error: null };
      if (!confere(M.linha)) return { data: [], error: null };
      // O gatilho do baseline: todo UPDATE ganha um updated_at novo.
      Object.assign(M.linha, st.set, {
        updated_at: new Date(Date.UTC(2026, 10, 1) + ++M.relogio).toISOString(),
      });
      return { data: [{ id: M.linha.id, updated_at: M.linha.updated_at }], error: null };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      update: (s: Linha) => {
        st.op = "update";
        st.set = s;
        return b;
      },
      eq: (c: string, v: unknown) => {
        st.eq.push([c, v]);
        return b;
      },
      or: (f: string) => {
        st.ou = f;
        return b;
      },
      in: (c: string, vs: unknown[]) => {
        st.em = [c, vs];
        return b;
      },
      order: () => b,
      limit: () => b,
      maybeSingle: () => rodar(true),
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => rodar(false).then(ok, ko),
    };
    return b;
  }
  return {
    createAdminClient: () => ({
      from: (t: string) => consulta(t),
      rpc: async () => ({ data: null, error: null }),
    }),
  };
});

import { DELETE, POST } from "@/app/api/v1/billing/trocar-plano/route";

const DIA = 86_400_000;

function assinatura(o: Linha): Linha {
  return {
    id: "cccccccc-0000-4000-8000-00000000000c",
    organization_id: "bbbbbbbb-0000-4000-8000-00000000000b",
    plan_id: "plan-ess",
    plan_type: "essencial",
    status: "active",
    current_period_start: new Date(Date.now() - 15 * DIA).toISOString(),
    current_period_end: new Date(Date.now() + 15 * DIA).toISOString(),
    canceled_at: null,
    asaas_subscription_id: "sub_teste01",
    seats: 1,
    billing_cycle: "monthly",
    limites_personalizados: null,
    troca_plano: null,
    troca_tipo: null,
    troca_efetiva_em: null,
    troca_valor_cents: null,
    troca_link: null,
    troca_pedida_em: null,
    troca_pagamento_id: null,
    troca_em_curso_ate: null,
    extras: [],
    updated_at: "2026-11-01T00:00:00.000Z",
    ...o,
  };
}

function preparar(linha: Linha, valorNoAsaas: number) {
  M.linha = linha;
  M.valorNoAsaas = valorNoAsaas;
  M.chamadasAoAsaas = 0;
  M.renovacaoPaga = false;
  M.leuRenovacao = 0;
}

const pedir = (plano: string) =>
  POST(
    new Request("http://local/api/v1/billing/trocar-plano", {
      method: "POST",
      body: JSON.stringify({ plano }),
    }),
  );

async function par(f: () => Promise<Response>, intervaloMs: number) {
  const a = f();
  await dormir(intervaloMs);
  const b = f();
  return Promise.all([a, b]);
}

const precoDe = (slug: unknown) => PLANOS.find((p) => p.slug === slug)!.price_monthly;

describe("troca de plano: dois pedidos juntos", () => {
  for (const intervalo of [0, 10]) {
    it(`teste grátis, dois pedidos do Escala (${intervalo} ms): Asaas e banco concordam`, async () => {
      preparar(
        assinatura({
          status: "trialing",
          current_period_end: new Date(Date.now() + 5 * DIA).toISOString(),
        }),
        8990,
      );
      const [a, b] = await par(() => pedir("escala"), intervalo);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(M.linha.plan_type).toBe("escala");
      expect(M.valorNoAsaas).toBe(precoDe(M.linha.plan_type));
      expect(M.chamadasAoAsaas).toBe(1);
      expect(M.linha.troca_em_curso_ate).toBeNull();
    });
  }

  it("descida pedida duas vezes: a recorrência fica com o valor do plano de destino", async () => {
    preparar(assinatura({ plan_id: "plan-esc", plan_type: "escala" }), 34990);
    const [a, b] = await par(() => pedir("essencial"), 10);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(M.linha.troca_tipo).toBe("downgrade");
    expect(M.valorNoAsaas).toBe(precoDe(M.linha.troca_plano));
    expect(M.chamadasAoAsaas).toBe(1);
  });

  it("desistência da descida pedida duas vezes: a recorrência volta ao plano que fica", async () => {
    preparar(
      assinatura({
        plan_id: "plan-imp",
        plan_type: "impulso",
        troca_tipo: "downgrade",
        troca_plano: "essencial",
        troca_efetiva_em: new Date(Date.now() + 15 * DIA).toISOString(),
      }),
      8990,
    );
    const [a, b] = await par(() => DELETE(), 10);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(M.linha.troca_tipo).toBeNull();
    expect(M.valorNoAsaas).toBe(precoDe(M.linha.plan_type));
    expect(M.chamadasAoAsaas).toBe(1);
  });

  it("trava vencida (processo que morreu no meio) não prende a assinatura", async () => {
    preparar(
      assinatura({
        status: "trialing",
        current_period_end: new Date(Date.now() + 5 * DIA).toISOString(),
        troca_em_curso_ate: new Date(Date.now() - 1000).toISOString(),
      }),
      8990,
    );
    const r = await pedir("escala");
    expect(r.status).toBe(200);
    expect(M.valorNoAsaas).toBe(34990);
  });
});

describe("desistir da descida com a renovação já paga", () => {
  const descida = (o: Linha = {}) =>
    assinatura({
      plan_id: "plan-esc",
      plan_type: "escala",
      troca_tipo: "downgrade",
      troca_plano: "essencial",
      troca_efetiva_em: new Date(Date.now() + 5 * DIA).toISOString(),
      ...o,
    });

  it("renovação paga adiantada (o Asaas mostra): 409 e o Asaas não muda", async () => {
    preparar(descida(), 8990);
    M.renovacaoPaga = true;
    const r = await DELETE();
    expect(r.status).toBe(409);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("troca_ja_paga");
    expect(M.chamadasAoAsaas).toBe(0);
    expect(M.valorNoAsaas).toBe(8990);
    expect(M.linha.troca_tipo).toBe("downgrade");
  });

  it("descida que já passou da data: já vale, e desistir não mexe em nada", async () => {
    preparar(
      descida({
        troca_efetiva_em: new Date(Date.now() - 2 * DIA).toISOString(),
        current_period_start: new Date(Date.now() - DIA).toISOString(),
      }),
      8990,
    );
    const r = await DELETE();
    expect(((await r.json()) as { data: { desistiu: boolean } }).data.desistiu).toBe(false);
    expect(M.chamadasAoAsaas).toBe(0);
    expect(M.valorNoAsaas).toBe(8990);
  });

  it("controle: renovação ainda não paga, a desistência segue", async () => {
    preparar(descida(), 8990);
    const r = await DELETE();
    expect(r.status).toBe(200);
    expect(M.valorNoAsaas).toBe(34990);
    expect(M.linha.troca_tipo).toBeNull();
  });
});
