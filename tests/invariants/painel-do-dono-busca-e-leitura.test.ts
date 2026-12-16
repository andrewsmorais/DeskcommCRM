import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Painel do dono: busca de pessoa, histórico da empresa e a chave da porta de
 * leitura (migration 0590). O que este arquivo prova no banco que o kit aplica:
 *
 *   1. a busca acha a empresa por nome, e-mail, telefone, CPF/CNPJ (com ou sem
 *      pontuação) e pelo pagador do Asaas — e diz ONDE achou;
 *   2. termo curto (< 3) não lista nada, e curinga do LIKE no termo é texto;
 *   3. a situação da busca é a MESMA de `fn_admin_metricas_clientes` para as
 *      mesmas empresas (a regra vive em `fn_admin_situacao`; se alguém mudar o
 *      CASE de um lado só, este teste reprova);
 *   4. o histórico traz assinatura, pessoas, linha do tempo de cobrança e uso,
 *      e devolve nulo para empresa que não existe;
 *   5. `anon` e `authenticated` não executam nenhuma das funções nem leem a
 *      tabela de chaves (dado pessoal e chave de acesso).
 */

const P = `pdd-${randomUUID().slice(0, 8)}`;
const PLANO = randomUUID();
const ORG_A = randomUUID();
const ORG_B = randomUUID();
const U_A = randomUUID();
const U_B = randomUUID();

const json = (q: string) =>
  JSON.parse(sql(q).split("\n").filter(Boolean).pop() as string);

const buscar = (termo: string) =>
  json(`select public.fn_admin_buscar_pessoa($t$${termo}$t$, 50)::text;`) as {
    total: number;
    resultados: Array<{ organization_id: string; situacao: string; onde: string[]; email: string | null }>;
  };

const idsDe = (r: ReturnType<typeof buscar>) => r.resultados.map((x) => x.organization_id);

beforeAll(() => {
  sql(`
    insert into public.plans (id, name, slug, price_monthly)
      values ('${PLANO}', 'Plano ${P}', '${P}', 8990);
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${U_A}', '${P}-ana@invariant.test', jsonb_build_object('full_name', 'Ana Zuleica ${P}', 'phone', '(62) 98877-1234')),
      ('${U_B}', '${P}-bia@invariant.test', jsonb_build_object('full_name', 'Bia ${P}'));
    insert into public.organizations (id, slug, legal_name, display_name, cnpj) values
      ('${ORG_A}', '${P}-a', 'Clinica Sorriso ${P} LTDA', 'Sorriso ${P}', '123.456.789-09'),
      ('${ORG_B}', '${P}-b', 'Loja 50%_off ${P}', 'Loja ${P}', null);
    insert into public.user_organizations (organization_id, user_id, role, accepted_at) values
      ('${ORG_A}', '${U_A}', 'admin', now()),
      ('${ORG_B}', '${U_B}', 'admin', now());
    insert into public.subscriptions (organization_id, plan_id, status, seats, current_period_end, created_at) values
      ('${ORG_A}', '${PLANO}', 'active', 1, now() + interval '20 days', now() - interval '10 days'),
      ('${ORG_B}', '${PLANO}', 'canceled', 1, now() - interval '1 day', now() - interval '20 days');
    insert into public.asaas_customers (organization_id, asaas_customer_id, name, email)
      values ('${ORG_B}', 'cus_${P}', 'Pagador Teodoro ${P}', 'teodoro-${P}@pagador.test');
    insert into public.event_log (organization_id, event_type, entity_kind, payload)
      values ('${ORG_B}', 'assinatura.cancelada', 'subscription', '{}'::jsonb);
    insert into public.llm_calls (organization_id, provider, model, cost_cents)
      values ('${ORG_A}', 'openai', 'gpt-teste', 70);
  `);
});

afterAll(() => {
  sql(`
    delete from public.organizations where id in ('${ORG_A}', '${ORG_B}');
    delete from auth.users where id in ('${U_A}', '${U_B}');
    delete from public.plans where id = '${PLANO}';
  `);
});

describe("fn_admin_buscar_pessoa", () => {
  it("acha por nome da pessoa, e-mail, telefone e nome da empresa", () => {
    expect(idsDe(buscar(`zuleica ${P}`))).toEqual([ORG_A]);
    expect(idsDe(buscar(`${P}-bia@`))).toEqual([ORG_B]);
    expect(idsDe(buscar("98877-1234"))).toContain(ORG_A);
    expect(idsDe(buscar(`Sorriso ${P}`))).toEqual([ORG_A]);
  });

  it("acha pelo CPF com ou sem pontuação, e diz onde achou", () => {
    const comPonto = buscar("123.456.789-09");
    expect(idsDe(comPonto)).toContain(ORG_A);
    expect(comPonto.resultados.find((r) => r.organization_id === ORG_A)?.onde).toContain("documento");
    expect(idsDe(buscar("12345678909"))).toContain(ORG_A);
  });

  it("acha pelo pagador do Asaas", () => {
    const r = buscar(`teodoro ${P}`);
    expect(idsDe(r)).toEqual([ORG_B]);
    expect(r.resultados[0]?.onde).toEqual(["pagador_asaas"]);
  });

  it("termo curto não lista nada", () => {
    expect(buscar("ab")).toEqual({ total: 0, resultados: [] });
    expect(buscar("   ")).toEqual({ total: 0, resultados: [] });
  });

  it("curinga do LIKE no termo é texto, não padrão", () => {
    // "%_" casaria com qualquer nome se fosse padrão; como texto, só a Loja 50%_off.
    const r = buscar(`50%_off ${P}`);
    expect(idsDe(r)).toEqual([ORG_B]);
    expect(idsDe(buscar(`%_% ${P}`))).toEqual([]);
  });

  it("a situação é a mesma de fn_admin_metricas_clientes", () => {
    const metricas = json(
      `select public.fn_admin_metricas_clientes(now() - interval '400 days', now() + interval '1 day', '${P}', null, true, 5000)::text;`,
    ) as { clientes: Array<{ organization_id: string; situacao: string }> };
    const daMetrica = Object.fromEntries(metricas.clientes.map((c) => [c.organization_id, c.situacao]));
    const daBusca = Object.fromEntries(buscar(P).resultados.map((c) => [c.organization_id, c.situacao]));
    expect(daBusca[ORG_A]).toBe("pagando");
    expect(daBusca[ORG_B]).toBe("cancelado");
    expect(daBusca).toEqual(daMetrica);
  });
});

describe("fn_admin_historico_da_empresa", () => {
  it("traz assinatura, pessoas, linha do tempo e uso", () => {
    const h = json(`select public.fn_admin_historico_da_empresa('${ORG_B}')::text;`);
    expect(h.empresa).toMatchObject({ organization_id: ORG_B, empresa: `Loja ${P}` });
    expect(h.assinatura).toMatchObject({ situacao: "cancelado", plano: P, status: "canceled" });
    expect(h.pessoas).toHaveLength(1);
    expect(h.pessoas[0]).toMatchObject({ email: `${P}-bia@invariant.test`, papel: "admin" });
    expect(h.linha_do_tempo.map((e: { tipo: string }) => e.tipo)).toContain("assinatura.cancelada");
    expect(h.clientes_no_asaas).toEqual([`cus_${P}`]);
    expect(h.uso).toMatchObject({ contatos: 0, agentes_de_ia: 0 });
  });

  it("soma o gasto de IA do mês", () => {
    const h = json(`select public.fn_admin_historico_da_empresa('${ORG_A}')::text;`);
    const total = (h.uso.ia_por_mes as Array<{ usd_cents: number }>).reduce((s, m) => s + Number(m.usd_cents), 0);
    expect(total).toBe(70);
  });

  it("empresa que não existe devolve nulo", () => {
    const saida = sql(`select coalesce(public.fn_admin_historico_da_empresa('${randomUUID()}')::text, 'NULO');`)
      .split("\n")
      .filter(Boolean)
      .pop();
    expect(saida).toBe("NULO");
  });
});

describe("quem alcança", () => {
  const tenta = (papel: string, chamada: string) =>
    sql(`
      set role ${papel};
      create or replace function pg_temp.t() returns text language plpgsql as $$
      begin perform ${chamada}; return 'ok';
      exception when others then return 'erro:' || sqlstate; end $$;
      select pg_temp.t();
    `)
      .split("\n")
      .filter(Boolean)
      .pop();

  it("anon e authenticated não executam as funções", () => {
    for (const papel of ["anon", "authenticated"]) {
      expect(tenta(papel, `public.fn_admin_buscar_pessoa('${P}')`)).toBe("erro:42501");
      expect(tenta(papel, `public.fn_admin_historico_da_empresa('${ORG_A}')`)).toBe("erro:42501");
      expect(tenta(papel, `public.fn_admin_situacao(true, 'active', now(), false)`)).toBe("erro:42501");
    }
  });

  it("anon e authenticated não leem as chaves da porta de leitura", () => {
    for (const papel of ["anon", "authenticated"]) {
      expect(tenta(papel, "(select count(*) from public.platform_read_tokens)")).toBe("erro:42501");
    }
  });
});
