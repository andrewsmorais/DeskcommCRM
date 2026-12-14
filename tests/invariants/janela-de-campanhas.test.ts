/**
 * A JANELA DO WORKER DE CAMPANHAS, NUM POSTGRES DE VERDADE — migration 0585.
 *
 * Auditoria de 11/12/2026: a rodada olha UMA campanha por número e pula as
 * outras do mesmo número sem carimbo. Com a janela lida como "as 30 primeiras
 * running", 120 campanhas de uma empresa num número só ocupavam as 30 vagas
 * em toda rodada, e a campanha de outra empresa quase nunca entrava.
 * `fn_janela_de_campanhas` devolve UMA por número, a da vez.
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

const ORG_A = "aaaaaaaa-0585-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-0585-4bbb-8bbb-bbbbbbbbbbbb";
const NUMERO_A = "aaaaaaaa-0585-4aaa-8aaa-000000000001";
const NUMERO_B = "bbbbbbbb-0585-4bbb-8bbb-000000000001";

type Campanha = {
  org: string;
  numero: string;
  inicio: string;
  status?: string;
  olhada?: string | null;
  nome?: string;
};

async function comCampanhas<T>(lista: Campanha[], fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    for (const k of lista) {
      await c.query(
        `insert into campaigns (id, organization_id, name, channel_session_id, base_legal, lia_ref, status, started_at, ultima_avaliacao_em)
         values (gen_random_uuid(), $1, $2, $3, 'legitimate_interest', 'LIA-0585', $4, $5, $6)`,
        [k.org, k.nome ?? "c", k.numero, k.status ?? "running", k.inicio, k.olhada ?? null],
      );
    }
    return await fn(c);
  } finally {
    await c.query("rollback");
    c.release();
  }
}

const janela = async (c: pg.PoolClient, excluir: string[] = [], limite = 30) =>
  (
    await c.query<{ organization_id: string; channel_session_id: string; name: string }>(
      "select organization_id, channel_session_id, name from fn_janela_de_campanhas($1::uuid[], $2)",
      [excluir, limite],
    )
  ).rows;

describe("fn_janela_de_campanhas (0585)", () => {
  it("120 campanhas num número só ocupam UMA vaga, e a da outra empresa entra", async () => {
    const lista: Campanha[] = Array.from({ length: 120 }, (_, i) => ({
      org: ORG_A,
      numero: NUMERO_A,
      inicio: new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString(),
      nome: `a${i}`,
    }));
    lista.push({ org: ORG_B, numero: NUMERO_B, inicio: "2026-12-02T00:00:00Z", nome: "vitima" });
    const linhas = await comCampanhas(lista, (c) => janela(c));
    expect(linhas).toHaveLength(2);
    expect(linhas.map((l) => l.name)).toContain("vitima");
  });

  it("dentro do número, a da vez é a nunca olhada; depois a olhada há mais tempo; depois a mais antiga", async () => {
    const linhas = await comCampanhas(
      [
        { org: ORG_A, numero: NUMERO_A, inicio: "2026-12-01T00:00:00Z", olhada: "2026-12-11T10:00:00Z", nome: "antiga-olhada" },
        { org: ORG_A, numero: NUMERO_A, inicio: "2026-12-03T00:00:00Z", olhada: null, nome: "nova-nunca-olhada" },
      ],
      (c) => janela(c),
    );
    expect(linhas.map((l) => l.name)).toEqual(["nova-nunca-olhada"]);
  });

  it("deixa de fora a organização excluída e quem não está em andamento", async () => {
    const linhas = await comCampanhas(
      [
        { org: ORG_A, numero: NUMERO_A, inicio: "2026-12-01T00:00:00Z", nome: "suspensa" },
        { org: ORG_B, numero: NUMERO_B, inicio: "2026-12-01T00:00:00Z", status: "paused", nome: "pausada" },
      ],
      (c) => janela(c, [ORG_A]),
    );
    expect(linhas).toEqual([]);
  });

  it("respeita o limite e ordena os números por quem foi olhado há mais tempo", async () => {
    const lista: Campanha[] = Array.from({ length: 5 }, (_, i) => ({
      org: ORG_A,
      numero: `aaaaaaaa-0585-4aaa-8aaa-00000000001${i}`,
      inicio: "2026-12-01T00:00:00Z",
      olhada: `2026-12-11T1${i}:00:00Z`,
      nome: `n${i}`,
    }));
    const linhas = await comCampanhas(lista, (c) => janela(c, [], 3));
    expect(linhas.map((l) => l.name)).toEqual(["n0", "n1", "n2"]);
  });

  it("não é chamável por anon nem por authenticated", async () => {
    const { rows } = await pool.query<{ anon: boolean; autenticado: boolean; servico: boolean }>(
      `select has_function_privilege('anon', 'public.fn_janela_de_campanhas(uuid[], integer)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.fn_janela_de_campanhas(uuid[], integer)', 'execute') as autenticado,
              has_function_privilege('service_role', 'public.fn_janela_de_campanhas(uuid[], integer)', 'execute') as servico`,
    );
    expect(rows[0]).toEqual({ anon: false, autenticado: false, servico: true });
  });
});
