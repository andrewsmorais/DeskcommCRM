import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * 0570 — eventos de negócio só de quem pode, e só do que aconteceu.
 *
 * O DEFEITO (auditoria de 21/11/2026): `emit_event` deixava qualquer membro
 * logado — até um leitor — emitir `lead.stage_changed`, `lead.won` ou
 * `nuvemshop.order_paid`, e os consumidores agiam pelo payload: conversão no
 * Google Ads, follow-up de etapa, webhook assinado para fora.
 *
 * Cada chamada roda numa sessão própria, como a rota da tela, que emite logo
 * depois do próprio UPDATE.
 */

const ORG = randomUUID();
const OUTRA_ORG = randomUUID();
const LEITOR = randomUUID();
const ATENDENTE = randomUUID();
const FUNIL = randomUUID();
const ETAPA_A = randomUUID();
const ETAPA_B = randomUUID();
const LEAD = randomUUID();
const CONTATO = randomUUID();
const LEAD_DE_OUTRA = randomUUID();
const FUNIL_DE_OUTRA = randomUUID();
const ETAPA_DE_OUTRA = randomUUID();

function emitirComo(
  usuario: string | null,
  tipo: string,
  tipoDaEntidade: string,
  entidade: string,
  payload: Record<string, unknown> = {},
): string {
  const quem = usuario
    ? `set role authenticated;
       select set_config('request.jwt.claims', '{"sub":"${usuario}","role":"authenticated"}', false);`
    : `set role service_role;
       select set_config('request.jwt.claims', '{"role":"service_role"}', false);`;
  return sql(`
    ${quem}
    create or replace function pg_temp.tenta() returns text language plpgsql as $$
    begin
      perform public.emit_event('${tipo}', '${tipoDaEntidade}', '${entidade}',
        '${JSON.stringify(payload)}'::jsonb, '{}'::jsonb, '${ORG}');
      return 'ok';
    exception when others then
      return sqlerrm;
    end $$;
    select pg_temp.tenta();
  `)
    .split("\n")
    .filter(Boolean)
    .pop() as string;
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${LEITOR}', 'leitor-0570@invariant.test'),
      ('${ATENDENTE}', 'atendente-0570@invariant.test');
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'eventos-0570-${ORG.slice(0, 8)}', 'Eventos 0570', 'Eventos 0570'),
      ('${OUTRA_ORG}', 'eventos-0570-${OUTRA_ORG.slice(0, 8)}', 'Outra 0570', 'Outra 0570');
    insert into public.user_organizations (organization_id, user_id, role, accepted_at) values
      ('${ORG}', '${LEITOR}', 'viewer', now()),
      ('${ORG}', '${ATENDENTE}', 'agent', now());
    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${FUNIL}', '${ORG}', 'Funil 0570', 'funil-0570'),
      ('${FUNIL_DE_OUTRA}', '${OUTRA_ORG}', 'Funil outra', 'funil-outra-0570');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ETAPA_A}', '${ORG}', '${FUNIL}', 'A', 'a-0570', 1000),
      ('${ETAPA_B}', '${ORG}', '${FUNIL}', 'B', 'b-0570', 2000),
      ('${ETAPA_DE_OUTRA}', '${OUTRA_ORG}', '${FUNIL_DE_OUTRA}', 'X', 'x-0570', 1000);
    insert into public.contacts (id, organization_id, name) values
      ('${CONTATO}', '${ORG}', 'Contato 0570');
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, tags) values
      ('${LEAD}', '${ORG}', '${FUNIL}', '${ETAPA_A}', 'Negócio 0570', '{}'),
      ('${LEAD_DE_OUTRA}', '${OUTRA_ORG}', '${FUNIL_DE_OUTRA}', '${ETAPA_DE_OUTRA}', 'De outra', '{}');
  `);
});

afterAll(() => {
  sql(`
    delete from public.event_log where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.crm_leads where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.contacts where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.crm_stages where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.crm_pipelines where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.user_organizations where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.organizations where id in ('${ORG}', '${OUTRA_ORG}');
    delete from auth.users where id in ('${LEITOR}', '${ATENDENTE}');
  `);
});

describe("0570 · eventos de negócio só de quem pode", () => {
  it("leitor não emite mudança de etapa, nem para a etapa gravada", () => {
    expect(
      emitirComo(LEITOR, "lead.stage_changed", "crm_lead", LEAD, { to_stage_id: ETAPA_A }),
    ).toBe("business_event_forbidden");
  });

  it("tipos que só o servidor produz são recusados para quem chama logado", () => {
    for (const tipo of ["lead.won", "lead.lost", "nuvemshop.order_paid", "contact.birthday"]) {
      expect(emitirComo(ATENDENTE, tipo, "crm_lead", LEAD), tipo).toBe("reserved_server_event");
    }
  });

  it("atendente: etapa do payload diferente da gravada é recusada", () => {
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, { to_stage_id: ETAPA_B }),
    ).toBe("business_event_mismatch");
  });

  it("atendente: negócio de OUTRA organização é recusado", () => {
    expect(
      emitirComo(ATENDENTE, "lead.created", "crm_lead", LEAD_DE_OUTRA, { stage_id: ETAPA_DE_OUTRA }),
    ).toBe("business_event_mismatch");
  });

  it("atendente: depois da mudança gravada, o aviso dela passa (o que a tela faz)", () => {
    sql(`update public.crm_leads set stage_id = '${ETAPA_B}' where id = '${LEAD}';`);
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, {
        from_stage_id: ETAPA_A,
        to_stage_id: ETAPA_B,
      }),
    ).toBe("ok");
    expect(
      emitirComo(ATENDENTE, "contact.tag_added", "contact", CONTATO, { added_tags: ["vip"] }),
    ).toBe("ok");
  });

  it("o servidor (service role) segue emitindo como antes", () => {
    expect(emitirComo(null, "lead.won", "crm_lead", LEAD)).toBe("ok");
    expect(
      emitirComo(null, "lead.stage_changed", "crm_lead", LEAD, { to_stage_id: ETAPA_A }),
    ).toBe("ok");
  });
});
