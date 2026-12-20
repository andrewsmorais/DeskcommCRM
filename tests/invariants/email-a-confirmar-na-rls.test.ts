/**
 * 0596 (auditoria run-6) — a conta do checkout com o e-mail ainda NÃO provado
 * (`app_metadata.email_a_confirmar = true`) não lê nem grava a organização pela
 * REST; confirmar o e-mail libera na hora (a regra lê `auth.users`, não o JWT).
 * E a reivindicação da conta apaga os códigos de recuperação do comprador.
 * Toda escrita roda em transação desfeita no fim.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GOV_ADMIN, GOV_ORG, seedGov } from "./gov-helpers";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 3,
});
const sessao = randomUUID();

beforeAll(async () => {
  seedGov();
  await pool.query("insert into auth.sessions(id,user_id,aal) values($1,$2,'aal1')", [sessao, GOV_ADMIN]);
});
afterAll(async () => {
  await pool.query("delete from auth.sessions where id=$1", [sessao]);
  await pool.end();
});

/** Roda como o admin da org, com a marca `email_a_confirmar` no valor pedido, e desfaz. */
async function comoAdmin(marca: boolean | null, comando: string, valores: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(
      "update auth.users set raw_app_meta_data = case when $2::boolean is null then coalesce(raw_app_meta_data,'{}') - 'email_a_confirmar' else coalesce(raw_app_meta_data,'{}') || jsonb_build_object('email_a_confirmar', $2::boolean) end where id = $1",
      [GOV_ADMIN, marca],
    );
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: GOV_ADMIN, role: "authenticated", aal: "aal1", session_id: sessao }),
    ]);
    const r = await c.query(comando, valores);
    return { ok: true as const, linhas: r.rowCount ?? 0, rows: r.rows };
  } catch (e) {
    return { ok: false as const, erro: (e as Error).message };
  } finally {
    await c.query("rollback").catch(() => undefined);
    c.release();
  }
}

const EMITIR =
  "insert into api_tokens(organization_id,created_by,name,prefix,token_hash,scopes) " +
  "values($1,$2,'run-6','run6',sha256(gen_random_uuid()::text::bytea),'[\"mcp:read\"]'::jsonb)";

describe("0596 — e-mail não provado não toca a organização pela REST", () => {
  it("com a marca: não enxerga a própria organização e não emite chave de API", async () => {
    const ver = await comoAdmin(true, "select id from organizations where id=$1", [GOV_ORG]);
    expect(ver.ok && ver.linhas).toBe(0);
    const emitir = await comoAdmin(true, EMITIR, [GOV_ORG, GOV_ADMIN]);
    expect(emitir.ok).toBe(false);
  });

  it("controle: com o e-mail provado (marca false) ou sem a marca, segue normal", async () => {
    const provado = await comoAdmin(false, "select id from organizations where id=$1", [GOV_ORG]);
    expect(provado.ok && provado.linhas).toBe(1);
    const semMarca = await comoAdmin(null, EMITIR, [GOV_ORG, GOV_ADMIN]);
    expect(semMarca).toMatchObject({ ok: true, linhas: 1 });
  });

  it("fn_conta_com_email_provado não é chamável pela anon", async () => {
    const r = await pool.query(
      "select has_function_privilege('anon','public.fn_conta_com_email_provado()','EXECUTE') anon",
    );
    expect(r.rows[0].anon).toBe(false);
  });
});

describe("0596 — a reivindicação apaga os códigos de recuperação", () => {
  it("fn_encerrar_acessos_do_usuario remove user_recovery_codes da conta", async () => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("insert into user_recovery_codes(user_id, code_hash) values($1, '\\x01'), ($1, '\\x02')", [
        GOV_ADMIN,
      ]);
      await c.query("select public.fn_encerrar_acessos_do_usuario($1, null)", [GOV_ADMIN]);
      const r = await c.query("select count(*)::int n from user_recovery_codes where user_id=$1", [GOV_ADMIN]);
      expect(r.rows[0].n).toBe(0);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});
