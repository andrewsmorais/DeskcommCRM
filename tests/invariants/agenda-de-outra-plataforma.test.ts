/**
 * A agenda de outra plataforma (migration 0614) contra o Postgres real: as tabelas fora do
 * alcance do login, a ocupação só para quem é da empresa, e o nosso próprio compromisso
 * que não volta como ocupação alheia.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const container = process.env.TEST_DB_CONTAINER;
if (!container) throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:invariants` (scripts/test-db.sh)");
const PORT = Number(process.env.TEST_DB_PORT ?? 54329);
const pool = new pg.Pool({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 3 });

const A = "61461461-0000-4000-8000-00000000000a";
const B = "61461461-0000-4000-8000-00000000000b";
const ANA = "61461461-0000-4000-8000-0000000000a1";
const BIA = "61461461-0000-4000-8000-0000000000b1";
const CONEXAO = "61461461-0000-4000-8000-0000000000c1";
const MARCADO = "61461461-0000-4000-8000-0000000000d1";
const TABELAS = ["agenda_externa_conexoes", "agenda_externa_ocupacoes", "agenda_externa_vinculos"];
const OCUPADOS = `select to_char(starts_at at time zone 'UTC', 'HH24:MI') h
  from fn_agenda_ocupacao_google_do_dono('${A}', '${ANA}', '2030-01-04T00:00Z', '2030-01-05T00:00Z') order by 1`;

async function como<T extends pg.QueryResultRow>(pessoa: string, sql: string): Promise<T[]> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: pessoa, role: "authenticated" })]);
    await c.query("set local role authenticated");
    return (await c.query<T>(sql)).rows;
  } finally {
    await c.query("rollback");
    c.release();
  }
}

beforeAll(async () => {
  for (const [org, slug, pessoa] of [[A, "agenda-ext-a", ANA], [B, "agenda-ext-b", BIA]]) {
    await pool.query(
      `insert into organizations (id, slug, legal_name, display_name, timezone)
       values ($1, $2::text, $2::text, $2::text, 'America/Sao_Paulo') on conflict (id) do nothing`,
      [org, slug],
    );
    await pool.query(`insert into auth.users (id, email) values ($1, $2) on conflict (id) do nothing`, [pessoa, `${slug}@invariant.local`]);
    await pool.query(
      `insert into user_organizations (organization_id, user_id, role, accepted_at) values ($1, $2, 'admin', now()) on conflict do nothing`,
      [org, pessoa],
    );
  }
  await pool.query(
    `insert into agenda_externa_conexoes (id, organization_id, nome, leitura_modo, escrita, aviso_token) values ($1, $2, 'Outra', 'api', '{}', 'token-614')`,
    [CONEXAO, A],
  );
  await pool.query(`select fn_agenda_externa_trocar($1, $2, $3)`, [
    A,
    CONEXAO,
    JSON.stringify([
      { id: "1", inicio: "2030-01-04T12:00:00Z", fim: "2030-01-04T13:00:00Z" },
      { id: "2", inicio: "2030-01-04T15:00:00Z", fim: "2030-01-04T16:00:00Z" },
    ]),
  ]);
});
afterAll(() => pool.end());

describe("agenda de outra plataforma — banco", () => {
  it("o login não lê nenhuma das três tabelas, nem na própria empresa", async () => {
    for (const pessoa of [ANA, BIA])
      for (const tabela of TABELAS) await expect(como(pessoa, `select * from ${tabela}`)).rejects.toMatchObject({ code: "42501" });
  });

  it("a ocupação chega a quem é da empresa, e a vizinha recebe zero", async () => {
    expect((await como<{ h: string }>(ANA, OCUPADOS)).map((l) => l.h)).toEqual(["12:00", "15:00"]);
    expect(await como(BIA, OCUPADOS)).toEqual([]);
  });

  it("o compromisso que nós mandamos não volta ocupando; cancelado aqui, vira pendência", async () => {
    await pool.query(
      `insert into calendar_appointments (id, organization_id, owner_user_id, title, starts_at, ends_at, time_zone, status)
       values ($1, $2, $3, 'Corte', '2030-01-04T15:00Z', '2030-01-04T16:00Z', 'America/Sao_Paulo', 'confirmed')`,
      [MARCADO, A, ANA],
    );
    await pool.query(
      `insert into agenda_externa_vinculos (organization_id, conexao_id, appointment_id, situacao, enviado_inicio, enviado_fim)
       values ($1, $2, $3, 'enviado', '2030-01-04T15:00Z', '2030-01-04T16:00Z')`,
      [A, CONEXAO, MARCADO],
    );
    const pendentes = async () => (await pool.query(`select * from fn_agenda_externa_pendentes($1)`, [A])).rowCount;
    expect((await como<{ h: string }>(ANA, OCUPADOS)).map((l) => l.h)).toEqual(["12:00"]);
    expect(await pendentes()).toBe(0);
    await pool.query(`update calendar_appointments set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'teste' where id = $1`, [MARCADO]);
    expect(await pendentes()).toBe(1);
  });
});
