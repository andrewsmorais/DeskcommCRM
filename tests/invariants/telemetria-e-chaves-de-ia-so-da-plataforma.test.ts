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
  it.each(TABELAS)("%s: a única política permissiva é a da plataforma", async (t) => {
    const r = await pool.query<{ policyname: string; qual: string | null; with_check: string | null }>(
      `select policyname, qual, with_check from pg_policies
        where schemaname = 'public' and tablename = $1 and permissive = 'PERMISSIVE'`,
      [t],
    );
    expect(r.rows.map((l) => l.policyname)).toEqual([`${t}_so_plataforma`]);
    expect(r.rows[0]!.qual).toMatch(/fn_is_platform_admin\(\)/);
    expect(r.rows[0]!.qual).not.toMatch(/fn_user_org_ids/);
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
      return r.rows;
    } finally {
      await db.query("rollback");
      db.release();
    }
  }

  it("o admin da empresa cliente não lê o teto de IA da própria empresa", async () => {
    expect(await lerTeto(false)).toEqual([]);
  });

  it("a plataforma lê (controle)", async () => {
    expect(await lerTeto(true)).toEqual([{ monthly_limit_cents: 12345 }]);
  });
});
