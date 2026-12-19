/**
 * 0598 (auditoria run-6) — gravar um pedaço de `organizations.settings` numa
 * instrução só, sem desfazer o que outra tela gravou. E 0597 — nenhuma política
 * de ESCRITA aceita mais o ramo de plataforma sem escopo.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

import { GOV_ORG, seedGov } from "./gov-helpers";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 4,
});

beforeAll(() => seedGov());
afterAll(() => pool.end());

const mesclar = (parcial: unknown, bloco: string | null = null) =>
  pool.query<{ s: Record<string, unknown> | null }>(
    "select public.fn_mesclar_settings_da_organizacao($1, $2::jsonb, $3) s",
    [GOV_ORG, JSON.stringify(parcial), bloco],
  );

describe("0598 — fn_mesclar_settings_da_organizacao", () => {
  it("primeiro nível: troca só as chaves pedidas e preserva o resto", async () => {
    await pool.query("update organizations set settings = $2::jsonb where id = $1", [
      GOV_ORG,
      JSON.stringify({ branding: { nome: "X" }, visibility_mode: "own", security: { mfa_required: true } }),
    ]);
    const r = await mesclar({ campanhas: { ritmo: 5 } });
    expect(r.rows[0]!.s).toMatchObject({
      branding: { nome: "X" },
      visibility_mode: "own",
      security: { mfa_required: true },
      campanhas: { ritmo: 5 },
    });
  });

  it("dentro de um bloco: troca só o campo e preserva os irmãos", async () => {
    await pool.query("update organizations set settings = $2::jsonb where id = $1", [
      GOV_ORG,
      JSON.stringify({ security: { mfa_required: false, outra: 1 }, llm: { provider: "openai" } }),
    ]);
    const r = await mesclar({ mfa_required: true }, "security");
    expect(r.rows[0]!.s).toEqual({ security: { mfa_required: true, outra: 1 }, llm: { provider: "openai" } });
  });

  it("bloco ausente (ou que não é objeto) nasce como objeto", async () => {
    await pool.query("update organizations set settings = '{\"atrito\": 3}'::jsonb where id = $1", [GOV_ORG]);
    const r = await mesclar({ abandono_horas: 48 }, "atrito");
    expect(r.rows[0]!.s).toEqual({ atrito: { abandono_horas: 48 } });
  });

  it("duas escritas em paralelo de chaves diferentes: as duas ficam", async () => {
    await pool.query("update organizations set settings = '{}'::jsonb where id = $1", [GOV_ORG]);
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => mesclar({ [`chave_${i}`]: i })),
    );
    const r = await pool.query<{ s: Record<string, unknown> }>("select settings s from organizations where id = $1", [
      GOV_ORG,
    ]);
    expect(Object.keys(r.rows[0]!.s).sort()).toEqual(Array.from({ length: 8 }, (_, i) => `chave_${i}`).sort());
  });

  it("organização inexistente devolve nulo", async () => {
    const r = await pool.query<{ s: unknown }>(
      "select public.fn_mesclar_settings_da_organizacao('00000000-0000-4000-8000-000000000000', '{}'::jsonb, null) s",
    );
    expect(r.rows[0]!.s).toBeNull();
  });

  it("só o service_role chama", async () => {
    const r = await pool.query<{ anon: boolean; aut: boolean; srv: boolean }>(
      `select has_function_privilege('anon','public.fn_mesclar_settings_da_organizacao(uuid,jsonb,text)','EXECUTE') anon,
              has_function_privilege('authenticated','public.fn_mesclar_settings_da_organizacao(uuid,jsonb,text)','EXECUTE') aut,
              has_function_privilege('service_role','public.fn_mesclar_settings_da_organizacao(uuid,jsonb,text)','EXECUTE') srv`,
    );
    expect(r.rows[0]).toEqual({ anon: false, aut: false, srv: true });
  });
});

describe("0597 — escrita pela plataforma só com escopo full", () => {
  it("nenhuma política permissiva de escrita usa mais o ramo sem escopo", async () => {
    const r = await pool.query<{ t: string; p: string }>(
      `select tablename t, policyname p from pg_policies
        where schemaname='public' and permissive='PERMISSIVE' and cmd in ('INSERT','UPDATE','DELETE','ALL')
          and (coalesce(qual,'')||' '||coalesce(with_check,'')) ~ 'fn_is_platform_admin\\(\\)'`,
    );
    expect(r.rows).toEqual([]);
  });

  it("controle: as de leitura seguem com o ramo de plataforma", async () => {
    const r = await pool.query<{ n: number }>(
      `select count(*)::int n from pg_policies
        where schemaname='public' and cmd='SELECT' and coalesce(qual,'') ~ 'fn_is_platform_admin\\(\\)'`,
    );
    expect(r.rows[0]!.n).toBeGreaterThan(0);
  });

  it("ai_chunks e ai_knowledge_versions não têm escrita para o login", async () => {
    const r = await pool.query(
      `select t, p from unnest(array['public.ai_chunks','public.ai_knowledge_versions']) t,
              unnest(array['INSERT','UPDATE','DELETE']) p
        where has_table_privilege('authenticated', t, p)`,
    );
    expect(r.rows).toEqual([]);
  });
});
