/**
 * TELEMETRIA E CHAVES DE IA: SÓ A PLATAFORMA LÊ — migration 0588.
 *
 * Auditoria de 15/12/2026. Decisão do dono: o cliente nunca vê provedor,
 * modelo, chave, teto nem custo de IA. A RLS destas tabelas era "é da sua
 * organização", e qualquer membro lia tudo pela REST com a anon key e o próprio
 * JWT. Agora a única política permissiva de cada uma é a da plataforma.
 *
 * Mede o banco depois do baseline inteiro (install + update) — o bloco da 0588
 * fica no fim do arquivo porque blocos anteriores recriam políticas de
 * organização a cada atualização, e quem vale é o último.
 */
import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});
afterAll(() => pool.end());

const TABELAS = [
  "llm_calls",
  "ai_agent_runs",
  "ai_invocations",
  "ai_budgets",
  "ai_purpose_bindings",
  "jev_observacoes",
  "jev_router_decisions",
  "ai_provider_credentials",
] as const;

describe("0588 — políticas", () => {
  it.each(TABELAS)("%s: as políticas permissivas são só as da plataforma, uma por comando", async (t) => {
    const r = await pool.query<{ policyname: string; cmd: string; regra: string }>(
      `select policyname, cmd, coalesce(qual, '') || ' ' || coalesce(with_check, '') regra from pg_policies
        where schemaname = 'public' and tablename = $1 and permissive = 'PERMISSIVE'
        order by policyname`,
      [t],
    );
    expect(r.rows.map((l) => l.policyname)).toEqual(
      ["delete", "insert", "select", "update"].map((c) => `${t}_plataforma_${c}`),
    );
    for (const l of r.rows) {
      // Ler: qualquer linha de plataforma. Escrever: só escopo `full` (0595, run-6 C8).
      expect(l.regra, l.policyname).toMatch(
        l.cmd === "SELECT" ? /fn_is_platform_admin\(\)/ : /fn_is_platform_admin_full\(\)/,
      );
      expect(l.regra, l.policyname).not.toMatch(/fn_user_org_ids|fn_role_at_least/);
    }
  });

  it.each(["ai_agent_runs", "ai_invocations", "llm_calls"])(
    "%s: authenticated não insere, altera nem apaga",
    async (t) => {
      const r = await pool.query<{ p: string; pode: boolean }>(
        `select p, has_table_privilege('authenticated', $1, p) pode
           from unnest(array['INSERT','UPDATE','DELETE']) p`,
        [`public.${t}`],
      );
      expect(r.rows.filter((l) => l.pode).map((l) => l.p)).toEqual([]);
    },
  );
});

describe("0588 — leitura de verdade", () => {
  async function lerTeto(comoPlataforma: boolean) {
    const db = await pool.connect();
    const org = randomUUID();
    const usuario = randomUUID();
    try {
      await db.query("begin");
      await db.query("insert into auth.users (id, email) values ($1, $2)", [usuario, `${usuario}@example.test`]);
      await db.query(
        "insert into public.organizations (id, slug, legal_name, display_name) values ($1, $2, 'Org 0588', 'Org 0588')",
        [org, `org-0588-${org.slice(0, 8)}`],
      );
      await db.query(
        "insert into public.user_organizations (user_id, organization_id, role) values ($1, $2, 'admin')",
        [usuario, org],
      );
      await db.query(
        "insert into public.ai_budgets (organization_id, monthly_limit_cents) values ($1, 12345) on conflict (organization_id) do update set monthly_limit_cents = 12345",
        [org],
      );
      await db.query(
        `insert into public.ai_provider_credentials
           (organization_id, provider, label, api_key_encrypted, api_key_iv, api_key_tag, api_key_last4)
         values ($1, 'openai', 'chave 0588', '\\x00'::bytea, '\\x00'::bytea, '\\x00'::bytea, '0588')`,
        [org],
      );
      if (comoPlataforma) {
        await db.query(
          "insert into public.platform_admins (user_id, granted_by, reason) values ($1, $1, 'teste 0588')",
          [usuario],
        );
      }
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: usuario, role: "authenticated" }),
      ]);
      const r = await db.query<{ monthly_limit_cents: number }>(
        "select monthly_limit_cents from public.ai_budgets where organization_id = $1",
        [org],
      );
      const c = await db.query<{ label: string }>(
        "select label from public.ai_provider_credentials_safe where organization_id = $1",
        [org],
      );
      return { teto: r.rows, credenciais: c.rows.map((l) => l.label) };
    } finally {
      await db.query("rollback");
      db.release();
    }
  }

  it("o admin da empresa cliente não lê o teto nem as chaves de IA da própria empresa", async () => {
    expect(await lerTeto(false)).toEqual({ teto: [], credenciais: [] });
  });

  it("a plataforma lê (controle)", async () => {
    expect(await lerTeto(true)).toEqual({
      teto: [{ monthly_limit_cents: 12345 }],
      credenciais: ["chave 0588"],
    });
  });
});
