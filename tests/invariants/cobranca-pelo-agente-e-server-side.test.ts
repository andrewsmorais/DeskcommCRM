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

const TABELAS = ["payment_connections", "payment_charges"] as const;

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
});
