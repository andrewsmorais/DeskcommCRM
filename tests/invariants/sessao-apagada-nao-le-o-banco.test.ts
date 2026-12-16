/**
 * SESSÃO APAGADA NÃO LÊ MAIS O BANCO — migration 0587.
 *
 * Auditoria de 14/12/2026: a REST e o Realtime só conferem a assinatura do
 * JWT. Depois de `fn_encerrar_acessos_do_usuario` (ou de um logout), o JWT da
 * sessão encerrada seguia lendo e gravando até expirar. Agora a RLS, por
 * `fn_user_org_ids()` e `fn_user_role_in_org()`, não enxerga organização
 * nenhuma quando o `session_id` do JWT não existe mais em `auth.sessions`.
 *
 * Cada caso vive numa transação desfeita.
 */
import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});
afterAll(() => pool.end());

interface Cenario {
  org: string;
  usuario: string;
  sessao: string;
}

async function comCenario<T>(
  claims: (c: Cenario) => Record<string, unknown>,
  antes: (db: pg.PoolClient, c: Cenario) => Promise<void>,
  medir: (db: pg.PoolClient, c: Cenario) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  const c: Cenario = { org: randomUUID(), usuario: randomUUID(), sessao: randomUUID() };
  try {
    await db.query("begin");
    await db.query("insert into auth.users (id, email) values ($1, $2)", [c.usuario, `${c.usuario}@example.test`]);
    await db.query(
      "insert into public.organizations (id, slug, legal_name, display_name) values ($1, $2, 'Org 0587', 'Org 0587')",
      [c.org, `org-0587-${c.org.slice(0, 8)}`],
    );
    await db.query(
      "insert into public.user_organizations (user_id, organization_id, role) values ($1, $2, 'admin')",
      [c.usuario, c.org],
    );
    await db.query("insert into auth.sessions (id, user_id) values ($1, $2)", [c.sessao, c.usuario]);
    await antes(db, c);
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims(c))]);
    return await medir(db, c);
  } finally {
    await db.query("rollback");
    db.release();
  }
}

const orgsVisiveis = (db: pg.PoolClient) =>
  db.query<{ id: string }>("select id from public.organizations").then((r) => r.rows.map((l) => l.id));
const papel = (db: pg.PoolClient, org: string) =>
  db.query<{ p: string | null }>("select public.fn_user_role_in_org($1) p", [org]).then((r) => r.rows[0]!.p);

describe("fn_user_org_ids / fn_user_role_in_org recusam JWT de sessão apagada (0587)", () => {
  it("sessão viva: enxerga a própria organização e o papel", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: c.sessao }),
      async () => {},
      async (db, c) => ({ orgs: await orgsVisiveis(db), papel: await papel(db, c.org), org: c.org }),
    );
    expect(r.orgs).toContain(r.org);
    expect(r.papel).toBe("admin");
  });

  it("sessão apagada: não enxerga organização nem papel", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: c.sessao }),
      async (db, c) => {
        await db.query("delete from auth.sessions where id = $1", [c.sessao]);
      },
      async (db, c) => ({ orgs: await orgsVisiveis(db), papel: await papel(db, c.org), org: c.org }),
    );
    expect(r.orgs).not.toContain(r.org);
    expect(r.papel).toBeNull();
  });

  it("sessão apagada pela 0586: o mesmo", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: c.sessao }),
      async (db, c) => {
        await db.query("select public.fn_encerrar_acessos_do_usuario($1)", [c.usuario]);
      },
      async (db, c) => ({ orgs: await orgsVisiveis(db), org: c.org }),
    );
    expect(r.orgs).not.toContain(r.org);
  });

  it("session_id que não é uuid: não enxerga nada", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: "lixo" }),
      async () => {},
      async (db, c) => ({ orgs: await orgsVisiveis(db), org: c.org }),
    );
    expect(r.orgs).not.toContain(r.org);
  });

  it("JWT sem session_id segue como antes (controle)", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated" }),
      async () => {},
      async (db, c) => ({ orgs: await orgsVisiveis(db), org: c.org }),
    );
    expect(r.orgs).toContain(r.org);
  });

  it("super-admin com sessão apagada perde o ramo de super-admin", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: c.sessao }),
      async (db, c) => {
        await db.query("insert into public.platform_admins (user_id, granted_by, reason) values ($1, $1, 'teste 0587')", [c.usuario]);
        await db.query("delete from auth.sessions where id = $1", [c.sessao]);
      },
      async (db) => (await db.query<{ a: boolean }>("select public.fn_is_platform_admin() a")).rows[0]!.a,
    );
    expect(r).toBe(false);
  });

  it("super-admin com sessão viva continua super-admin (controle)", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: c.sessao }),
      async (db, c) => {
        await db.query("insert into public.platform_admins (user_id, granted_by, reason) values ($1, $1, 'teste 0587')", [c.usuario]);
      },
      async (db) => (await db.query<{ a: boolean }>("select public.fn_is_platform_admin() a")).rows[0]!.a,
    );
    expect(r).toBe(true);
  });

  it("a função auxiliar só o service_role executa", async () => {
    const r = await pool.query<{ papel: string; pode: boolean }>(
      `select papel, has_function_privilege(papel, 'public.fn_sessao_do_jwt_viva()', 'execute') pode
         from unnest(array['anon','authenticated','service_role']) papel`,
    );
    expect(Object.fromEntries(r.rows.map((l) => [l.papel, l.pode]))).toEqual({
      anon: false,
      authenticated: false,
      service_role: true,
    });
  });
});

describe("as três funções que sobravam da 0587 (migration 0591)", () => {
  const medirTres = (db: pg.PoolClient, c: Cenario) =>
    db
      .query<{ papel: string | null; plano: boolean; mascara: boolean }>(
        `select public.fn_member_role_in_org($1, $2) papel,
                public.fn_minha_org_alcanca_plano($2, 'essencial') plano,
                public.fn_eu_oculto_telefone($2) mascara`,
        [c.usuario, c.org],
      )
      .then((r) => r.rows[0]!);

  it("sessão viva: papel do membro e máscara desligada (controle)", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: c.sessao }),
      async () => {},
      medirTres,
    );
    expect(r.papel).toBe("admin");
    expect(r.mascara).toBe(false);
  });

  it("sessão apagada: sem papel, sem plano e telefone ESCONDIDO", async () => {
    const r = await comCenario(
      (c) => ({ sub: c.usuario, role: "authenticated", session_id: c.sessao }),
      async (db, c) => {
        await db.query("delete from auth.sessions where id = $1", [c.sessao]);
      },
      medirTres,
    );
    expect(r.papel).toBeNull();
    expect(r.plano).toBe(false);
    expect(r.mascara).toBe(true);
  });
});
