import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_ADMIN,
  GOV_MANAGER,
  GOV_ORG,
  GOV_SESSION,
  GOV_VIEWER,
  countAs,
  seedGov,
  sql,
  writeCountAs,
} from "./gov-helpers";

/**
 * Migration 0150 — a RLS isolava a organização, mas não aplicava o PAPEL.
 *
 * O `requireRole()` das rotas Next não é a única porta: o PostgREST é exposto ao
 * browser por construção (URL + anon key vão no bundle) e um usuário logado fala
 * com ele direto, com o próprio JWT. Antes desta migration, o papel mais fraco
 * do tenant reescrevia o `system_prompt` do agente — o texto que o bot fala com
 * cliente real —, derrubava o canal de WhatsApp e DELETAVA a credencial de IA.
 *
 * Cada caso vem em par: o papel de baixo é barrado E o papel de cima passa. Um
 * teste só com a metade negativa fica verde se a tabela sumir, se a policy negar
 * todo mundo, ou se a fixture não existir.
 */

const AGENTE_CONFIG = "eeeeeeee-1111-4000-8000-000000000001";
const CRED_CONFIG = "eeeeeeee-2222-4000-8000-000000000001";

function seedConfig(): void {
  sql(`
    insert into public.ai_agents (id, organization_id, name, system_prompt)
      values ('${AGENTE_CONFIG}', '${GOV_ORG}', 'Agente Config', 'PROMPT ORIGINAL')
      on conflict do nothing;
    insert into public.ai_provider_credentials
      (id, organization_id, provider, label, api_key_encrypted, api_key_iv, api_key_tag, api_key_last4)
      values ('${CRED_CONFIG}', '${GOV_ORG}', 'anthropic', 'Chave principal',
              '\\x01'::bytea, '\\x02'::bytea, '\\x03'::bytea, '9999')
      on conflict do nothing;
  `);
}

/**
 * Escrita no AGENTE como `authenticated`. Desde a 0593 o papel do navegador não
 * tem mais INSERT/UPDATE em `ai_agents` (o servidor grava com service role depois
 * de `travarConfigTecnica`), então a recusa chega como "permission denied" — que
 * conta como zero linhas escritas, como a recusa da RLS.
 */
function escritaNoAgente(userId: string, dml: string): number {
  try {
    return writeCountAs(userId, dml);
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr ?? "";
    if (stderr.includes("permission denied")) return 0;
    throw err;
  }
}

/** SELECT como `authenticated`, devolvendo se o comando foi PERMITIDO. */
function podeLer(userId: string, select: string): boolean {
  try {
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${userId}"}', false);
      ${select}
    `);
    return true;
  } catch {
    return false;
  }
}

beforeAll(() => {
  seedGov();
  seedConfig();
});

describe("0150 — escrita de config de IA/canais exige admin", () => {
  it("viewer NÃO reescreve o system_prompt do agente", () => {
    expect(
      escritaNoAgente(
        GOV_VIEWER,
        `update public.ai_agents set system_prompt = 'SEQUESTRADO' where id = '${AGENTE_CONFIG}'`,
      ),
    ).toBe(0);
  });

  it("manager NÃO reescreve o system_prompt (a rota pede admin — a policy espelha)", () => {
    expect(
      escritaNoAgente(
        GOV_MANAGER,
        `update public.ai_agents set system_prompt = 'SEQUESTRADO' where id = '${AGENTE_CONFIG}'`,
      ),
    ).toBe(0);
  });

  it("0593: nem o admin reescreve o agente pela REST — quem grava é o servidor, depois da trava", () => {
    // Até a 0593 este era o "controle positivo" (admin escrevia direto). A auditoria
    // run-5 mostrou que esse mesmo caminho deixava o cliente trocar o modelo que roda
    // na chave da plataforma. A tela segue editando: pelas rotas do servidor.
    expect(
      escritaNoAgente(
        GOV_ADMIN,
        `update public.ai_agents set system_prompt = 'TROCADO PELO ADMIN' where id = '${AGENTE_CONFIG}'`,
      ),
    ).toBe(0);
  });

  it("CONTROLE POSITIVO: viewer continua LENDO o agente (senão a tela quebra)", () => {
    expect(
      countAs(GOV_VIEWER, `select count(*) from public.ai_agents where id = '${AGENTE_CONFIG}';`),
    ).toBe(1);
  });

  it("viewer NÃO derruba o canal de WhatsApp", () => {
    expect(
      writeCountAs(
        GOV_VIEWER,
        `update public.channel_sessions set status = 'STOPPED' where id = '${GOV_SESSION}'`,
      ),
    ).toBe(0);
  });

  it("CONTROLE POSITIVO: admin altera o canal", () => {
    expect(
      writeCountAs(
        GOV_ADMIN,
        `update public.channel_sessions set status = 'STOPPED' where id = '${GOV_SESSION}'`,
      ),
    ).toBe(1);
  });

  it("CONTROLE POSITIVO: viewer continua LENDO o canal", () => {
    expect(
      countAs(
        GOV_VIEWER,
        `select count(*) from public.channel_sessions where id = '${GOV_SESSION}';`,
      ),
    ).toBe(1);
  });
});

describe("0150 — o segredo cifrado some da superfície do browser", () => {
  // O SELECT foi revogado POR COLUNA: as três colunas do segredo saem, as doze
  // que a view consome ficam. Por isso o que se mede aqui é o acesso à COLUNA,
  // não à tabela — `select count(*)` continua permitido e não prova nada.
  it("viewer NÃO lê api_key_encrypted", () => {
    expect(
      podeLer(GOV_VIEWER, `select api_key_encrypted from public.ai_provider_credentials;`),
    ).toBe(false);
  });

  it("admin também NÃO lê api_key_encrypted — nenhum caminho de browser precisa dela", () => {
    expect(
      podeLer(GOV_ADMIN, `select api_key_encrypted from public.ai_provider_credentials;`),
    ).toBe(false);
  });

  it("nem o iv nem o tag saem junto (o trio é o que decifra)", () => {
    expect(podeLer(GOV_ADMIN, `select api_key_iv from public.ai_provider_credentials;`)).toBe(false);
    expect(podeLer(GOV_ADMIN, `select api_key_tag from public.ai_provider_credentials;`)).toBe(
      false,
    );
  });

  it("CONTROLE POSITIVO: a view segura continua legível (é o que a tela consome)", () => {
    expect(
      podeLer(GOV_ADMIN, `select count(*) from public.ai_provider_credentials_safe;`),
    ).toBe(true);
  });

  it("CONTROLE POSITIVO: as colunas não-sensíveis continuam legíveis na tabela base", () => {
    expect(
      podeLer(GOV_ADMIN, `select provider, label, api_key_last4 from public.ai_provider_credentials;`),
    ).toBe(true);
  });

  it("CONTROLE POSITIVO: o servidor (service_role) continua lendo a tabela base", () => {
    const out = sql(`
      set role service_role;
      select count(*) >= 1 from public.ai_provider_credentials where id = '${CRED_CONFIG}';
    `);
    expect(out.trim().endsWith("t")).toBe(true);
  });
});

/**
 * Gate anti-regressão. Nasce VERDE sobre a dívida que existe hoje e vermelho no
 * próximo caso — que é o único jeito de ele viajar junto com a correção em vez
 * de virar 63 falhas que alguém ignora.
 *
 * As tabelas da lista abaixo têm policy `ALL` sem `fn_role_at_least`. A maioria
 * é escrita pelo motor com `service_role` (que bypassa RLS), e apertá-las no
 * mesmo fôlego trocaria um furo por uma parada de produção. Tirar uma daqui só
 * se pode COM o par de casos acima provando papel de baixo barrado e papel de
 * cima passando.
 */
const DIVIDA_RBAC_CONHECIDA = new Set([
  // Saíram na 0509 (rodada 2 da auditoria): channel_knobs, channel_session_health,
  // contact_field_proposals, disclosure_template_*, flywheel_distiller_proposals,
  // agent_inbox_items,
  // followup_*, lead_checkpoints, lead_notes, lead_state, lead_state_transitions,
  // phone_numbers, playbook_*, promise_table_* e skill_* — prova em
  // endurecimento-rodada-2.test.ts.
  // Saíram na 0501 (fila do motor só pelo servidor): cron_jobs, job_queue,
  // llm_calls, outbound_copies, pacing_ledger, send_ledger,
  // storage_redaction_queue e reentry_template_* — prova em
  // fila-do-motor-so-pelo-servidor.test.ts.
  // ai_agent_runs e ai_invocations saíram na 0588: só a plataforma, por comando.
  "agent_cases", "ai_router_decisions",
  "before_send_traces", "channel_session_warmup",
  "contacts", "crm_lead_reactivations", "crm_lead_risk_states",
  "crm_lead_scores", "demanda_conversas", "demandas",
  "flywheel_judge_verdicts",
  "idempotency_keys", "incidents", "judge_alignment_pool", "knowledge_searches",
  "meta_templates", "metrics", "nuvemshop_products", "orders", "org_memory_entries",
  "org_memory_pointers", "org_memory_versions", "organizations",
  "reentry_knob_pointers", "reentry_knob_versions",
  "skill_activations",
  "user_recovery_codes",
]);

describe("0150 — a dívida de RBAC não cresce", () => {
  it("as tabelas já corrigidas têm policy de escrita com fn_role_at_least", () => {
    const corrigidas = [
      "channel_sessions", "ai_agents", "ai_agent_versions", "ai_budgets",
      "ai_routers", "ai_router_members", "ai_purpose_bindings", "ai_provider_credentials",
      // As quatro do acervo entraram na 0181, pelo mesmo motivo e no mesmo
      // formato: um `viewer` DELETAVA `ai_chunks` da própria organização
      // falando direto com o PostgREST, com o JWT dele.
      "ai_knowledge_sources", "ai_knowledge_versions", "ai_chunks", "ai_faq_items",
      // 0509: follow-up, botões do número e números de telefone — gerente escreve.
      "followup_flow_versions", "followup_flow_pointers", "followup_enrollments",
      "followup_enrollment_events", "channel_knobs", "phone_numbers",
      // 0509 (revisão de cobertura): atendente confirma/recusa pela tela.
      "contact_field_proposals",
    ];
    const semRole = sql(`
      select coalesce(string_agg(distinct tablename, ','), '') from pg_policies
       where schemaname = 'public'
         and tablename in (${corrigidas.map((t) => `'${t}'`).join(",")})
         and cmd = 'ALL'
         and (coalesce(qual, '') || coalesce(with_check, '')) not like '%role_at_least%';
    `);
    expect(semRole.trim()).toBe("");
  });

  it("nenhuma tabela NOVA entra com policy ALL só-tenancy", () => {
    const atuais = sql(`
      select coalesce(string_agg(distinct tablename, ',' order by tablename), '') from pg_policies
       where schemaname = 'public'
         and cmd = 'ALL'
         and (coalesce(qual, '') || coalesce(with_check, '')) not like '%role_at_least%';
    `)
      .trim()
      .split(",")
      .filter(Boolean);

    const novas = atuais.filter((t) => !DIVIDA_RBAC_CONHECIDA.has(t));
    expect(novas).toEqual([]);
  });

  it("CONTROLE: a allowlist não guarda tabela que já não existe (senão ela cobre o futuro por acidente)", () => {
    const existentes = new Set(
      sql(
        `select coalesce(string_agg(distinct tablename, ','), '') from pg_policies where schemaname = 'public';`,
      )
        .trim()
        .split(",")
        .filter(Boolean),
    );
    const fantasmas = [...DIVIDA_RBAC_CONHECIDA].filter((t) => !existentes.has(t));
    expect(fantasmas).toEqual([]);
  });
});
