/**
 * ENCERRAR OS ACESSOS DE UM USUÁRIO, NUM POSTGRES DE VERDADE — migration 0586.
 *
 * Auditoria de 14/12/2026: quando o dono do e-mail reivindica a conta criada
 * pelo checkout (`reivindicarContaDoCheckout`), a senha vira aleatória e
 * `fn_encerrar_acessos_do_usuario` derruba as sessões (menos a de quem acabou
 * de provar o e-mail), os tokens de API que ele criou e os fatores de dois
 * passos. Só daquele usuário, e só o service_role alcança a função.
 *
 * As chaves estrangeiras não são o assunto: as linhas entram com
 * `session_replication_role = replica`, numa transação sempre desfeita.
 */
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});
afterAll(() => pool.end());

const ALVO = "aaaaaaaa-0586-4aaa-8aaa-aaaaaaaaaaaa";
const OUTRO = "bbbbbbbb-0586-4bbb-8bbb-bbbbbbbbbbbb";
const ORG = "cccccccc-0586-4ccc-8ccc-cccccccccccc";
const SESSAO_MANTIDA = "dddddddd-0586-4ddd-8ddd-dddddddddddd";

async function emTransacao<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(
      `insert into auth.users (id, email) values ($1, 'alvo-0586@example.test'), ($2, 'outro-0586@example.test')`,
      [ALVO, OUTRO],
    );
    await c.query(
      `insert into auth.sessions (id, user_id) values ($3, $1), (gen_random_uuid(), $1), (gen_random_uuid(), $2)`,
      [ALVO, OUTRO, SESSAO_MANTIDA],
    );
    await c.query(
      `insert into public.api_tokens (organization_id, created_by, name, prefix, token_hash)
       values ($3, $1, 'do alvo', 'dsk_a', '\\x01'), ($3, $1, 'do alvo 2', 'dsk_b', '\\x02'),
              ($3, $2, 'do outro', 'dsk_c', '\\x03')`,
      [ALVO, OUTRO, ORG],
    );
    await c.query(
      `insert into public.team_invites (organization_id, email, role, invited_by, expires_at, accepted_at) values
         ($3, 'pendente@example.test', 'admin', $1, now() + interval '1 day', null),
         ($3, 'aceito@example.test', 'agent', $1, now() + interval '1 day', now()),
         ($3, 'do-outro@example.test', 'agent', $2, now() + interval '1 day', null)`,
      [ALVO, OUTRO, ORG],
    );
    await c.query(
      `insert into auth.mfa_factors (id, user_id, status) values
         (gen_random_uuid(), $1, 'verified'), (gen_random_uuid(), $2, 'verified')`,
      [ALVO, OUTRO],
    );
    return await fn(c);
  } finally {
    await c.query("rollback");
    c.release();
  }
}

const n = async (c: pg.PoolClient, sql: string, args: unknown[]) =>
  Number((await c.query<{ n: string }>(sql, args)).rows[0]!.n);

describe("fn_encerrar_acessos_do_usuario (0586)", () => {
  it("derruba sessões, tokens e fatores só do usuário pedido, e preserva a sessão indicada", async () => {
    await emTransacao(async (c) => {
      const r = await c.query<{ r: Record<string, number> }>(
        "select public.fn_encerrar_acessos_do_usuario($1, $2) r",
        [ALVO, SESSAO_MANTIDA],
      );
      expect(r.rows[0]!.r).toEqual({ sessoes: 1, tokens: 2, fatores: 1, convites: 1 });

      expect(await n(c, "select count(*) n from auth.sessions where user_id = $1", [ALVO])).toBe(1);
      expect(await n(c, "select count(*) n from auth.sessions where id = $1", [SESSAO_MANTIDA])).toBe(1);
      expect(await n(c, "select count(*) n from auth.sessions where user_id = $1", [OUTRO])).toBe(1);
      expect(
        await n(c, "select count(*) n from public.api_tokens where created_by = $1 and revoked_at is null", [ALVO]),
      ).toBe(0);
      expect(
        await n(c, "select count(*) n from public.api_tokens where created_by = $1 and revoked_at is null", [OUTRO]),
      ).toBe(1);
      expect(await n(c, "select count(*) n from auth.mfa_factors where user_id = $1", [ALVO])).toBe(0);
      expect(await n(c, "select count(*) n from auth.mfa_factors where user_id = $1", [OUTRO])).toBe(1);
      // Convite pendente do alvo cai; o aceito e o do outro ficam.
      expect(
        await n(c, "select count(*) n from public.team_invites where email = 'pendente@example.test' and revoked_at is not null", []),
      ).toBe(1);
      expect(
        await n(c, "select count(*) n from public.team_invites where email in ('aceito@example.test','do-outro@example.test') and revoked_at is null", []),
      ).toBe(2);
    });
  });

  it("sem sessão a manter, derruba todas as do usuário", async () => {
    await emTransacao(async (c) => {
      await c.query("select public.fn_encerrar_acessos_do_usuario($1)", [ALVO]);
      expect(await n(c, "select count(*) n from auth.sessions where user_id = $1", [ALVO])).toBe(0);
    });
  });

  it("sem usuário, não mexe em nada", async () => {
    await emTransacao(async (c) => {
      const r = await c.query<{ r: Record<string, number> }>(
        "select public.fn_encerrar_acessos_do_usuario(null) r",
      );
      expect(r.rows[0]!.r).toEqual({ sessoes: 0, tokens: 0, fatores: 0, convites: 0 });
      expect(await n(c, "select count(*) n from auth.sessions where user_id = $1", [ALVO])).toBe(2);
    });
  });

  it("só o service_role executa", async () => {
    const r = await pool.query<{ papel: string; pode: boolean }>(
      `select papel, has_function_privilege(papel, 'public.fn_encerrar_acessos_do_usuario(uuid, uuid)', 'execute') pode
         from unnest(array['anon','authenticated','service_role']) papel`,
    );
    expect(Object.fromEntries(r.rows.map((l) => [l.papel, l.pode]))).toEqual({
      anon: false,
      authenticated: false,
      service_role: true,
    });
  });
});
