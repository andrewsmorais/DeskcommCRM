import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * 0569 — o IP e o navegador do clique saem na anonimização.
 *
 * O DEFEITO (auditoria de 21/11/2026): a 0567 passou a guardar em
 * `meta_ads_click_refs.query_raw.cliente` o IP e o user agent de quem clicou
 * no link rastreável (o Pinterest pede os dois). A anonimização não alcançava
 * a tabela: quem pediu para ser anonimizado ficava com IP e navegador
 * guardados. Agora a virada de `is_anonymized` tira só a chave `cliente`; o
 * resto da atribuição (token, utm) fica.
 */

const ORG = randomUUID();
const ALVO = randomUUID();
const OUTRO = randomUUID();

const clienteDe = (contato: string) =>
  sql(
    `select coalesce(query_raw->'cliente'->>'ip', '<sem>') || '|' || (utm->>'utm_source')
       from public.meta_ads_click_refs where contact_id = '${contato}';`,
  ).trim();

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'clique-0569-${ORG.slice(0, 8)}', 'Clique 0569', 'Clique 0569');
    insert into public.contacts (id, organization_id, name) values
      ('${ALVO}', '${ORG}', 'Maria Clique'),
      ('${OUTRO}', '${ORG}', 'João Clique');
    insert into public.meta_ads_click_refs (organization_id, token, utm, query_raw, contact_id, matched_at) values
      ('${ORG}', 'TKALVO', '{"utm_source":"pinterest"}',
       '{"epik":"e1","cliente":{"ip":"203.0.113.7","user_agent":"Mozilla/5.0"}}', '${ALVO}', now()),
      ('${ORG}', 'TKOUTRO', '{"utm_source":"pinterest"}',
       '{"epik":"e2","cliente":{"ip":"198.51.100.9","user_agent":"Mozilla/5.0"}}', '${OUTRO}', now());
  `);
});

afterAll(() => {
  sql(`
    delete from public.meta_ads_click_refs where organization_id = '${ORG}';
    delete from public.contacts where organization_id = '${ORG}';
    delete from public.organizations where id = '${ORG}';
  `);
});

describe("0569 · o IP do clique sai na anonimização", () => {
  it("ANTES: o IP está guardado (controle positivo)", () => {
    expect(clienteDe(ALVO)).toBe("203.0.113.7|pinterest");
  });

  it("anonimizar pela cascata real tira o IP e o navegador, e mantém a atribuição", () => {
    sql(`select public.fn_lgpd_cascade_redact_contact('${ORG}', '${ALVO}', gen_random_uuid());`);
    expect(clienteDe(ALVO)).toBe("<sem>|pinterest");
    expect(
      sql(`select query_raw ? 'cliente' from public.meta_ads_click_refs where contact_id = '${ALVO}';`).trim(),
    ).toBe("f");
  });

  it("o clique de OUTRO contato não é tocado", () => {
    expect(clienteDe(OUTRO)).toBe("198.51.100.9|pinterest");
  });
});
