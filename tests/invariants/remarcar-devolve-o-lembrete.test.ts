import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * REMARCAR DEVOLVE OS LEMBRETES (migration 0610; auditoria run-11, F4).
 *
 * Os degraus já enviados eram da data ANTIGA e ficavam marcados: quem remarcava
 * ao receber o aviso não recebia nenhum para a data nova.
 */

const pool = new pg.Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ??
    `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
});
const org = randomUUID();

async function avisado(): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `insert into calendar_appointments
       (id, organization_id, title, starts_at, ends_at, status, time_zone, reminder_sent_at, reminder_sent_offsets_minutes)
     values ($1, $2, 'Consulta', now() + interval '20 hours', now() + interval '21 hours', 'confirmed',
             'America/Sao_Paulo', now(), '{1440}')`,
    [id, org],
  );
  return id;
}
const lembrete = async (id: string) =>
  (
    await pool.query(
      "select reminder_sent_at, reminder_sent_offsets_minutes from calendar_appointments where id = $1",
      [id],
    )
  ).rows[0] as { reminder_sent_at: Date | null; reminder_sent_offsets_minutes: number[] };

beforeAll(async () => {
  await pool.query(
    "insert into organizations(id,slug,legal_name,display_name) values($1::uuid,$1::text,'Lembrete','Lembrete')",
    [org],
  );
});
afterAll(async () => {
  await pool.query("delete from organizations where id = $1", [org]);
  await pool.end();
});

describe("remarcar um compromisso já avisado", () => {
  it("pela função que a tela, o agente e o Google usam: os degraus voltam", async () => {
    const id = await avisado();
    const { rows } = await pool.query("select revision from calendar_appointments where id = $1", [id]);
    const novo = new Date(Date.now() + 7 * 86_400_000);
    await pool.query("select fn_appointment_change_core($1, $2, $3, $4, false, null)", [
      org,
      id,
      rows[0].revision,
      { starts_at: novo, ends_at: new Date(novo.getTime() + 3_600_000) },
    ]);
    expect(await lembrete(id)).toEqual({ reminder_sent_at: null, reminder_sent_offsets_minutes: [] });
  });

  it("controle: mudar outra coisa, ou o próprio cron carimbar, não devolve o aviso", async () => {
    const id = await avisado();
    await pool.query("update calendar_appointments set notes = 'x', starts_at = starts_at where id = $1", [id]);
    await pool.query(
      "update calendar_appointments set reminder_sent_offsets_minutes = '{1440,180}' where id = $1",
      [id],
    );
    expect((await lembrete(id)).reminder_sent_offsets_minutes).toEqual([1440, 180]);
  });
});
