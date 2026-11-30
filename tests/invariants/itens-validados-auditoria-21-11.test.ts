import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Três itens "a validar" da auditoria de segurança de 21/11/2026, confirmados
 * no banco em 30/11/2026 por sonda e consertados nas migrations 0574–0576.
 *
 * Medido ANTES do conserto, com estes mesmos passos:
 *   V6  — o leitor lia o `path_token` de uma fonte da Captação (1 linha);
 *   V9  — o admin do Essencial ligou `ocultar_telefone` e `interface_settings`
 *         de um atendente, e `fn_eu_oculto_telefone` passou a valer (true);
 *   V10 — com o Essencial no limite (2) e 3 usuários, mover um vínculo de outra
 *         empresa para ele passou: 4 ativos.
 *
 * Cada escrita roda como a API do banco a faz: `set role authenticated` com o
 * `sub` de quem chama.
 */

const SEM_PLANO = randomUUID();
const ESSENCIAL = randomUUID();
const ESCALA = randomUUID();
const ADMIN = randomUUID();
const GERENTE = randomUUID();
const LEITOR = randomUUID();
const ATENDENTE = randomUUID();
const ATENDENTE_ESCALA = randomUUID();
const X = [randomUUID(), randomUUID()];
const FUNIL = randomUUID();
const ETAPA = randomUUID();
const TOKEN = `tok-v6-${randomUUID().slice(0, 8)}`;

const como = (u: string, corpo: string) =>
  sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', false);
    ${corpo}
  `)
    .split("\n")
    .filter(Boolean)
    .pop() as string;

/** Roda a escrita como `u` e devolve `ok:<linhas>` ou `erro:<mensagem>`. */
const tenta = (u: string, dml: string) =>
  como(
    u,
    `create or replace function pg_temp.t() returns text language plpgsql as $$
     declare n int; begin ${dml}; get diagnostics n = row_count; return 'ok:' || n;
     exception when others then return 'erro:' || sqlerrm; end $$;
     select pg_temp.t();`,
  );

const ativosEm = (org: string) =>
  sql(`select count(*) from public.user_organizations
        where organization_id = '${org}' and revoked_at is null and role <> 'ai_operator';`).trim();

beforeAll(() => {
  const users = [ADMIN, GERENTE, LEITOR, ATENDENTE, ATENDENTE_ESCALA, ...X];
  sql(`
    insert into auth.users (id, email) values
      ${users.map((u) => `('${u}', 'v-${u.slice(0, 8)}@invariant.test')`).join(",")};
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${SEM_PLANO}', 'v-sem-${SEM_PLANO.slice(0, 8)}', 'Sem plano', 'Sem plano'),
      ('${ESSENCIAL}', 'v-ess-${ESSENCIAL.slice(0, 8)}', 'Essencial', 'Essencial'),
      ('${ESCALA}', 'v-esc-${ESCALA.slice(0, 8)}', 'Escala', 'Escala');
    insert into public.subscriptions(organization_id,status,plan_type,billing_cycle,current_period_end) values
      ('${ESSENCIAL}','active','essencial','monthly', now() + interval '20 days'),
      ('${ESCALA}','active','escala','monthly', now() + interval '20 days');
    insert into public.user_organizations (organization_id, user_id, role, accepted_at) values
      ('${SEM_PLANO}', '${ADMIN}', 'admin', now()),
      ('${ESSENCIAL}', '${ADMIN}', 'admin', now()),
      ('${ESSENCIAL}', '${GERENTE}', 'manager', now()),
      ('${ESSENCIAL}', '${LEITOR}', 'viewer', now()),
      ('${ESSENCIAL}', '${ATENDENTE}', 'agent', now()),
      ('${ESCALA}', '${ADMIN}', 'admin', now()),
      ('${ESCALA}', '${ATENDENTE_ESCALA}', 'agent', now());
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${FUNIL}', '${ESSENCIAL}', 'F', 'f-v6');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${ETAPA}', '${ESSENCIAL}', '${FUNIL}', 'E', 'e-v6', 1000);
    insert into public.webhook_sources (organization_id, name, path_token, default_pipeline_id, default_stage_id)
      values ('${ESSENCIAL}', 'Loja sem segredo', '${TOKEN}', '${FUNIL}', '${ETAPA}');
  `);
});

afterAll(() => {
  sql(`
    delete from public.organizations where id in ('${SEM_PLANO}', '${ESSENCIAL}', '${ESCALA}');
    delete from auth.users where id in ('${[ADMIN, GERENTE, LEITOR, ATENDENTE, ATENDENTE_ESCALA, ...X].join("','")}');
  `);
});

describe("V6 (0574) · o endereço secreto da Captação só para gerente", () => {
  const ve = (u: string) =>
    como(u, `select count(*) from public.webhook_sources where path_token = '${TOKEN}';`);

  it("o leitor não lê a fonte (antes: 1)", () => {
    expect(ve(LEITOR)).toBe("0");
  });

  it("o atendente também não", () => {
    expect(ve(ATENDENTE)).toBe("0");
  });

  it("controle positivo: o gerente lê, como a tela de Webhooks precisa", () => {
    expect(ve(GERENTE)).toBe("1");
  });
});

describe("V9 (0575) · permissões avançadas só no plano que as inclui", () => {
  const doAtendente = `organization_id = '${ESSENCIAL}' and user_id = '${ATENDENTE}'`;

  it("admin do Essencial não liga o telefone oculto pela API do banco (antes: passava)", () => {
    expect(
      tenta(ADMIN, `update public.user_organizations set ocultar_telefone = true where ${doAtendente}`),
    ).toBe("erro:plano_sem_recurso:permissoes_avancadas");
    expect(como(ATENDENTE, `select public.fn_eu_oculto_telefone('${ESSENCIAL}');`)).toBe("f");
  });

  it("...nem a interface por membro", () => {
    expect(
      tenta(
        ADMIN,
        `update public.user_organizations set interface_settings = '{"preset":"simplificada"}'::jsonb where ${doAtendente}`,
      ),
    ).toBe("erro:plano_sem_recurso:permissoes_avancadas");
  });

  it("desligar e voltar ao padrão continuam livres (quem desceu de plano não fica preso)", () => {
    sql(`update public.user_organizations set ocultar_telefone = true,
           interface_settings = '{"preset":"simplificada"}'::jsonb where ${doAtendente};`);
    expect(
      tenta(
        ADMIN,
        `update public.user_organizations set ocultar_telefone = false,
           interface_settings = '{"preset":"completa"}'::jsonb where ${doAtendente}`,
      ),
    ).toBe("ok:1");
  });

  it("controle positivo: no Escala o admin liga", () => {
    expect(
      tenta(
        ADMIN,
        `update public.user_organizations set ocultar_telefone = true
          where organization_id = '${ESCALA}' and user_id = '${ATENDENTE_ESCALA}'`,
      ),
    ).toBe("ok:1");
  });

  it("o ajudante só responde sobre organização de quem pergunta", () => {
    expect(como(ATENDENTE, `select public.fn_minha_org_alcanca_plano('${ESCALA}', 'escala');`)).toBe("f");
    expect(como(ADMIN, `select public.fn_minha_org_alcanca_plano('${ESCALA}', 'escala');`)).toBe("t");
  });
});

describe("V10 (0576) · linha contada no plano não muda de empresa pela sessão", () => {
  it("mover um vínculo de outra empresa para o Essencial é recusado (antes: 4 ativos)", () => {
    const antes = ativosEm(ESSENCIAL);
    expect(
      tenta(
        ADMIN,
        `insert into public.user_organizations (organization_id, user_id, role, accepted_at)
           values ('${SEM_PLANO}', '${X[0]}', 'agent', now())`,
      ),
    ).toBe("ok:1");
    expect(
      tenta(
        ADMIN,
        `update public.user_organizations set organization_id = '${ESSENCIAL}'
          where organization_id = '${SEM_PLANO}' and user_id = '${X[0]}'`,
      ),
    ).toBe("erro:organizacao_imutavel");
    expect(ativosEm(ESSENCIAL)).toBe(antes);
  });

  it("vale também para funil (o mesmo caminho da cota)", () => {
    const funil = randomUUID();
    sql(`insert into public.crm_pipelines (id, organization_id, name, slug)
           values ('${funil}', '${SEM_PLANO}', 'Funil movido', 'f-mov-${funil.slice(0, 6)}');`);
    expect(
      tenta(ADMIN, `update public.crm_pipelines set organization_id = '${ESSENCIAL}' where id = '${funil}'`),
    ).toBe("erro:organizacao_imutavel");
  });

  it("controle positivo: a escrita comum da sessão continua passando", () => {
    expect(
      tenta(
        ADMIN,
        `update public.user_organizations set role = 'agent'
          where organization_id = '${SEM_PLANO}' and user_id = '${X[0]}'`,
      ),
    ).toBe("ok:1");
  });
});
