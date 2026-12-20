/**
 * 0600 — as métricas do Hermes com filtro de data e hora. Tudo é semeado em
 * março de 2001 numa empresa própria, para que nenhum outro teste caia na janela.
 *
 * A pergunta que mais importa é o FUSO: um cancelamento às 02:30 UTC do dia 11
 * é 23:30 do dia 10 em Brasília — e o dono pergunta pelo dia 10.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});

const ORG = randomUUID();
const PLANO = randomUUID();
const SESSAO = randomUUID();
const CONTATO = randomUUID();
const CONVERSA = randomUUID();
const PREFIXO = `herm-${ORG.slice(0, 8)}`;
// O dia 10/03/2001 inteiro no horário de Brasília (-03:00).
const DIA_10 = ["2001-03-10T03:00:00Z", "2001-03-11T03:00:00Z"] as const;

beforeAll(async () => {
  await pool.query(`
    insert into public.organizations (id, slug, legal_name, display_name, created_at)
      values ('${ORG}', '${PREFIXO}', 'Empresa Hermes', 'Empresa Hermes', '2001-03-10T12:30:00Z');
    insert into public.plans (id, name, slug, price_monthly)
      values ('${PLANO}', 'Plano ${PREFIXO}', '${PREFIXO}', 9900);
    insert into public.subscriptions (organization_id, plan_id, status, seats, current_period_end, created_at, canceled_at)
      values ('${ORG}', '${PLANO}', 'canceled', 1, '2001-04-10T00:00:00Z', '2001-03-10T13:00:00Z', '2001-03-11T02:30:00Z');
    insert into public.event_log (organization_id, event_type, entity_kind, payload, created_at)
      values ('${ORG}', 'reembolso.confirmado', 'subscription', '{}'::jsonb, '2001-03-10T15:00:00Z');
    insert into public.llm_calls (organization_id, provider, model, cost_cents, created_at)
      values ('${ORG}', 'openai', 'modelo-${PREFIXO}', 100, '2001-03-10T14:10:00Z'),
             ('${ORG}', 'openai', 'modelo-${PREFIXO}', null, '2001-03-10T14:50:00Z'),
             ('${ORG}', 'openai', 'modelo-${PREFIXO}', 999, '2001-03-12T14:00:00Z');
    insert into public.ajuda_mensagens (organization_id, pergunta, escalou, created_at)
      values ('${ORG}', 'como conecto?', true, '2001-03-10T16:00:00Z');
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', '${PREFIXO}', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name) values ('${CONTATO}', '${ORG}', 'Contato Hermes');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
      values ('${CONVERSA}', '${ORG}', '${CONTATO}', '${SESSAO}', 'open');
    insert into public.messages (organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, sent_via, body, created_at)
      values ('${ORG}', '${CONVERSA}', '${SESSAO}', '${CONTATO}', 'text', 'inbound', 'received', 'external_device', 'segredo do cliente', '2001-03-10T14:20:00Z'),
             ('${ORG}', '${CONVERSA}', '${SESSAO}', '${CONTATO}', 'text', 'outbound', 'sent', 'ai', 'resposta', '2001-03-10T14:21:00Z');
  `);
});

afterAll(async () => {
  await pool.query("delete from public.organizations where id = $1", [ORG]).catch(() => undefined);
  await pool.query("delete from public.plans where id = $1", [PLANO]).catch(() => undefined);
  await pool.end();
});

const serie = async (desde: string, ate: string, agrupar: string, incluirTeste = false) =>
  (
    await pool.query<{ r: Record<string, unknown> }>("select public.fn_admin_serie($1, $2, $3, 'America/Sao_Paulo', $4) r", [
      desde,
      ate,
      agrupar,
      incluirTeste,
    ])
  ).rows[0]!.r as {
    erro?: string;
    totais: Record<string, number>;
    serie: Array<Record<string, number | string>>;
  };

describe("0600 — fn_admin_serie", () => {
  it("o dia 10 em Brasília conta tudo o que aconteceu nele, inclusive o cancelamento das 23:30", async () => {
    const r = await serie(...DIA_10, "dia");
    expect(r.serie).toHaveLength(1);
    expect(r.serie[0]).toMatchObject({ inicio: "2001-03-10T00:00" });
    expect(r.totais).toMatchObject({
      cadastros: 1,
      assinaturas: 1,
      cancelamentos: 1,
      reembolsos: 1,
      ia_chamadas: 2,
      ia_usd_cents: 100,
      mensagens_recebidas: 1,
      mensagens_enviadas: 1,
      perguntas_da_ajuda: 1,
    });
  });

  it("por hora: 24 pontos, a IA às 11h e o cancelamento às 23h de Brasília, zero no resto", async () => {
    const r = await serie(...DIA_10, "hora");
    expect(r.serie).toHaveLength(24);
    const ponto = (h: string) => r.serie.find((p) => p.inicio === `2001-03-10T${h}:00`)!;
    expect(ponto("11")).toMatchObject({ ia_chamadas: 2, mensagens_recebidas: 1 });
    expect(ponto("23")).toMatchObject({ cancelamentos: 1 });
    expect(ponto("05")).toMatchObject({ ia_chamadas: 0, cancelamentos: 0 });
  });

  it("empresa marcada como teste fica fora, a menos que se peça", async () => {
    await pool.query(
      "update public.organizations set settings = coalesce(settings, '{}'::jsonb) || '{\"excluir_das_metricas\": true}' where id = $1",
      [ORG],
    );
    try {
      expect((await serie(...DIA_10, "dia")).totais).toMatchObject({ cadastros: 0, ia_chamadas: 0, mensagens_recebidas: 0 });
      expect((await serie(...DIA_10, "dia", true)).totais).toMatchObject({ cadastros: 1, ia_chamadas: 2 });
    } finally {
      await pool.query("update public.organizations set settings = settings - 'excluir_das_metricas' where id = $1", [ORG]);
    }
  });

  it("recusa período invertido, agrupamento desconhecido e pontos demais", async () => {
    expect((await serie(DIA_10[1], DIA_10[0], "dia")).erro).toBe("periodo_invalido");
    expect((await serie(...DIA_10, "minuto")).erro).toBe("agrupamento_invalido");
    expect((await serie("2001-01-01T00:00:00Z", "2001-03-01T00:00:00Z", "hora")).erro).toBe("pontos_demais");
  });
});

describe("0600 — fn_admin_metricas_ia_periodo e fn_admin_metricas_uso", () => {
  it("gasto de IA do período: só o que caiu dentro, com o nome da empresa", async () => {
    const r = (await pool.query("select public.fn_admin_metricas_ia_periodo($1, $2, false) r", [...DIA_10])).rows[0]!.r;
    // a chamada do dia 12 (999) fica fora
    const minha = r.por_empresa.find((e: { organization_id: string }) => e.organization_id === ORG);
    expect(minha).toMatchObject({ empresa: "Empresa Hermes", chamadas: 2, custo_usd_cents: 100 });
    const modelo = r.por_modelo.find((m: { modelo: string }) => m.modelo === `modelo-${PREFIXO}`);
    expect(modelo).toMatchObject({ chamadas: 2, custo_usd_cents: 100 });
    expect(r.chamadas_sem_preco).toBeGreaterThanOrEqual(1);
  });

  it("uso do período: só números — o texto da conversa nunca sai", async () => {
    const r = (await pool.query("select public.fn_admin_metricas_uso($1, $2, false) r", [...DIA_10])).rows[0]!.r;
    expect(r).toMatchObject({
      mensagens_recebidas: 1,
      mensagens_enviadas: 1,
      mensagens_enviadas_pela_ia: 1,
      empresas_com_conversa: 1,
      perguntas_da_ajuda: 1,
      perguntas_da_ajuda_que_pediram_humano: 1,
    });
    expect(JSON.stringify(r)).not.toContain("segredo do cliente");
    expect(JSON.stringify(r)).not.toContain("como conecto");
  });
});

describe("0600 — quem pode chamar", () => {
  it.each(["fn_admin_serie", "fn_admin_metricas_ia_periodo", "fn_admin_metricas_uso"])(
    "%s: só o service_role (nem anon, nem authenticated)",
    async (nome) => {
      const r = await pool.query<{ papel: string; pode: boolean }>(
        `select papel, has_function_privilege(papel, p.oid, 'execute') pode
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
                unnest(array['anon', 'authenticated', 'service_role']) papel
          where n.nspname = 'public' and p.proname = $1`,
        [nome],
      );
      expect(Object.fromEntries(r.rows.map((x) => [x.papel, x.pode]))).toEqual({
        anon: false,
        authenticated: false,
        service_role: true,
      });
    },
  );

  it("o índice de mensagens por data existe", async () => {
    const r = await pool.query("select 1 from pg_indexes where schemaname = 'public' and indexname = 'idx_messages_created_at'");
    expect(r.rowCount).toBe(1);
  });
});
