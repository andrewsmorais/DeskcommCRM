import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Um cartão, um teste grátis (migration 0577, decisão do dono em 03/12/2026).
 *
 * `cartoes_que_usaram_teste` guarda a impressão (HMAC-SHA256) de cada cartão
 * que recebeu os 7 dias. Quem escreve é só a página de vendas, pelo
 * `service_role`. O que este arquivo prova no banco que o kit aplica:
 *
 *   1. a chave primária decide a corrida: o segundo uso do mesmo cartão leva
 *      `23505` (a página trata como "sem teste");
 *   2. só entra impressão (64 hex): número de cartão em texto é recusado;
 *   3. apagar a organização NÃO devolve o direito ao teste: a linha fica, com
 *      `organization_id` nulo;
 *   4. ninguém da API do banco com sessão (`authenticated`) nem `anon` lê ou
 *      escreve: `permission denied`, não zero linhas.
 */

const ORG = randomUUID();
const USUARIO = randomUUID();
const IMPRESSAO = "a".repeat(63) + "1";

const tenta = (papel: "authenticated" | "anon", dml: string) =>
  sql(`
    set role ${papel};
    select set_config('request.jwt.claims', '{"sub":"${USUARIO}","role":"${papel}"}', false);
    create or replace function pg_temp.t() returns text language plpgsql as $$
    begin ${dml}; return 'ok'; exception when others then return 'erro:' || sqlerrm; end $$;
    select pg_temp.t();
  `)
    .split("\n")
    .filter(Boolean)
    .pop() as string;

const doServidor = (dml: string) =>
  sql(`
    create or replace function pg_temp.t() returns text language plpgsql as $$
    begin ${dml}; return 'ok'; exception when others then return 'erro:' || sqlstate; end $$;
    select pg_temp.t();
  `)
    .split("\n")
    .filter(Boolean)
    .pop() as string;

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${USUARIO}', 'cartao-${USUARIO.slice(0, 8)}@invariant.test');
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'cartao-${ORG.slice(0, 8)}', 'Cartão', 'Cartão');
    insert into public.user_organizations (organization_id, user_id, role, accepted_at)
      values ('${ORG}', '${USUARIO}', 'admin', now());
  `);
});

afterAll(() => {
  sql(`
    delete from public.cartoes_que_usaram_teste where impressao = '${IMPRESSAO}';
    delete from public.organizations where id = '${ORG}';
    delete from auth.users where id = '${USUARIO}';
  `);
});

describe("cartoes_que_usaram_teste (0577) · um cartão, um teste", () => {
  it("a primeira reserva entra e a segunda do mesmo cartão leva 23505", () => {
    const grava = `insert into public.cartoes_que_usaram_teste (impressao, organization_id)
                   values ('${IMPRESSAO}', '${ORG}')`;
    expect(doServidor(grava)).toBe("ok");
    expect(doServidor(grava)).toBe("erro:23505");
  });

  it("número de cartão em texto não entra: só a impressão de 64 hex", () => {
    expect(
      doServidor(
        `insert into public.cartoes_que_usaram_teste (impressao) values ('4111111111111111')`,
      ),
    ).toBe("erro:23514");
  });

  it("a sessão da API do banco não lê nem escreve, nem na própria organização", () => {
    for (const papel of ["authenticated", "anon"] as const) {
      expect(tenta(papel, `perform count(*) from public.cartoes_que_usaram_teste`)).toMatch(
        /permission denied/,
      );
      expect(
        tenta(
          papel,
          `insert into public.cartoes_que_usaram_teste (impressao, organization_id) values ('${"b".repeat(64)}', '${ORG}')`,
        ),
      ).toMatch(/permission denied/);
    }
  });

  it("apagar a organização não devolve o teste: a linha fica, sem organização", () => {
    sql(`delete from public.user_organizations where organization_id = '${ORG}';
         delete from public.organizations where id = '${ORG}';`);
    expect(
      sql(`select coalesce(organization_id::text, 'nulo') from public.cartoes_que_usaram_teste
            where impressao = '${IMPRESSAO}';`).trim(),
    ).toBe("nulo");
  });
});
