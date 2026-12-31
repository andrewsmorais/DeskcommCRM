/**
 * Migration 0609 (auditoria run-11, LOGIN-1): o vínculo do dono criado pela página de
 * vendas nasceu sem `accepted_at`, e o CRM o tratava como convite pendente (nenhum
 * e-mail do cliente saía). A migration dá a data a ele — e SÓ a ele.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { sql } from "./gov-helpers";

const migration = readFileSync(
  join(
    process.cwd(),
    "supabase/migrations/20261231010000_0609_vinculo_do_dono_aceito.sql",
  ),
  "utf8",
);
const id = (n: number) => `f6090000-0000-4000-8000-00000000000${n}`;

it("preenche o dono do checkout; convidado, revogado, atendente e já aceito ficam como estão", () => {
  const saida = sql(`begin;
    insert into auth.users(id,email) select ('f6090000-0000-4000-8000-00000000000'||n)::uuid, 'v'||n||'@0609.test' from generate_series(1,5) n;
    insert into public.organizations(id,slug,display_name,legal_name,status) values ('${id(9)}','inv-0609','O','O','active');
    insert into public.user_organizations(user_id,organization_id,role,invited_by,accepted_at,revoked_at,created_at) values
      ('${id(1)}','${id(9)}','admin',null,null,null,'2026-12-01'),
      ('${id(2)}','${id(9)}','admin','${id(1)}',null,null,'2026-12-01'),
      ('${id(3)}','${id(9)}','admin',null,null,'2026-12-02','2026-12-01'),
      ('${id(4)}','${id(9)}','agent',null,null,null,'2026-12-01'),
      ('${id(5)}','${id(9)}','admin',null,'2026-12-05',null,'2026-12-01');
    ${migration}
    ${migration}
    select 'r='||string_agg(coalesce(to_char(accepted_at,'DD'),'-'), ',' order by user_id)
      from public.user_organizations where organization_id='${id(9)}';
    rollback;`);
  expect(saida).toContain("r=01,-,-,-,05");
});
