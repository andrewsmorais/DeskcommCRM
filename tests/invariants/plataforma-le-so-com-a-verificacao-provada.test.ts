/**
 * A LINHA DE PLATAFORMA SÓ LÊ COM A VERIFICAÇÃO PROVADA — migration 0601
 * (auditoria run-7, 20/12/2026).
 *
 * `fn_is_platform_admin()` é o ramo `or` que abre a leitura de TODAS as
 * organizações. A 0500 já exigia o código de duas etapas na escrita direta;
 * a leitura não exigia. Agora: quem tem fator TOTP verificado só passa com
 * sessão `aal2`. Quem não cadastrou fator segue igual (a verificação é opcional).
 *
 * O controle positivo mora em cada caso: a MESMA conta, com aal2 ou sem fator,
 * lê a organização alheia — então o "não lê" do caso aal1 não é cegueira do teste.
 */
import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});
afterAll(() => pool.end());

interface Medida {
  vejoAOrgAlheia: boolean;
  admin: boolean;
  adminFull: boolean;
  temLinha: boolean;
}

async function medir(opcoes: { aal: "aal1" | "aal2"; comFator: boolean; escopo?: "full" | "support_readonly" }): Promise<Medida> {
  const db = await pool.connect();
  const usuario = randomUUID();
  const sessao = randomUUID();
  const orgAlheia = randomUUID();
  try {
    await db.query("begin");
    await db.query("insert into auth.users (id, email) values ($1, $2)", [usuario, `${usuario}@example.test`]);
    await db.query("insert into auth.sessions (id, user_id, aal) values ($1, $2, $3)", [sessao, usuario, opcoes.aal]);
    await db.query(
      "insert into public.platform_admins (user_id, granted_by, scope, mfa_required, reason) values ($1, $1, $2, false, 'teste 0601')",
      [usuario, opcoes.escopo ?? "full"],
    );
    if (opcoes.comFator) {
      await db.query(
        "insert into auth.mfa_factors (id, user_id, status, factor_type) values ($1, $2, 'verified', 'totp')",
        [randomUUID(), usuario],
      );
    }
    await db.query(
      "insert into public.organizations (id, slug, legal_name, display_name) values ($1, $2, 'Alheia 0601', 'Alheia 0601')",
      [orgAlheia, `alheia-0601-${orgAlheia.slice(0, 8)}`],
    );
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: usuario, role: "authenticated", session_id: sessao, aal: opcoes.aal }),
    ]);
    const vistas = await db.query("select id from public.organizations where id = $1", [orgAlheia]);
    const f = await db.query<{ a: boolean; f: boolean; l: boolean }>(
      "select public.fn_is_platform_admin() a, public.fn_is_platform_admin_full() f, public.fn_tem_linha_de_plataforma() l",
    );
    return {
      vejoAOrgAlheia: vistas.rowCount === 1,
      admin: f.rows[0]!.a,
      adminFull: f.rows[0]!.f,
      temLinha: f.rows[0]!.l,
    };
  } finally {
    await db.query("rollback");
    db.release();
  }
}

describe("0601 — a plataforma lê só com a verificação em duas etapas provada", () => {
  it("com fator verificado e sessão só com senha (aal1): não lê a organização alheia", async () => {
    const m = await medir({ aal: "aal1", comFator: true });
    expect(m.vejoAOrgAlheia).toBe(false);
    expect(m.admin).toBe(false);
    expect(m.adminFull).toBe(false);
    // O proxy segue reconhecendo a linha, para o painel PEDIR o código em vez de mandar embora.
    expect(m.temLinha).toBe(true);
  });

  it("controle: a mesma conta com o código provado (aal2) lê", async () => {
    const m = await medir({ aal: "aal2", comFator: true });
    expect(m.vejoAOrgAlheia).toBe(true);
    expect(m.admin).toBe(true);
    expect(m.adminFull).toBe(true);
  });

  it("sem fator cadastrado nada muda: a verificação continua opcional", async () => {
    const m = await medir({ aal: "aal1", comFator: false });
    expect(m.vejoAOrgAlheia).toBe(true);
    expect(m.admin).toBe(true);
  });

  it("escopo só leitura com aal2: lê, mas não é escopo full", async () => {
    const m = await medir({ aal: "aal2", comFator: true, escopo: "support_readonly" });
    expect(m.admin).toBe(true);
    expect(m.adminFull).toBe(false);
  });

  it("só o login e o servidor executam a pergunta do proxy", async () => {
    const r = await pool.query<{ anon: boolean; pub: boolean; auth: boolean }>(
      `select has_function_privilege('anon', 'public.fn_tem_linha_de_plataforma()', 'execute') anon,
              exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                       where p.oid = 'public.fn_tem_linha_de_plataforma()'::regprocedure and a.grantee = 0) pub,
              has_function_privilege('authenticated', 'public.fn_tem_linha_de_plataforma()', 'execute') auth`,
    );
    expect(r.rows[0]).toEqual({ anon: false, pub: false, auth: true });
  });
});
