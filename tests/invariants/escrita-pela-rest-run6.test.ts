/**
 * 0595 (auditoria run-6) — três portas de escrita pela REST, medidas no
 * baseline aplicado como `authenticated` com o JWT de cada pessoa. Toda escrita
 * roda em transação desfeita no fim.
 *
 *   C4  admin da organização NÃO grava `ai_routers` (o modelo do classificador
 *       rodava na chave da instalação);
 *   C8  linha de plataforma `support_readonly`, membro da organização, NÃO grava
 *       vínculo de modelo nem apaga credencial de IA; o dono (`full`) grava;
 *   C10 o admin NÃO emite chave de API com `created_by` de outra conta; com o
 *       próprio id, emite (a rota de tokens segue funcionando).
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GOV_ADMIN, GOV_AGENT_B, GOV_ORG, GOV_SESSION, GOV_VIEWER, seedGov } from "./gov-helpers";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 3,
});
const sessaoViewer = randomUUID();
const sessaoAdmin = randomUUID();
const CREDENCIAL = "dddddddd-0000-4000-8000-0000000000c8";

beforeAll(async () => {
  seedGov();
  await pool.query("insert into auth.sessions(id,user_id,aal) values($1,$2,'aal1'),($3,$4,'aal1')", [
    sessaoViewer,
    GOV_VIEWER,
    sessaoAdmin,
    GOV_ADMIN,
  ]);
});
afterAll(async () => {
  await pool.query("delete from auth.sessions where id in ($1,$2)", [sessaoViewer, sessaoAdmin]);
  await pool.end();
});

type Resultado = { ok: true; linhas: number } | { ok: false; erro: string };

async function como(
  user: string,
  sessao: string,
  comando: string,
  valores: unknown[],
  antes?: (c: pg.PoolClient) => Promise<void>,
): Promise<Resultado> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    if (antes) await antes(c);
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: user, role: "authenticated", aal: "aal1", session_id: sessao }),
    ]);
    const r = await c.query(comando, valores);
    return { ok: true, linhas: r.rowCount ?? 0 };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  } finally {
    await c.query("rollback").catch(() => undefined);
    c.release();
  }
}

const linhaDePlataforma = (scope: "full" | "support_readonly") => async (c: pg.PoolClient) => {
  await c.query(
    "insert into platform_admins(user_id,granted_by,scope,mfa_required,reason) values($1,$1,$2,false,'run-6') " +
      "on conflict (user_id) do update set scope=excluded.scope, revoked_at=null",
    [GOV_VIEWER, scope],
  );
  await c.query(
    "insert into ai_provider_credentials(id,organization_id,provider,label,api_key_encrypted,api_key_iv,api_key_tag,api_key_last4) " +
      "values($1,$2,'openai','run-6','\\x00','\\x00','\\x00','0000')",
    [CREDENCIAL, GOV_ORG],
  );
};

const VINCULO =
  "insert into ai_purpose_bindings(organization_id,purpose,provider,credential_id,model_id) values($1,'agent_turn','openai',null,'gpt-5.4-pro')";

describe("C4 — roteador de IA só pelo servidor", () => {
  it("authenticated não tem escrita em ai_routers nem em ai_router_members", async () => {
    const r = await pool.query<{ t: string; p: string }>(
      `select t, p from unnest(array['public.ai_routers','public.ai_router_members']) t,
              unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p
        where has_table_privilege('authenticated', t, p) or has_table_privilege('anon', t, p)`,
    );
    expect(r.rows).toEqual([]);
  });

  it("o admin da organização é recusado ao gravar o modelo do classificador", async () => {
    const r = await como(
      GOV_ADMIN,
      sessaoAdmin,
      "insert into ai_routers(organization_id,name,channel_session_id,config) values($1,'run-6',$2,$3::jsonb)",
      [GOV_ORG, GOV_SESSION, JSON.stringify({ classifier_model: "gpt-5.4-pro", classifier_provider: "openai" })],
    );
    expect(r.ok).toBe(false);
  });

  it("controle: o servidor (dono do banco) segue gravando", async () => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      const r = await c.query(
        "insert into ai_routers(organization_id,name,channel_session_id) values($1,'run-6',$2)",
        [GOV_ORG, GOV_SESSION],
      );
      expect(r.rowCount).toBe(1);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});

describe("C8 — escrever nas tabelas de IA exige escopo full", () => {
  it("support_readonly membro da organização NÃO grava vínculo de modelo nem apaga credencial", async () => {
    const vinculo = await como(GOV_VIEWER, sessaoViewer, VINCULO, [GOV_ORG], linhaDePlataforma("support_readonly"));
    expect(vinculo.ok).toBe(false);
    const apagar = await como(
      GOV_VIEWER,
      sessaoViewer,
      "delete from ai_provider_credentials where organization_id=$1",
      [GOV_ORG],
      linhaDePlataforma("support_readonly"),
    );
    // RLS de DELETE filtra em silêncio: recusa é erro OU zero linhas.
    expect(apagar.ok ? apagar.linhas : 0).toBe(0);
  });

  it("controle positivo: com escopo full, a mesma pessoa grava o vínculo", async () => {
    const r = await como(GOV_VIEWER, sessaoViewer, VINCULO, [GOV_ORG], linhaDePlataforma("full"));
    expect(r).toEqual({ ok: true, linhas: 1 });
  });
});

describe("C10 — chave de API pela REST só com o próprio autor", () => {
  const inserir = (autor: string) =>
    como(
      GOV_ADMIN,
      sessaoAdmin,
      "insert into api_tokens(organization_id,created_by,name,prefix,token_hash,scopes) " +
        "values($1,$2,'run-6','run6',sha256(gen_random_uuid()::text::bytea),'[\"mcp:read\"]'::jsonb)",
      [GOV_ORG, autor],
    );

  it("created_by de outra conta é recusado", async () => {
    const r = await inserir(GOV_AGENT_B);
    expect(r.ok).toBe(false);
  });

  it("controle positivo: com o próprio id, emite", async () => {
    const r = await inserir(GOV_ADMIN);
    expect(r).toEqual({ ok: true, linhas: 1 });
  });
});
