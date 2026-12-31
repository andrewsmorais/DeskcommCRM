/**
 * Instagram, Messenger, TikTok e Telegram pela API oficial (migration 0612), contra o Postgres real:
 * vocabulário, uma conta viva numa empresa só, os tokens fora do alcance do login, e o
 * comentário isolado por empresa e sem repetição.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const container = process.env.TEST_DB_CONTAINER;
if (!container) throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:invariants` (scripts/test-db.sh)");
const PORT = Number(process.env.TEST_DB_PORT ?? 54329);
const pool = new pg.Pool({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`, max: 3 });

const A = "61261261-0000-4000-8000-00000000000a";
const B = "61261261-0000-4000-8000-00000000000b";
const PESSOA_DA_B = "61261261-0000-4000-8000-0000000000b1";
const canais: Record<string, string> = {};
const criar = `insert into channel_sessions (organization_id, provider, rede_conta_id, webhook_secret_encrypted, status)
               values ($1, $2, $3, '\\x00', 'WORKING') returning id`;

async function erro(sql: string, params: unknown[]): Promise<{ code?: string; constraint?: string }> {
  try {
    await pool.query(sql, params);
    return {};
  } catch (e) {
    return e as { code?: string; constraint?: string };
  }
}

beforeAll(async () => {
  for (const [org, slug] of [[A, "redes-a"], [B, "redes-b"]])
    await pool.query(
      `insert into organizations (id, slug, legal_name, display_name, timezone)
       values ($1, $2::text, $2::text, $2::text, 'America/Sao_Paulo') on conflict (id) do nothing`,
      [org, slug],
    );
  await pool.query(`insert into auth.users (id, email) values ($1, 'redes-b@invariant.local') on conflict (id) do nothing`, [PESSOA_DA_B]);
  await pool.query(
    `insert into user_organizations (organization_id, user_id, role, accepted_at) values ($1, $2, 'admin', now()) on conflict do nothing`,
    [B, PESSOA_DA_B],
  );
  for (const rede of ["instagram", "facebook", "tiktok", "telegram"])
    canais[rede] = (await pool.query(criar, [A, rede, `conta-${rede}`])).rows[0].id;
});
afterAll(() => pool.end());

describe("redes pela API oficial — banco", () => {
  it("sem a conta, o provider é recusado", async () => {
    for (const rede of ["instagram", "facebook", "tiktok", "telegram"])
      expect((await erro(criar, [A, rede, null])).constraint).toBe("channel_sessions_provider_ref_check");
  });

  it("a mesma conta não fica viva em duas empresas; arquivada, volta a poder", async () => {
    expect((await erro(criar, [B, "instagram", "conta-instagram"])).code).toBe("23505");
    // O mesmo id em OUTRA rede é outra conta.
    expect((await erro(criar, [B, "telegram", "conta-instagram"])).code).toBeUndefined();
    await pool.query(criar, [A, "instagram", "outra"]);
    await pool.query(`update channel_sessions set archived_at = now() where rede_conta_id = 'outra'`);
    expect((await erro(criar, [B, "instagram", "outra"])).code).toBeUndefined();
  });

  it("a conversa e o arquivo do webhook aceitam as três", async () => {
    const c = await pool.query(
      `insert into contacts (organization_id, name, source, social_identity) values ($1, 'Ana', 'tiktok', 'tiktok:x:1') returning id`,
      [A],
    );
    const conv = await pool.query(`select public.fn_upsert_wa_conversation($1, $2, $3) as id`, [A, c.rows[0].id, canais.tiktok]);
    for (const canal of ["instagram", "facebook", "tiktok", "telegram"]) {
      await pool.query(`update conversations set channel = $2 where id = $1`, [conv.rows[0].id, canal]);
      await pool.query(
        `insert into webhook_events_log (organization_id, channel_session_id, provider, http_method, raw_body, status)
         values ($1, $2, $3, 'POST', '{}', 'received')`,
        [A, canais[canal], canal],
      );
    }
  });

  it("o login não lê os tokens, e lê a conta", async () => {
    const pode = async (coluna: string) =>
      (await pool.query(`select has_column_privilege('authenticated', 'public.channel_sessions', $1, 'SELECT') as pode`, [coluna])).rows[0].pode;
    expect(await pode("rede_token_encrypted")).toBe(false);
    expect(await pode("rede_renovacao_encrypted")).toBe(false);
    expect(await pode("rede_conta_id")).toBe(true);
  });

  it("comentário: não repete, e uma empresa não vê o da outra", async () => {
    const f = await pool.query(`insert into chatbot_flows (organization_id, name) values ($1, 'Comentou') returning id`, [A]);
    const novo = `insert into rede_comentarios (organization_id, channel_session_id, comentario_id, publicacao_id, autor_id, flow_id)
                  values ($1, $2, $3, 'p1', 'ana', $4)`;
    await pool.query(novo, [A, canais.instagram, "c1", f.rows[0].id]);
    expect((await erro(novo, [A, canais.instagram, "c1", f.rows[0].id])).code).toBe("23505");
    expect((await erro(novo, [A, canais.instagram, "c2", f.rows[0].id])).code).toBe("23505");

    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: PESSOA_DA_B, role: "authenticated" })]);
      await client.query("set local role authenticated");
      expect((await client.query(`select id from rede_comentarios`)).rowCount).toBe(0);
      await expect(
        client.query(`insert into rede_comentarios (organization_id, channel_session_id, comentario_id, autor_id) values ($1, $2, 'x', 'y')`, [B, canais.instagram]),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("anonimizar o contato apaga o rastro do comentário e cancela a mensagem pendente", async () => {
    const c = await pool.query(
      `insert into contacts (organization_id, name, source, social_identity) values ($1, 'Ana', 'instagram', 'instagram:x:lgpd') returning id`,
      [A],
    );
    const conv = await pool.query(`select public.fn_upsert_wa_conversation($1, $2, $3) as id`, [A, c.rows[0].id, canais.instagram]);
    await pool.query(`update conversations set provider_conversation_id = 'ana-lgpd' where id = $1`, [conv.rows[0].id]);
    const l = await pool.query(
      `insert into rede_comentarios (organization_id, channel_session_id, comentario_id, autor_id, contact_id)
       values ($1, $2, 'c-lgpd', 'ana-lgpd', $3) returning id`,
      [A, canais.instagram, c.rows[0].id],
    );
    await pool.query(`update contacts set is_anonymized = true, anonymized_at = now() where id = $1`, [c.rows[0].id]);
    const pessoa = await pool.query(
      `select c.social_identity, v.provider_conversation_id from contacts c join conversations v on v.contact_id = c.id where c.id = $1`,
      [c.rows[0].id],
    );
    expect(pessoa.rows).toEqual([{ social_identity: null, provider_conversation_id: null }]);
    const { rows } = await pool.query(`select autor_id, comentario_id, direto_enviado_em from rede_comentarios where id = $1`, [l.rows[0].id]);
    expect(rows[0].autor_id).toBe(`anonimizado:${l.rows[0].id}`);
    expect(rows[0].comentario_id).toBe(`anonimizado:${l.rows[0].id}`);
    expect(rows[0].direto_enviado_em).not.toBeNull();
  });
});
