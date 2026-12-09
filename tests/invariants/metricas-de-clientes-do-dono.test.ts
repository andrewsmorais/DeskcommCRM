import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Métricas de clientes do painel do dono (migration 0578).
 *
 * `fn_admin_metricas_clientes` lê, para cada empresa, a SITUAÇÃO pela mesma
 * régua de `lib/billing.ts` e devolve contato (nome, e-mail, telefone do
 * checkout) para remarketing. O que este arquivo prova no banco que o kit aplica:
 *
 *   1. cada situação cai no lugar certo — teste, teste vencido, pagando,
 *      atrasado (inclusive "active" com o período vencido), cancelado e
 *      reembolsado (pelo `reembolso.confirmado` do event_log, acima do suspenso);
 *   2. a lista traz o telefone do checkout só com dígitos, e o e-mail;
 *   3. o filtro de situação + período pega quem cancelou NO período pela data
 *      da saída, não pela de entrada;
 *   4. o filtro de plano recorta o resumo;
 *   5. o gasto de IA do período é somado por empresa;
 *   6. ninguém com sessão (`authenticated`) nem `anon` executa a função —
 *      é dado pessoal.
 */

const PREFIXO = `metr-${randomUUID().slice(0, 8)}`;
const PLANO = randomUUID();
const ORGS = {
  teste: randomUUID(),
  testeVencido: randomUUID(),
  pagando: randomUUID(),
  atrasado: randomUUID(),
  cancelado: randomUUID(),
  reembolsado: randomUUID(),
};
const USUARIOS = Object.fromEntries(Object.keys(ORGS).map((k) => [k, randomUUID()])) as Record<
  keyof typeof ORGS,
  string
>;

const chamar = (args: string) =>
  JSON.parse(
    sql(`select public.fn_admin_metricas_clientes(${args})::text;`)
      .split("\n")
      .filter(Boolean)
      .pop() as string,
  );

const PERIODO = "now() - interval '30 days', now() + interval '1 day'";

beforeAll(() => {
  const linhas = (Object.keys(ORGS) as Array<keyof typeof ORGS>)
    .map((k) => {
      const org = ORGS[k];
      const u = USUARIOS[k];
      return `
        insert into auth.users (id, email, raw_user_meta_data)
          values ('${u}', '${PREFIXO}-${k}@invariant.test',
                  jsonb_build_object('full_name', 'Pessoa ${k}', 'phone', '(11) 99999-00${k.length}'));
        insert into public.organizations (id, slug, legal_name, display_name)
          values ('${org}', '${PREFIXO}-${k.toLowerCase()}', 'Empresa ${k}', 'Empresa ${k}');
        insert into public.user_organizations (organization_id, user_id, role, accepted_at)
          values ('${org}', '${u}', 'admin', now());`;
    })
    .join("\n");
  sql(`
    insert into public.plans (id, name, slug, price_monthly)
      values ('${PLANO}', 'Plano ${PREFIXO}', '${PREFIXO}', 8990);
    ${linhas}
    insert into public.subscriptions (organization_id, plan_id, status, seats, current_period_end, created_at)
    values
      ('${ORGS.teste}',        '${PLANO}', 'trialing', 1, now() + interval '5 days',  now() - interval '2 days'),
      ('${ORGS.testeVencido}', '${PLANO}', 'trialing', 1, now() - interval '1 day',   now() - interval '9 days'),
      ('${ORGS.pagando}',      '${PLANO}', 'active',   1, now() + interval '20 days', now() - interval '10 days'),
      ('${ORGS.atrasado}',     '${PLANO}', 'active',   1, now() - interval '3 days',  now() - interval '40 days'),
      ('${ORGS.cancelado}',    '${PLANO}', 'canceled', 1, now() - interval '1 day',   now() - interval '200 days'),
      ('${ORGS.reembolsado}',  '${PLANO}', 'suspended',1, now() - interval '1 day',   now() - interval '20 days');
    -- quem cancelou entrou há muito tempo e saiu agora: o período é pela saída
    update public.organizations set created_at = now() - interval '200 days' where id = '${ORGS.cancelado}';
    update public.subscriptions set canceled_at = now() - interval '2 days' where organization_id = '${ORGS.cancelado}';
    insert into public.event_log (organization_id, event_type, entity_kind, payload)
      values ('${ORGS.reembolsado}', 'reembolso.confirmado', 'subscription', '{}'::jsonb);
    insert into public.llm_calls (organization_id, provider, model, cost_cents)
      values ('${ORGS.pagando}', 'openai', 'gpt-teste', 120), ('${ORGS.pagando}', 'openai', 'gpt-teste', 30);
  `);
});

afterAll(() => {
  const ids = Object.values(ORGS)
    .map((id) => `'${id}'`)
    .join(",");
  const us = Object.values(USUARIOS)
    .map((id) => `'${id}'`)
    .join(",");
  sql(`
    delete from public.organizations where id in (${ids});
    delete from auth.users where id in (${us});
    delete from public.plans where id = '${PLANO}';
  `);
});

describe("fn_admin_metricas_clientes", () => {
  it("põe cada empresa na situação certa, pela régua do produto", () => {
    const r = chamar(`${PERIODO}, '${PREFIXO}', null, true, 5000`);
    const porOrg = Object.fromEntries(
      (r.clientes as Array<{ organization_id: string; situacao: string }>).map((c) => [
        c.organization_id,
        c.situacao,
      ]),
    );
    expect(porOrg[ORGS.teste]).toBe("teste");
    expect(porOrg[ORGS.testeVencido]).toBe("teste_vencido");
    expect(porOrg[ORGS.pagando]).toBe("pagando");
    expect(porOrg[ORGS.atrasado]).toBe("atrasado");
    expect(porOrg[ORGS.reembolsado]).toBe("reembolsado");
    // o cancelado entrou há 200 dias: fora da lista "todos" de 30 dias
    expect(porOrg[ORGS.cancelado]).toBeUndefined();

    expect(r.resumo_atual).toMatchObject({
      total: 6,
      teste: 1,
      teste_vencido: 1,
      pagando: 1,
      atrasado: 1,
      cancelado: 1,
      reembolsado: 1,
      mrr_cents: 8990,
    });
  });

  it("traz e-mail e o telefone do checkout só com dígitos", () => {
    const r = chamar(`${PERIODO}, '${PREFIXO}', 'pagando', true, 5000`);
    expect(r.clientes).toHaveLength(1);
    expect(r.clientes[0]).toMatchObject({
      email: `${PREFIXO}-pagando@invariant.test`,
      nome: "Pessoa pagando",
      telefone: "119999900" + "pagando".length,
      empresa: "Empresa pagando",
    });
  });

  it("cancelados do período são contados pela data da saída", () => {
    const r = chamar(`${PERIODO}, '${PREFIXO}', 'cancelado', true, 5000`);
    expect(r.clientes_total).toBe(1);
    expect(r.clientes[0].organization_id).toBe(ORGS.cancelado);
    expect(r.no_periodo.cancelamentos).toBe(1);
    expect(r.no_periodo.reembolsos).toBe(1);
  });

  it("o filtro de plano recorta o resumo", () => {
    const r = chamar(`${PERIODO}, 'plano-que-nao-existe-${PREFIXO}', null, true, 5000`);
    expect(r.resumo_atual.total).toBe(0);
    expect(r.clientes).toEqual([]);
  });

  it("soma o gasto de IA do período por empresa", () => {
    const r = chamar(`${PERIODO}, '${PREFIXO}', 'pagando', true, 5000`);
    expect(Number(r.clientes[0].ia_usd_cents)).toBe(150);
  });

  it("quem está usando: responde mesmo sem as colunas de horário do Auth", () => {
    const saida = sql(`select public.fn_admin_usuarios_ativos(true)::text;`).split("\n").filter(Boolean).pop();
    expect(JSON.parse(saida as string)).toHaveProperty("agora");
  });

  it("anon e authenticated não executam a função (dado pessoal)", () => {
    for (const papel of ["anon", "authenticated"]) {
      const saida = sql(`
        set role ${papel};
        create or replace function pg_temp.t() returns text language plpgsql as $$
        begin perform public.fn_admin_metricas_clientes(now() - interval '1 day', now()); return 'ok';
        exception when others then return 'erro:' || sqlstate; end $$;
        select pg_temp.t();
      `)
        .split("\n")
        .filter(Boolean)
        .pop();
      expect(saida).toBe("erro:42501");
    }
  });
});
