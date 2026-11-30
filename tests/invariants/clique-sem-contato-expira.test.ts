import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * 0571 — o IP e o navegador do clique que NUNCA virou contato expiram.
 *
 * Reforço da auditoria de segurança de 21/11/2026. A 0569 tira o par quando o
 * contato é anonimizado; o clique sem contato (`contact_id` vazio) ficava com
 * ele para sempre. `fn_expurgar_cliente_de_cliques_sem_contato` tira só a chave
 * `cliente` depois do prazo, em lotes, com piso de 30 dias no corpo.
 */

const ORG = randomUUID();
const CONTATO = randomUUID();

/** IP guardado no clique deste token, ou `<sem>`; a campanha fica ao lado. */
const clienteDe = (token: string) =>
  sql(
    `select coalesce(query_raw->'cliente'->>'ip', '<sem>') || '|' || (utm->>'utm_source')
       from public.meta_ads_click_refs where organization_id = '${ORG}' and token = '${token}';`,
  ).trim();

const linhas = () =>
  sql(`select count(*) from public.meta_ads_click_refs where organization_id = '${ORG}';`).trim();

beforeAll(() => {
  const clique = (token: string, dias: number, contato: string | null) =>
    `('${ORG}', '${token}', '{"utm_source":"pinterest"}',
      '{"epik":"e-${token}","cliente":{"ip":"203.0.113.${dias}","user_agent":"Mozilla/5.0"}}',
      ${contato ? `'${contato}', now()` : "null, null"}, now() - interval '${dias} days')`;
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'clique-0571-${ORG.slice(0, 8)}', 'Clique 0571', 'Clique 0571');
    insert into public.contacts (id, organization_id, name) values ('${CONTATO}', '${ORG}', 'Ana Clique');
    insert into public.meta_ads_click_refs
      (organization_id, token, utm, query_raw, contact_id, matched_at, created_at) values
      ${clique("VELHO", 100, null)},
      ${clique("MEIO", 40, null)},
      ${clique("NOVO", 10, null)},
      ${clique("CASADO", 100, CONTATO)};
  `);
});

afterAll(() => {
  sql(`
    delete from public.meta_ads_click_refs where organization_id = '${ORG}';
    delete from public.contacts where organization_id = '${ORG}';
    delete from public.organizations where id = '${ORG}';
  `);
});

describe("0571 · o IP do clique sem contato expira", () => {
  it("ANTES: os quatro cliques guardam IP (controle positivo)", () => {
    expect(clienteDe("VELHO")).toBe("203.0.113.100|pinterest");
    expect(clienteDe("MEIO")).toBe("203.0.113.40|pinterest");
  });

  it("no prazo padrão (90 dias), só o clique velho e SEM contato perde o IP", () => {
    sql(`select public.fn_expurgar_cliente_de_cliques_sem_contato(null, 10000);`);
    expect(clienteDe("VELHO")).toBe("<sem>|pinterest");
    expect(clienteDe("MEIO")).toBe("203.0.113.40|pinterest");
    expect(clienteDe("NOVO")).toBe("203.0.113.10|pinterest");
    // O clique que casou é da anonimização (0569), nunca desta poda.
    expect(clienteDe("CASADO")).toBe("203.0.113.100|pinterest");
    // A linha fica: a contagem de cliques por link não muda.
    expect(linhas()).toBe("4");
  });

  it("pedir 1 dia não passa do piso de 30: o de 40 dias sai, o de 10 fica", () => {
    sql(`select public.fn_expurgar_cliente_de_cliques_sem_contato(1, 10000);`);
    expect(clienteDe("MEIO")).toBe("<sem>|pinterest");
    expect(clienteDe("NOVO")).toBe("203.0.113.10|pinterest");
  });

  it("rodar de novo não acha nada desta organização (idempotente)", () => {
    sql(`select public.fn_expurgar_cliente_de_cliques_sem_contato(1, 10000);`);
    expect(
      sql(`select count(*) from public.meta_ads_click_refs
            where organization_id = '${ORG}' and query_raw ? 'cliente';`).trim(),
    ).toBe("2");
  });

  it("só a service role executa", () => {
    const pode = (papel: string) =>
      sql(
        `select has_function_privilege('${papel}',
           'public.fn_expurgar_cliente_de_cliques_sem_contato(int,int)', 'execute');`,
      ).trim();
    expect(pode("anon")).toBe("f");
    expect(pode("authenticated")).toBe("f");
    expect(pode("service_role")).toBe("t");
  });
});
