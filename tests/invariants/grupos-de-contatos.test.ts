import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Grupos de contatos (migration 0580): o grupo é a etiqueta do contato.
 *
 *   1. `fn_grupos_de_contatos` lista e conta os grupos SÓ da organização pedida,
 *      sem contato mesclado nem grupo de WhatsApp;
 *   2. `fn_juntar_grupos` põe o grupo novo em quem está em qualquer origem, uma
 *      vez só (repetir não duplica), e não toca a outra organização;
 *   3. `fn_excluir_grupo` tira a etiqueta e o contato continua;
 *   4. `fn_adicionar_ao_grupo` só alcança contatos da organização pedida;
 *   5. `anon` não executa nenhuma delas.
 */
const A = randomUUID();
const B = randomUUID();
const P = `grp-${randomUUID().slice(0, 8)}`;

const um = (q: string) => sql(q).split("\n").filter(Boolean).pop() as string;
const ids: Record<string, string> = {};

beforeAll(() => {
  for (const k of ["a1", "a2", "a3", "mesclado", "b1"]) ids[k] = randomUUID();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${A}', '${P}-a', 'A', 'A'), ('${B}', '${P}-b', 'B', 'B');
    insert into public.contacts (id, organization_id, display_name, tags) values
      ('${ids.a1}', '${A}', 'a1', array['clinicas', 'sp']),
      ('${ids.a2}', '${A}', 'a2', array['dentistas']),
      ('${ids.a3}', '${A}', 'a3', array['outros']),
      ('${ids.mesclado}', '${A}', 'mesclado', array['clinicas']),
      ('${ids.b1}', '${B}', 'b1', array['clinicas']);
    update public.contacts set is_merged_into = '${ids.a1}' where id = '${ids.mesclado}';
  `);
});

afterAll(() => {
  sql(`delete from public.organizations where id in ('${A}', '${B}');`);
});

const grupos = (org: string) =>
  JSON.parse(um(`select coalesce(jsonb_agg(to_jsonb(g) order by g.nome), '[]'::jsonb)::text from public.fn_grupos_de_contatos('${org}') g;`));

describe("grupos de contatos", () => {
  it("lista e conta só a organização pedida, sem mesclado", () => {
    expect(grupos(A)).toEqual([
      { nome: "clinicas", contatos: 1 },
      { nome: "dentistas", contatos: 1 },
      { nome: "outros", contatos: 1 },
      { nome: "sp", contatos: 1 },
    ]);
    expect(grupos(B)).toEqual([{ nome: "clinicas", contatos: 1 }]);
  });

  it("juntar põe o grupo novo uma vez só e não toca a outra organização", () => {
    expect(um(`select public.fn_juntar_grupos('${A}', array['clinicas','dentistas'], 'saude');`)).toBe("2");
    expect(um(`select public.fn_juntar_grupos('${A}', array['clinicas','dentistas'], 'saude');`)).toBe("0");
    expect(grupos(A)).toContainEqual({ nome: "saude", contatos: 2 });
    expect(um(`select count(*) from public.contacts where organization_id = '${B}' and 'saude' = any(tags);`)).toBe("0");
  });

  it("excluir tira o grupo e o contato continua", () => {
    expect(um(`select public.fn_excluir_grupo('${A}', 'saude');`)).toBe("2");
    expect(grupos(A).map((g: { nome: string }) => g.nome)).not.toContain("saude");
    expect(um(`select count(*) from public.contacts where id in ('${ids.a1}', '${ids.a2}');`)).toBe("2");
  });

  it("adicionar ao grupo só alcança contatos da organização pedida", () => {
    expect(um(`select public.fn_adicionar_ao_grupo('${A}', array['${ids.a3}'::uuid, '${ids.b1}'::uuid], 'lista');`)).toBe("1");
    expect(um(`select count(*) from public.contacts where id = '${ids.b1}' and 'lista' = any(tags);`)).toBe("0");
  });

  it("anon não executa nenhuma das funções", () => {
    for (const chamada of [
      `public.fn_grupos_de_contatos('${A}')`,
      `public.fn_juntar_grupos('${A}', array['x'], 'y')`,
      `public.fn_excluir_grupo('${A}', 'x')`,
      `public.fn_adicionar_ao_grupo('${A}', array[]::uuid[], 'x')`,
    ]) {
      const saida = um(`
        set role anon;
        create or replace function pg_temp.t() returns text language plpgsql as $$
        begin perform ${chamada}; return 'ok';
        exception when others then return 'erro:' || sqlstate; end $$;
        select pg_temp.t();
      `);
      expect(saida, chamada).toBe("erro:42501");
    }
  });
});
