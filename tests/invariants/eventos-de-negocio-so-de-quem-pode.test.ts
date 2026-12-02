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
const ETAPA_GANHO = randomUUID();
const LEAD_A_GANHAR = randomUUID();
const CONVERSA = randomUUID();
const SESSAO = randomUUID();
const MSG_FALHOU = randomUUID();
const MSG_ENVIADA = randomUUID();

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
      ('${ETAPA_GANHO}', '${ORG}', '${FUNIL}', 'Ganho', 'ganho-0570', 3000),
      ('${ETAPA_DE_OUTRA}', '${OUTRA_ORG}', '${FUNIL_DE_OUTRA}', 'X', 'x-0570', 1000);
    insert into public.contacts (id, organization_id, name) values
      ('${CONTATO}', '${ORG}', 'Contato 0570');
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, tags) values
      ('${LEAD}', '${ORG}', '${FUNIL}', '${ETAPA_A}', 'Negócio 0570', '{}'),
      ('${LEAD_A_GANHAR}', '${ORG}', '${FUNIL}', '${ETAPA_A}', 'A ganhar 0570', '{}'),
      ('${LEAD_DE_OUTRA}', '${OUTRA_ORG}', '${FUNIL_DE_OUTRA}', '${ETAPA_DE_OUTRA}', 'De outra', '{}');
  `);
});

afterAll(() => {
  sql(`
    delete from public.messages where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.conversations where organization_id in ('${ORG}', '${OUTRA_ORG}');
    delete from public.channel_sessions where organization_id in ('${ORG}', '${OUTRA_ORG}');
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

  // A REGRESSÃO que a revisão independente achou: `lead.won` nasce do gatilho
  // `fn_emit_event_on_lead_change`, DENTRO do UPDATE que o atendente faz com a
  // própria sessão. Recusá-lo ali desfazia o UPDATE — ninguém ganhava negócio
  // pela tela. Este caso faz o caminho da tela, não a chamada direta.
  it("atendente logado leva o negócio à etapa de ganho: a escrita passa e o lead.won fica", () => {
    sql(`update public.crm_stages set is_won = true where id = '${ETAPA_GANHO}';`);
    const saida = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${ATENDENTE}","role":"authenticated"}', false);
      create or replace function pg_temp.ganha() returns text language plpgsql as $$
      begin
        update public.crm_leads set stage_id = '${ETAPA_GANHO}', status = 'won', closed_at = now()
         where id = '${LEAD_A_GANHAR}';
        return 'ok';
      exception when others then
        return sqlerrm;
      end $$;
      select pg_temp.ganha();
    `)
      .split("\n")
      .filter(Boolean)
      .pop();
    expect(saida).toBe("ok");
    expect(
      sql(`select count(*) from public.event_log
            where organization_id = '${ORG}' and event_type = 'lead.won'
              and entity_id = '${LEAD_A_GANHAR}';`).trim(),
    ).toBe("1");
  });

  it("aviso de falha só para mensagem que falhou de verdade", () => {
    sql(`
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${SESSAO}', '${ORG}', 'sessao-0570-${SESSAO.slice(0, 8)}', '\\x00'::bytea);
      insert into public.conversations (id, organization_id, contact_id, channel_session_id)
        values ('${CONVERSA}', '${ORG}', '${CONTATO}', '${SESSAO}');
      insert into public.messages
        (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body)
        values
        ('${MSG_FALHOU}', '${ORG}', '${CONVERSA}', '${SESSAO}', '${CONTATO}', 'text', 'outbound', 'failed', 'x'),
        ('${MSG_ENVIADA}', '${ORG}', '${CONVERSA}', '${SESSAO}', '${CONTATO}', 'text', 'outbound', 'sent', 'y');
    `);
    expect(emitirComo(ATENDENTE, "message.failed", "message", MSG_ENVIADA)).toBe(
      "business_event_mismatch",
    );
    expect(emitirComo(LEITOR, "message.failed", "message", MSG_FALHOU)).toBe(
      "business_event_forbidden",
    );
    expect(emitirComo(ATENDENTE, "message.failed", "message", MSG_FALHOU)).toBe("ok");
  });

  it("o servidor (service role) segue emitindo como antes", () => {
    expect(emitirComo(null, "lead.won", "crm_lead", LEAD)).toBe("ok");
    expect(
      emitirComo(null, "lead.stage_changed", "crm_lead", LEAD, { to_stage_id: ETAPA_A }),
    ).toBe("ok");
  });
});

/**
 * 0572 — um aviso de mudança de etapa por ENTRADA na etapa (reforço da
 * auditoria de 21/11/2026). Depois da 0570 o atendente só emitia
 * `lead.stage_changed` para a etapa gravada, mas podia repeti-lo quantas vezes
 * quisesse: cada cópia rearmava follow-up, automação e webhook de saída.
 *
 * Roda depois do bloco da 0570 (mesmo arquivo, em ordem): o LEAD está na etapa
 * B, e o aviso dessa entrada já foi emitido pela sessão do atendente.
 */
describe("0572 · um aviso por entrada na etapa", () => {
  it("o mesmo aviso de novo, sem o negócio ter mudado de etapa, é recusado", () => {
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, {
        from_stage_id: ETAPA_A,
        to_stage_id: ETAPA_B,
      }),
    ).toBe("business_event_replayed");
  });

  it("voltar o card para a etapa é uma entrada NOVA: o aviso dela passa, uma vez", () => {
    sql(`update public.crm_leads set stage_id = '${ETAPA_A}' where id = '${LEAD}';`);
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, {
        from_stage_id: ETAPA_B,
        to_stage_id: ETAPA_A,
      }),
    ).toBe("ok");
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, {
        from_stage_id: ETAPA_B,
        to_stage_id: ETAPA_A,
      }),
    ).toBe("business_event_replayed");
  });

  it("ir e voltar (A→B→A→B): cada entrada tem o seu aviso", () => {
    sql(`update public.crm_leads set stage_id = '${ETAPA_B}' where id = '${LEAD}';`);
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, {
        from_stage_id: ETAPA_A,
        to_stage_id: ETAPA_B,
      }),
    ).toBe("ok");
    sql(`update public.crm_leads set stage_id = '${ETAPA_A}' where id = '${LEAD}';`);
    sql(`update public.crm_leads set stage_id = '${ETAPA_B}' where id = '${LEAD}';`);
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, {
        from_stage_id: ETAPA_A,
        to_stage_id: ETAPA_B,
      }),
    ).toBe("ok");
  });

  // 0573 — achado da revisão independente: a sessão gravava `stage_changed_at`
  // no futuro e, daí em diante, a regra acima nunca mais recusava nada.
  it("a sessão não move o carimbo da entrada na etapa (0573)", () => {
    const antes = sql(`select stage_changed_at from public.crm_leads where id = '${LEAD}';`).trim();
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${ATENDENTE}","role":"authenticated"}', false);
      update public.crm_leads set stage_changed_at = '2099-01-01', title = 'carimbo-0573'
       where id = '${LEAD}';
    `);
    // Controle positivo: a escrita da sessão PASSOU pela RLS (o título mudou);
    // só o carimbo é que ficou como estava.
    expect(sql(`select title from public.crm_leads where id = '${LEAD}';`).trim()).toBe("carimbo-0573");
    expect(sql(`select stage_changed_at from public.crm_leads where id = '${LEAD}';`).trim()).toBe(antes);
    expect(
      emitirComo(ATENDENTE, "lead.stage_changed", "crm_lead", LEAD, {
        from_stage_id: ETAPA_A,
        to_stage_id: ETAPA_B,
      }),
    ).toBe("business_event_replayed");
  });

  it("o servidor (service role) não passa por esta regra", () => {
    expect(
      emitirComo(null, "lead.stage_changed", "crm_lead", LEAD, { to_stage_id: ETAPA_A }),
    ).toBe("ok");
  });
});
