/**
 * AS TABELAS DA COBRANÇA PELO AGENTE SÃO SERVER-SIDE ONLY (0589) — E ISSO SE MEDE.
 *
 * `payment_connections` guarda a chave da API do BANCO do cliente (cifrada) e o
 * token que prova a origem do aviso de pagamento; `payment_charges`, quanto cada
 * contato pagou e quando. A anon key vai para o browser. O desenho é o mesmo de
 * `ad_insights_connections` (0214), e o porquê de medir PRIVILÉGIO além de
 * comportamento está em `credencial-de-anuncios-e-server-side.test.ts`: tabela
 * nova nasce concedida pelo `ALTER DEFAULT PRIVILEGES` do baseline, e só o
 * `revoke` explícito do apêndice a fecha.
 */
import { describe, expect, it } from "vitest";

import { motivoDoErro, sql } from "./psql-transporte";

// `payment_product_links` (0592): os links de checkout dos produtos da empresa.
const TABELAS = ["payment_connections", "payment_charges", "payment_product_links"] as const;

function erroSob(papel: string, comando: string): string | null {
  try {
    sql(`set role ${papel};\n${comando};\nreset role;`);
    return null;
  } catch (err) {
    return motivoDoErro(err);
  }
}

describe("cobrança pelo agente: tabelas só de servidor", () => {
  it.each(TABELAS)("`%s` tem RLS ligada e nenhuma policy", (tabela) => {
    expect(sql(`select relrowsecurity from pg_class where oid = 'public.${tabela}'::regclass;`).trim()).toBe("t");
    expect(sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = '${tabela}';`).trim()).toBe(
      "0",
    );
  });

  it.each(TABELAS)("`%s`: anon e authenticated não têm privilégio nenhum", (tabela) => {
    for (const papel of ["anon", "authenticated"]) {
      const privilegios = sql(`
        select coalesce(string_agg(distinct privilege_type, ','), 'NENHUM')
          from information_schema.role_table_grants
         where table_schema = 'public' and table_name = '${tabela}' and grantee = '${papel}';
      `).trim();
      expect(privilegios, `${papel} em ${tabela}`).toBe("NENHUM");
      const erro = erroSob(papel, `select count(*) from public.${tabela}`);
      expect(erro, `${papel} leu ${tabela} SEM erro — a tabela está exposta`).not.toBeNull();
      expect(erro).toContain("permission denied");
    }
  });

  it("a cobrança paga exige data, e o estado só aceita o vocabulário do código", () => {
    const checks = sql(`
      select string_agg(conname, ',' order by conname) from pg_constraint
       where conrelid = 'public.payment_charges'::regclass and contype = 'c';
    `);
    expect(checks).toContain("payment_charges_paga_tem_data");
    expect(checks).toContain("payment_charges_status_conhecido");
  });

  it("apagar o contato não apaga a cobrança (o dinheiro recebido não some)", () => {
    const regra = sql(`
      select confdeltype from pg_constraint
       where conrelid = 'public.payment_charges'::regclass and contype = 'f'
         and confrelid = 'public.contacts'::regclass;
    `).trim();
    expect(regra).toBe("n");
  });

  it("0592: o banco aceita Mercado Pago e InfinitePay, e recusa banco que o código não conhece", () => {
    const org = sql(`insert into public.organizations (slug, legal_name, display_name) values ('org-0592-' || substr(md5(random()::text), 1, 8), 'Org 0592', 'Org 0592') returning id;`).trim().split("\n")[0]!.trim();
    for (const banco of ["asaas", "mercadopago", "infinitepay"]) {
      sql(`insert into public.payment_connections (organization_id, provider, api_key_encrypted) values ('${org}', '${banco}', '\\x00');`);
    }
    const erro = erroSob("postgres", `insert into public.payment_connections (organization_id, provider, api_key_encrypted) values ('${org}', 'pagseguro', '\\x00')`);
    expect(erro).toContain("payment_connections_provider_conhecido");
    expect(sql(`select count(*) from public.payment_connections where organization_id = '${org}' and selected_at is null;`).trim()).toBe("3");
    sql(`delete from public.organizations where id = '${org}';`);
  });

  it("0592: link de produto só de plataforma conhecida, em https e com preço positivo", () => {
    const checks = sql(`
      select string_agg(conname, ',' order by conname) from pg_constraint
       where conrelid = 'public.payment_product_links'::regclass and contype = 'c';
    `);
    expect(checks).toContain("payment_product_links_plataforma_conhecida");
    expect(checks).toContain("payment_product_links_link_https");
    expect(checks).toContain("payment_product_links_preco_positivo");
  });

  it("0594: a plataforma do link é exatamente a lista do código (Stone e Ton inclusas)", async () => {
    const { PLATAFORMAS_DE_PRODUTO } = await import("@/lib/pagamentos/links-de-produto");
    const def = sql(`
      select pg_get_constraintdef(oid) from pg_constraint
       where conrelid = 'public.payment_product_links'::regclass
         and conname = 'payment_product_links_plataforma_conhecida';
    `);
    const noBanco = [...def.matchAll(/'([a-z]+)'::text/g)].map((m) => m[1]).sort();
    expect(noBanco).toEqual([...PLATAFORMAS_DE_PRODUTO].sort());
  });
});
