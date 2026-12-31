import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";

import { createInboundTurnHandler } from "@/lib/agent-engine/agent/inbound-turn";
import { resolveConversationTurn } from "@/lib/agent-engine/agent/resolve-turn-agent";
import { createFakeRegistry } from "@/lib/agent-engine/edge/llm/providers";
import { createLogger } from "@/lib/agent-engine/obs/logger";
import * as fila from "@/lib/agent-engine/queue/queue";

/**
 * O cliente nem fica sem resposta, nem recebe duas (auditoria run-11, AG-2 a AG-5 e AG-8).
 *
 * O handler de `inbound_turn` é o de verdade, contra o baseline; só o modelo e o canal são
 * dublês. Cada caso é um fim de turno que terminava mal em silêncio.
 */
if (!process.env.TEST_DB_CONTAINER) {
  throw new Error("TEST_DB_CONTAINER not set — rode via `pnpm test:db` (scripts/test-db.sh)");
}
const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${Number(process.env.TEST_DB_PORT ?? 54329)}/postgres`,
  max: 4,
});

const ORG = "ab110000-0000-4000-8000-000000000001";
const CONTATO = "ab110000-0000-4000-8000-000000000002";
const NUMERO = "ab110000-0000-4000-8000-000000000003";
const CONVERSA = "ab110000-0000-4000-8000-000000000004";

const DIA = new Date("2026-07-28T18:00:00Z"); // 15h em São Paulo
const NOITE = new Date("2026-07-29T02:30:00Z"); // 23h30: fora da janela de envio
const MANHA = new Date("2026-07-29T12:00:00Z"); // 9h do dia seguinte

const USO = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const texto = (t: string) => ({
  content: [{ type: "text" as const, text: t }],
  finishReason: { unified: "stop" as const, raw: undefined }, usage: USO, warnings: [],
});
const envia = (body: string) => ({
  content: [{ type: "tool-call" as const, toolCallId: crypto.randomUUID(), toolName: "send_message", input: JSON.stringify({ body }) }],
  finishReason: { unified: "tool-calls" as const, raw: undefined }, usage: USO, warnings: [],
});
const FECHAMENTO = texto(JSON.stringify({ commitments: [], objections: [], next_action: null, rolling_summary: "x" }));

let relogio = DIA;
let enviados: string[] = [];
let chamadas = 0;
let aoEnviar: () => Promise<unknown> = async () => {};

type Resposta = ReturnType<typeof texto> | ReturnType<typeof envia>;
/** `passos` responde às chamadas do turno; o fechamento é atendido à parte. */
function handler(passos: Array<Resposta | (() => Promise<Resposta>)>) {
  const restantes = [...passos];
  return createInboundTurnHandler({
    crmCfg: { supabase: {} as never },
    llmCfg: { anthropicApiKey: "fake" } as never,
    knobs: {
      historyLimit: 10, maxContextTokens: 1000, notesIndexMaxTokens: 500, maxSteps: 8, queuedRetryDelayMs: 1000,
      breaker: { exactFailureWarn: 2, exactFailureBlock: 5, sameToolFailureWarn: 3, sameToolFailureHalt: 8, noProgressWarn: 3, noProgressBlock: 5 },
    },
    log: createLogger(),
    registry: createFakeRegistry((async (o: { prompt: unknown }) => {
      if (JSON.stringify(o.prompt).includes("Feche o turno AGORA")) return FECHAMENTO;
      chamadas += 1;
      const p = restantes.shift() ?? texto("fim");
      return typeof p === "function" ? p() : p;
    }) as never),
    channel: () => ({
      channel: "dublê",
      send: async (i: { body: string }) => {
        enviados.push(i.body);
        await aoEnviar();
        return { kind: "sent" as const, idempotencyKey: "k", messageId: crypto.randomUUID() };
      },
      sessionHealth: async () => ({ healthy: true, status: "WORKING" }),
      capabilities: () => ({ freeform: true, media: true, audio: true }),
      costPerMessage: () => ({ currency: "BRL", cents: 0 }),
    }) as never,
    clock: () => relogio,
    sleep: async () => {},
  });
}

async function mensagem(corpo: string | null, em: Date, extra: { direcao?: string; via?: string; tipo?: string; derivado?: string } = {}) {
  const id = crypto.randomUUID();
  await pool.query(
    `insert into messages (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status,
       body, sent_via, sent_at, created_at, media_url, media_derived_text, media_derived_status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,$13,$14)`,
    [id, ORG, CONVERSA, NUMERO, CONTATO, extra.tipo ?? "text", extra.direcao ?? "inbound", extra.direcao === "outbound" ? "sent" : "delivered",
      corpo, extra.via ?? "external_device", em, extra.derivado ? "http://x/a.ogg" : null, extra.derivado ?? null, extra.derivado ? "ready" : null],
  );
  return id;
}

async function enfileira(msgId: string) {
  const { job } = await fila.enqueueJob(pool, ORG, {
    kind: "inbound_turn", leadId: CONTATO,
    payload: { conversation_id: CONVERSA, contact_id: CONTATO, channel_session_id: NUMERO, inbound_message_id: msgId, crm_event_id: crypto.randomUUID() },
  });
  return job.id;
}
async function roda(jobId: string, passos: Parameters<typeof handler>[0]) {
  await pool.query("update job_queue set run_after = now() - interval '1 second' where id = $1", [jobId]);
  const [job] = await fila.claimJobs(pool, { workerId: "w", maxConcurrency: 1 });
  expect(job?.id).toBe(jobId);
  await handler(passos)(job!, pool, { workerId: "w" });
}
const avisos = async () =>
  (await pool.query("select kind, title, body, ref_kind, ref_id from agent_inbox_items where organization_id = $1", [ORG])).rows;
const conversa = async () =>
  (await pool.query("select status, bot_silenced_until > now() as calada, bot_silenced_until = 'infinity' as para_sempre from conversations where id = $1", [CONVERSA])).rows[0];

beforeAll(async () => {
  await pool.query("insert into organizations (id, slug, legal_name, display_name) values ($1,'sem-resposta','X','X') on conflict do nothing", [ORG]);
  await pool.query("insert into channel_sessions (id, organization_id, waha_session_name, status, webhook_secret_encrypted) values ($1,$2,'sem-resposta','WORKING','\\x00'::bytea) on conflict do nothing", [NUMERO, ORG]);
  await pool.query(
    `with v as (insert into playbook_versions (organization_id, layer, content) select null, 'platform', 'Assistente de teste.'
       where not exists (select 1 from playbook_pointers where organization_id is null and layer = 'platform') returning id)
     insert into playbook_pointers (organization_id, layer, version_id) select null, 'platform', id from v`,
  );
});
beforeEach(async () => {
  relogio = DIA; enviados = []; chamadas = 0; aoEnviar = async () => {};
  for (const t of ["agent_inbox_items", "send_ledger", "messages", "job_queue", "conversations", "contacts", "recent_copies"])
    await pool.query(`delete from ${t} where organization_id = $1`, [ORG]).catch(() => undefined);
  await pool.query("insert into contacts (id, organization_id, name, phone_number) values ($1,$2,'Tina','+5511900000777')", [CONTATO, ORG]);
  await pool.query("insert into conversations (id, organization_id, contact_id, channel_session_id, status, is_group) values ($1,$2,$3,$4,'ai_handling',false)", [CONVERSA, ORG, CONTATO, NUMERO]);
});

describe("AG-2: o turno que não mandou nada", () => {
  it("o modelo responde só em texto: ganha UMA segunda chance, e o cliente recebe uma resposta", async () => {
    const job = await enfileira(await mensagem("Qual o preço do corte?", DIA));
    await roda(job, [texto("O corte custa R$ 40."), envia("O corte sai por quarenta reais."), envia("Resposta repetida.")]);
    expect(enviados).toEqual(["O corte sai por quarenta reais."]);
    expect(await avisos()).toEqual([]);
  });

  it("insiste em não enviar: a conversa vai para a fila humana, com aviso, e não há terceira tentativa", async () => {
    const job = await enfileira(await mensagem("Vocês atendem domingo?", DIA));
    await roda(job, [texto("Atendemos."), texto("Atendemos sim.")]);
    expect(enviados).toEqual([]);
    expect(chamadas).toBe(2);
    expect(await avisos()).toMatchObject([{ kind: "handoff", ref_kind: "conversation", ref_id: CONVERSA }]);
    // Calada por uma hora (é o que a põe na fila), nunca para sempre.
    expect(await conversa()).toEqual({ status: "pending", calada: true, para_sempre: false });
  });

  it("'ok, obrigado' não obriga resposta nem alarma a equipe", async () => {
    const job = await enfileira(await mensagem("ok, obrigado", DIA));
    await roda(job, [texto(""), texto("SEM_RESPOSTA")]);
    expect(enviados).toEqual([]);
    expect(await avisos()).toEqual([]);
    expect(await conversa()).toMatchObject({ status: "ai_handling" });
  });

  it("controle: turno que enviou não chama a segunda vez", async () => {
    const job = await enfileira(await mensagem("Bom dia, tudo bem?", DIA));
    await roda(job, [envia("Bom dia! Tudo ótimo por aqui."), texto("fim")]);
    expect(enviados).toHaveLength(1);
    expect(chamadas).toBe(2); // o envio e o passo em que o laço encerra
  });
});

it("AG-3: alguém assume enquanto o modelo pensa — a IA não fala por cima, nem insiste", async () => {
  const job = await enfileira(await mensagem("Quero falar do meu pedido", DIA));
  await roda(job, [
    async () => {
      await pool.query("update conversations set bot_silenced_until = 'infinity', status = 'claimed' where id = $1", [CONVERSA]);
      return envia("Posso ajudar com o seu pedido?");
    },
  ]);
  expect(enviados).toEqual([]);
  expect(await avisos()).toEqual([]);
});

it("AG-3: alguém assume entre uma mensagem e outra — o resto da resposta não sai", async () => {
  const [agente, versao] = [crypto.randomUUID(), crypto.randomUUID()];
  await pool.query("insert into ai_agents (id, organization_id, name, system_prompt) values ($1,$2,'A','s')", [agente, ORG]);
  await pool.query(
    `insert into ai_agent_versions (id, organization_id, agent_id, version_number, system_prompt, provider, model, channel_session_id, status, published_at, split_messages, split_max_chars)
     values ($1,$2,$3,1,'s','anthropic','claude-sonnet-4-6',$4,'published',now(),true,80)`,
    [versao, ORG, agente, NUMERO],
  );
  await pool.query("update ai_agents set published_version_id = $1 where id = $2", [versao, agente]);
  try {
    const resposta = envia("O corte sai por quarenta reais e leva meia hora no salão.\n\nQuer que eu veja um horário para você ainda esta semana?");
    await roda(await enfileira(await mensagem("Qual o preço do corte?", DIA)), [resposta, texto("fim")]);
    expect(enviados).toHaveLength(2); // controle: sem ninguém assumir, saem as duas
    enviados = [];
    await pool.query("delete from job_queue where organization_id = $1", [ORG]);
    await pool.query("delete from recent_copies where organization_id = $1", [ORG]).catch(() => undefined);
    aoEnviar = () => pool.query("update conversations set bot_silenced_until = 'infinity', status = 'claimed' where id = $1", [CONVERSA]);
    await roda(await enfileira(await mensagem("E a escova?", new Date(DIA.getTime() + 60_000))), [
      envia("A escova custa sessenta reais e dura uns quarenta minutos.\n\nSe preferir, dá para juntar com a hidratação no mesmo dia."),
      texto("fim"),
    ]);
    expect(enviados).toEqual(["A escova custa sessenta reais e dura uns quarenta minutos."]);
  } finally {
    await pool.query("update ai_agents set published_version_id = null where id = $1", [agente]);
    await pool.query("delete from ai_agents where id = $1", [agente]);
  }
});

describe("AG-4: o turno que esperou a loja abrir", () => {
  const adia = async (respostaEm: Date | null, via = "external_device") => {
    relogio = NOITE;
    const job = await enfileira(await mensagem("Vocês abrem sábado?", new Date(NOITE.getTime() - 60_000)));
    await expect(roda(job, [envia("não era para sair")])).rejects.toThrow(/fora da janela/);
    if (respostaEm) await mensagem("Abrimos sim, das 9 às 14h!", respostaEm, { direcao: "outbound", via });
    relogio = MANHA;
    await roda(job, [envia("Sim, abrimos no sábado."), texto("fim")]);
  };

  it("uma pessoa já respondeu à noite: de manhã a IA não repete", async () => {
    await adia(new Date(NOITE.getTime() + 10 * 60_000));
    expect(enviados).toEqual([]);
    expect(chamadas).toBe(0);
  });

  it("ninguém respondeu: a IA responde na abertura", async () => {
    await adia(null);
    expect(enviados).toEqual(["Sim, abrimos no sábado."]);
  });

  it("o aviso de ausência do WhatsApp e a mensagem do chatbot não contam como resposta de gente", async () => {
    await adia(new Date(NOITE.getTime() - 58_000)); // 2 s depois da mensagem do cliente
    expect(enviados).toHaveLength(1);
    enviados = [];
    chamadas = 0;
    for (const t of ["send_ledger", "messages", "job_queue"]) await pool.query(`delete from ${t} where organization_id = $1`, [ORG]);
    await adia(new Date(NOITE.getTime() + 10 * 60_000), "automation");
    expect(chamadas).toBeGreaterThan(0);
  });
});

describe("AG-5: a tarefa que morreu", () => {
  const mata = async (jobId: string) => {
    await pool.query("update job_queue set attempts = 4, run_after = now() - interval '1 second' where id = $1", [jobId]);
    const [job] = await fila.claimJobs(pool, { workerId: "w", maxConcurrency: 1 });
    return fila.failJob(pool, job!.id, "w", new Error("The model gpt-x is overloaded"));
  };

  it("o aviso leva à conversa, sem citar modelo, e o cliente entra na fila humana", async () => {
    const morto = await mata(await enfileira(await mensagem("oi", DIA)));
    expect(morto).toMatchObject({ status: "dead", last_error: "The model gpt-x is overloaded" });
    const [aviso] = await avisos();
    expect(aviso).toMatchObject({ kind: "job_dead", ref_kind: "conversation", ref_id: CONVERSA, title: "A IA não conseguiu responder um cliente" });
    expect(aviso.body).not.toMatch(/gpt|model/i);
    expect(await conversa()).toEqual({ status: "pending", calada: true, para_sempre: false });
  });

  it("a que morreu DEPOIS de responder não diz que o cliente ficou sem resposta", async () => {
    const jobId = await enfileira(await mensagem("oi", DIA));
    await pool.query("insert into send_ledger (organization_id, contact_id, job_id, seq, body_hash, status) values ($1,$2,$3,1,'h','accepted')", [ORG, CONTATO, jobId]);
    await mata(jobId);
    expect((await avisos())[0].title).toBe("Uma tarefa do assistente não foi concluída");
    expect(await conversa()).toMatchObject({ status: "ai_handling" });
  });
});

it("AG-8: o roteador ouve o áudio — e não toma descrição de foto por fala", async () => {
  const quemAtende = async () => {
    let sinal: string | null = null;
    const r = await resolveConversationTurn(
      pool, {} as never,
      { tenantId: ORG, leadId: CONTATO, jobId: crypto.randomUUID(), conversationId: CONVERSA, channelSessionId: NUMERO, inbound: true },
      {
        log: createLogger(),
        loadActiveRouter: async () => ({ id: "r", name: "r", classifierModel: null, classifierProvider: null, sticky: true, minConfidence: 0.6, fallbackAgentId: "geral",
          members: [{ agentId: "financeiro", intentName: "boleto", intentDescription: "", examples: [] }] }) as never,
        loadPublishedAgentConfigById: async (_d: unknown, _o: unknown, id: string) => ({ agentId: id }) as never,
        classifyIntent: async (_d: unknown, _c: unknown, i: { signal: string }) => { sinal = i.signal; return { intentName: "boleto", confidence: 0.95 } as never; },
        consultarJev: (() => ({ modo: Promise.resolve("comparacao"), estado: Promise.resolve("desligada"), escolha: Promise.resolve(null), observar: () => {} })) as never,
        registrarDecisao: (async () => {}) as never,
      } as never,
    );
    return { agente: (r.config as { agentId: string } | null)?.agentId, sinal };
  };
  await mensagem(null, DIA, { tipo: "audio", derivado: "quero a segunda via do boleto" });
  expect(await quemAtende()).toEqual({ agente: "financeiro", sinal: "quero a segunda via do boleto" });
  await mensagem(null, new Date(DIA.getTime() + 1000), { tipo: "image", derivado: "Foto de um boleto." });
  expect(await quemAtende()).toEqual({ agente: "geral", sinal: null });
});
