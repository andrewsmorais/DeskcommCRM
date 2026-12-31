/** A 101ª empresa com regra também é varrida (auditoria run-11, F6). */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { bancoEmMemoria } from "@/tests/helpers/banco-em-memoria";

import { lerOrganizacoesEmLotes } from "./cron-de-data";

it("lê todas as empresas, em lotes que cabem na URL", async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `org-${i}`);
  const { client } = bancoEmMemoria({ organizations: ids.map((id) => ({ id, timezone: null })) });
  expect((await lerOrganizacoesEmLotes(client, ids, "teste")).map((o) => o.id)).toEqual(ids);
});

it.each(["contact-birthdays", "lead-date-field-due", "lead-time-triggers"])("o cron %s usa a leitura completa", (rota) => {
  const fonte = readFileSync(join(process.cwd(), `app/api/v1/cron/${rota}/route.ts`), "utf8");
  expect(fonte).toContain(`lerOrganizacoesEmLotes(admin, orgsComRegra, "${rota}")`);
  expect(fonte).not.toContain("orgsComRegra.slice(");
});
