/**
 * O resgate da fila (`redriveQueued`) contra o banco real — auditoria run-11, WA-2 e WA-3.
 *
 *   - a vaga roda por EMPRESA: a fila grande de uma não segura a mensagem da outra;
 *   - presa há mais de 6 h não sai: vira falha com motivo e aviso na Central;
 *   - foto sem legenda sai pelo envio completo (antes ocupava a vaga para sempre);
 *   - nada sai duas vezes: reserva antes do canal, e reserva sem desfecho vira falha;
 *   - fora do horário do número não sai, e a espera não ocupa a vaga dos outros;
 *   - a AGENDADA que ficou na fila só vira "enviada" quando a mensagem saiu.
 *
 * Fora: o WhatsApp (servidor HTTP local) e o envio completo (`enviarCompleto`,
 * dublê; o contrato dele está em `session-reconciler.test.ts`).
 */
import http from "node:http";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

import { concluirAgendadasDaFila } from "@/lib/agendadas/executar";
import {
  redriveQueued,
  type QueuedRow,
  type WatchdogConfig,
} from "@/lib/agent-engine/edge/crm/session-reconciler";
import { createLogger } from "@/lib/agent-engine/obs/logger";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 3,
});
const log = createLogger();
const DE_DIA = () => new Date(`${new Date().toISOString().slice(0, 10)}T15:00:00Z`);
const DE_MADRUGADA = () => new Date(`${new Date().toISOString().slice(0, 10)}T06:00:00Z`); // 3h em São Paulo

let waha: http.Server;
let porta = 0;
const textos: string[] = [];
let respostaHttp = 201;

beforeAll(async () => {
  waha = http.createServer((req, res) => {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", () => {
      textos.push((JSON.parse(corpo) as { text: string }).text);
      if (respostaHttp === 0) return void req.socket.destroy(); // caiu depois de receber
      res.writeHead(respostaHttp, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: { id: `3EB0${randomUUID().replaceAll("-", "").slice(0, 16)}` } }));
    });
  });
  await new Promise<void>((ok) => waha.listen(0, "127.0.0.1", ok));
  porta = (waha.address() as { port: number }).port;
});
afterAll(async () => {
  await new Promise<void>((ok) => waha.close(() => ok()));
  await pool.end();
});
beforeEach(async () => {
  textos.length = 0;
  respostaHttp = 201;
  await pool.query("update messages set status = 'sent' where status = 'queued'");
});

const vigia = (troca: Partial<WatchdogConfig> = {}) =>
  redriveQueued(
    pool,
    {
      wahaBaseUrl: `http://127.0.0.1:${porta}`, wahaApiKey: "k", intervalMs: 1000,
      redriveMinAgeMs: 0, redriveBatchSize: 10, redriveSpacingMs: 1, agora: DE_DIA, ...troca,
    },
    log,
  );

async function empresa() {
  const org = randomUUID(), contato = randomUUID(), sessao = randomUUID(), conversa = randomUUID();
  await pool.query("insert into organizations(id,slug,legal_name,display_name) values($1,$2,'Fila','Fila')", [org, `fila-${org.slice(0, 8)}`]);
  await pool.query("insert into contacts(id,organization_id,name,phone_number) values($1,$2,'Cliente',$3)", [contato, org, `+55119${Math.floor(10000000 + Math.random() * 89999999)}`]);
  await pool.query("insert into channel_sessions(id,organization_id,waha_session_name,status,webhook_secret_encrypted) values($1,$2,$3,'WORKING','\\x00'::bytea)", [sessao, org, `fila-${sessao.slice(0, 8)}`]);
  await pool.query("insert into channel_knobs(organization_id,channel_session_id,throttle_ms,jitter_max_ms) values($1,$2,0,0)", [org, sessao]);
  await pool.query("insert into conversations(id,organization_id,contact_id,channel_session_id,status) values($1,$2,$3,$4,'open')", [conversa, org, contato, sessao]);
  return { org, contato, sessao, conversa };
}
type Empresa = Awaited<ReturnType<typeof empresa>>;

async function presa(e: Empresa, o: { ha?: string; via?: string; tipo?: string; body?: string | null; path?: string; meta?: object; por?: string; id?: string } = {}) {
  const id = o.id ?? randomUUID();
  await pool.query(
    `insert into messages(id,organization_id,conversation_id,channel_session_id,contact_id,type,direction,status,
                          body,media_storage_path,sent_via,sent_by_user_id,metadata,created_at,updated_at)
     values($1,$2,$3,$4,$5,$6,'outbound','queued',$7,$8,$9,$10,$11,now()-$12::interval,now()-$12::interval)`,
    [id, e.org, e.conversa, e.sessao, e.contato, o.tipo ?? "text", o.body === undefined ? "oi" : o.body, o.path ?? null,
     o.via ?? "ai", o.por ?? null, JSON.stringify({ queued_reason: "channel_session_not_working", ...o.meta }), o.ha ?? "1 minute"],
  );
  return id;
}
const linha = async (id: string) =>
  (await pool.query<{ status: string; error_code: string | null; error_message: string | null; metadata: Record<string, unknown> }>(
    "select status, error_code, error_message, metadata from messages where id = $1", [id])).rows[0]!;
const avisos = async (org: string) =>
  Number((await pool.query<{ n: string }>("select count(*)::text n from agent_inbox_items where organization_id=$1 and kind='message_send_stuck'", [org])).rows[0]!.n);

describe("fila justa entre empresas", () => {
  it("a fila grande e mais antiga de uma empresa não segura a mensagem da outra", async () => {
    const grande = await empresa();
    const pequena = await empresa();
    for (let i = 0; i < 5; i++) await presa(grande, { ha: `${60 - i} minutes`, body: `grande ${i}` });
    const dela = await presa(pequena, { body: "pequena" });
    await vigia({ redriveBatchSize: 2 });
    expect(textos).toEqual(["grande 0", "pequena"]);
    expect((await linha(dela)).status).toBe("sent");
  });

  it("fora do horário não sai, fica na fila, e não ocupa a vaga de quem pode sair", async () => {
    const dormindo = await empresa();
    const aberta = await empresa();
    await pool.query("update channel_knobs set window_start_hour = 0, window_end_hour = 24 where organization_id = $1", [aberta.org]);
    const a = await presa(dormindo, { ha: "30 minutes", body: "de madrugada" });
    const b = await presa(aberta, { body: "pode" });
    await vigia({ redriveBatchSize: 1, agora: DE_MADRUGADA });
    await vigia({ redriveBatchSize: 1, agora: DE_MADRUGADA });
    expect(textos).toEqual(["pode"]);
    expect((await linha(a)).status).toBe("queued");
    expect((await linha(b)).status).toBe("sent");
    // CONTROLE: de manhã a segurada sai.
    await vigia({ agora: () => new Date(DE_DIA().getTime() + 86_400_000) });
    expect((await linha(a)).status).toBe("sent");
  });

  it("o teto diário do número vale para o reenvio", async () => {
    const e = await empresa();
    await pool.query("update channel_sessions set daily_message_limit = 1 where id = $1", [e.sessao]);
    await presa(e, { ha: "2 minutes", body: "primeira" });
    const segunda = await presa(e, { body: "segunda" });
    await vigia();
    expect(textos).toEqual(["primeira"]);
    expect((await linha(segunda)).status).toBe("queued");
  });

  it("metadata torta de uma empresa não derruba a rodada das outras", async () => {
    const torta = await empresa();
    const sadia = await empresa();
    await presa(torta, { ha: "9 minutes", meta: { reenvio_adiado_ate: "amanhã", reenvio_iniciado_em: { a: 1 }, agendada_id: "x" } });
    const ok = await presa(sadia);
    await vigia();
    expect((await linha(ok)).status).toBe("sent");
  });
});

describe("nada velho, nada calado, nada em dobro", () => {
  it("passou de 6 h: não sai, vira falha com motivo, um aviso na Central e o evento de falha", async () => {
    const e = await empresa();
    const velha = await presa(e, { ha: "7 hours", body: "resposta de ontem" });
    const outra = await presa(e, { ha: "8 hours", tipo: "image", body: null, path: `${e.org}/${e.conversa}/a.jpg` });
    const nova = await presa(e, { ha: "5 hours", body: "ainda vale" });
    await vigia();
    expect(textos).toEqual(["ainda vale"]);
    expect(await linha(velha)).toMatchObject({ status: "failed", error_code: "envio_expirado" });
    expect((await linha(velha)).error_message).toMatch(/não foi enviada/);
    expect((await linha(outra)).status).toBe("failed");
    expect((await linha(nova)).status).toBe("sent");
    expect(await avisos(e.org)).toBe(1);
    const { rows } = await pool.query("select 1 from event_log where event_type='message.failed' and entity_id = $1", [velha]);
    expect(rows).toHaveLength(1);
  });

  it("a digitada na tela não é do vigia: segue com o 'Tentar de novo' de quem escreveu", async () => {
    const e = await empresa();
    const id = await presa(e, { via: "user", ha: "7 hours" });
    await vigia();
    expect(textos).toEqual([]);
    expect((await linha(id)).status).toBe("queued");
  });

  it("foto sem legenda sai pelo envio completo, com a reserva já gravada", async () => {
    const e = await empresa();
    const id = await presa(e, { tipo: "image", body: null, path: `${e.org}/${e.conversa}/a.jpg` });
    const vistos: QueuedRow[] = [];
    const n = await vigia({
      enviarCompleto: async (m) => {
        vistos.push(m);
        expect((await linha(id)).metadata).toHaveProperty("reenvio_iniciado_em");
        await pool.query("update messages set status = 'sent' where id = $1", [id]);
        return { status: "sent" };
      },
    });
    expect(n).toBe(1);
    expect(vistos[0]).toMatchObject({ id, type: "image", media_storage_path: `${e.org}/${e.conversa}/a.jpg` });
    expect(textos).toEqual([]);
    expect((await linha(id)).metadata).toEqual({ redrive: "watchdog" });
  });

  it("caiu no meio do envio: não repete, e depois do prazo aparece como não confirmado", async () => {
    const e = await empresa();
    const id = await presa(e, { body: "uma vez só" });
    respostaHttp = 0;
    expect(await vigia()).toBe(0);
    respostaHttp = 201;
    expect(await vigia()).toBe(0);
    expect(textos).toEqual(["uma vez só"]);
    expect((await linha(id)).status).toBe("queued");
    await pool.query("alter table messages disable trigger trg_messages_updated_at");
    await pool.query("update messages set updated_at = now() - interval '6 minutes' where id = $1", [id]);
    await pool.query("alter table messages enable trigger trg_messages_updated_at");
    await vigia();
    expect(textos).toEqual(["uma vez só"]);
    expect(await linha(id)).toMatchObject({ status: "failed", error_code: "send_timeout" });
    expect(await avisos(e.org)).toBe(1);
  });

  it("sessão ainda não pronta (422) volta para a fila; erro do WAHA (500) vira falha visível", async () => {
    const e = await empresa();
    const id = await presa(e);
    respostaHttp = 422;
    await vigia();
    expect(await linha(id)).toMatchObject({ status: "queued", metadata: { queued_reason: "channel_session_not_working" } });
    respostaHttp = 500;
    await vigia();
    expect(await linha(id)).toMatchObject({ status: "failed", error_code: "waha_error" });
  });

  it("o turno do motor que está rodando agora é o dono do envio", async () => {
    const e = await empresa();
    const { rows } = await pool.query<{ id: string }>("insert into job_queue(organization_id,kind,contact_id,status) values($1,'followup_turn',$2,'running') returning id", [e.org, e.contato]);
    const { rows: l } = await pool.query<{ id: string }>("insert into send_ledger(organization_id,contact_id,job_id,seq,body_hash,status) values($1,$2,$3,1,'h','queued') returning id", [e.org, e.contato, rows[0]!.id]);
    await presa(e, { id: l[0]!.id });
    await vigia();
    expect(textos).toEqual([]);
    await pool.query("update job_queue set status = 'done' where id = $1", [rows[0]!.id]);
    await vigia();
    expect(textos).toEqual(["oi"]);
  });
});

describe("a agendada que ficou na fila", () => {
  async function agendada(e: Empresa) {
    const pessoa = randomUUID(), id = randomUUID();
    await pool.query("insert into auth.users(id,email) values($1,$2)", [pessoa, `${pessoa}@fila.test`]);
    await pool.query(
      `insert into mensagens_agendadas(id,organization_id,conversation_id,contact_id,tipo,texto,enviar_em,criado_por,status)
       values($1,$2,$3,$4,'mensagem','bom dia',now(),$5,'processando')`, [id, e.org, e.conversa, e.contato, pessoa]);
    return { id, pessoa };
  }
  const situacao = async (id: string) =>
    (await pool.query<{ status: string; erro: string | null }>("select status, erro from mensagens_agendadas where id=$1", [id])).rows[0]!;
  const passarUmMinuto = async () => {
    await pool.query("alter table mensagens_agendadas disable trigger trg_mensagens_agendadas_updated_at");
    await pool.query("update mensagens_agendadas set updated_at = now() - interval '2 minutes'");
    await pool.query("alter table mensagens_agendadas enable trigger trg_mensagens_agendadas_updated_at");
  };

  it("o número voltou: sai uma vez, e só então vira enviada", async () => {
    const e = await empresa();
    const a = await agendada(e);
    await presa(e, { via: "user", por: a.pessoa, body: "bom dia", meta: { agendada_id: a.id } });
    await concluirAgendadasDaFila(pool);
    expect((await situacao(a.id)).status).toBe("processando");
    await passarUmMinuto();
    await vigia();
    await vigia();
    expect(textos).toEqual(["bom dia"]);
    expect((await situacao(a.id)).status).toBe("enviada");
  });

  it("passou do prazo: não saiu, com o motivo e a nota na conversa", async () => {
    const e = await empresa();
    const a = await agendada(e);
    await presa(e, { via: "user", por: a.pessoa, ha: "7 hours", meta: { agendada_id: a.id } });
    await passarUmMinuto();
    await vigia();
    expect(textos).toEqual([]);
    expect(await situacao(a.id)).toMatchObject({ status: "falhou", erro: expect.stringMatching(/não foi enviada/) });
    const { rows } = await pool.query<{ body: string }>("select body from conversation_notes where conversation_id=$1", [e.conversa]);
    expect(rows.map((r) => r.body)).toEqual([expect.stringMatching(/A mensagem agendada não saiu/)]);
  });
});
