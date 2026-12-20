/**
 * As ferramentas de MÉTRICA do Hermes (pedido do dono, 19/12/2026: "total
 * leitura de todas as métricas ... com filtros de data, hora"): o período que o
 * dono escreve chega certo ao banco, o dinheiro volta em reais/dólares, a
 * auditoria guarda o período e nenhuma resposta traz texto de conversa.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Metricas from "./metricas";

const auditados: Array<Record<string, unknown>> = [];
const chamadas: Array<{ fn: string; args: unknown[] }> = [];

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: Record<string, unknown>) => {
    auditados.push(e);
  }),
}));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, count: 1, limit: 60, window_sec: 60 })),
}));
vi.mock("@/lib/admin/metricas", async (original) => {
  const real = await original<typeof Metricas>();
  const anota =
    <T,>(fn: string, dados: T) =>
    async (...args: unknown[]) => {
      chamadas.push({ fn, args });
      return { ok: true as const, dados };
    };
  const zeros = Object.fromEntries(real.CHAVES_DA_SERIE.map((k) => [k, 0]));
  return {
    ...real,
    lerSerie: vi.fn(
      anota("lerSerie", {
        fuso: "America/Sao_Paulo",
        agrupado_por: "hora",
        totais: { ...zeros, cancelamentos: 2, ia_usd_cents: 1234 },
        serie: [{ inicio: "2026-12-01T08:00", ...zeros, cancelamentos: 2, ia_usd_cents: 1234 }],
      }),
    ),
    lerGastoDeIA: vi.fn(
      anota("lerGastoDeIA", {
        chamadas: 10,
        custo_usd_cents: 250,
        chamadas_sem_preco: 0,
        chamadas_com_erro: 1,
        tokens_entrada: 100,
        tokens_saida: 50,
        tokens_cache: 0,
        por_modelo: [{ modelo: "gpt-4.1-mini", chamadas: 10, custo_usd_cents: 250 }],
        por_finalidade: [],
        por_empresa: [{ organization_id: "o1", empresa: "Sorriso", chamadas: 10, custo_usd_cents: 250 }],
      }),
    ),
    lerUso: vi.fn(
      anota("lerUso", {
        empresas_com_conversa: 3,
        mensagens_recebidas: 40,
        mensagens_enviadas: 35,
        mensagens_enviadas_pela_ia: 30,
        mensagens_enviadas_por_pessoas: 5,
        contatos_novos: 8,
        conversas_novas: 9,
        leads_novos: 4,
        leads_ganhos: 2,
        leads_perdidos: 1,
        valor_ganho_cents: 150000,
        casos_abertos: 3,
        casos_fechados: 2,
        casos_esperando_agora: 1,
        perguntas_da_ajuda: 6,
        perguntas_da_ajuda_que_pediram_humano: 1,
        numeros_whatsapp_conectados_agora: 3,
        agentes_publicados_agora: 2,
      }),
    ),
    lerUsuariosAtivos: vi.fn(anota("lerUsuariosAtivos", { agora: 4, hoje: 12, semana: 30 })),
    lerClientes: vi.fn(
      anota("lerClientes", {
        resumo_atual: { total: 5, pagando: 3, teste: 1, atrasado: 0, cancelado: 1, reembolsado: 0, mrr_cents: 59700 },
        no_periodo: { cadastros: 2, assinaturas: 1, cancelamentos: 1, reembolsos: 0, ia_usd_cents: 300 },
        por_plano: [],
        clientes_total: 1,
        clientes: [
          {
            organization_id: "o1",
            empresa: "Sorriso",
            nome: "Ana",
            email: "ana@x.com",
            telefone: "62988771234",
            plano: "impulso",
            situacao: "cancelado",
            mensal_cents: 19900,
            entrou_em: "2026-11-01T00:00:00Z",
            cancelou_em: "2026-12-01T12:00:00Z",
            reembolsado_em: null,
            ia_usd_cents: 300,
          },
        ],
      }),
    ),
  };
});

import { AVISO_DE_TEXTO_DE_CLIENTE, criarMcpDoDono } from "./mcp-do-dono";

async function conectar() {
  const server = criarMcpDoDono({ id: "chave-1", criadaPor: "dono-1" }, "req-1");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "teste", version: "1" });
  await client.connect(b);
  return client;
}
const corpo = (r: unknown) => JSON.parse(((r as { content: Array<{ text: string }> }).content)[0]?.text ?? "{}");

beforeEach(() => {
  auditados.length = 0;
  chamadas.length = 0;
});

describe("métricas do Hermes com filtro de data e hora", () => {
  it("linha do tempo: a hora de Brasília chega ao banco em UTC, agrupada como pedido, e audita o período", async () => {
    const client = await conectar();
    const r = await client.callTool({
      name: "linha_do_tempo",
      arguments: { desde: "2026-12-01T08:00", ate: "2026-12-01T18:00", agrupar_por: "hora" },
    });
    expect(r.isError).toBeFalsy();
    const [periodo, agrupar] = chamadas[0]!.args as [Metricas.Periodo, string];
    expect(periodo.desde.toISOString()).toBe("2026-12-01T11:00:00.000Z");
    expect(periodo.ate.toISOString()).toBe("2026-12-01T21:00:00.000Z");
    expect(agrupar).toBe("hora");
    const c = corpo(r);
    expect(c.totais).toMatchObject({ cancelamentos: 2, gasto_de_ia_dolares: 12.34 });
    expect(c.totais.ia_usd_cents).toBeUndefined();
    expect(auditados[0]).toMatchObject({
      action: "platform_admin.leitura_pelo_assistente",
      metadata: { ferramenta: "linha_do_tempo", desde: "2026-12-01T11:00:00.000Z", ate: "2026-12-01T21:00:00.000Z" },
    });
  });

  it("período que não fecha é recusado sem consultar o banco", async () => {
    const client = await conectar();
    const r = await client.callTool({ name: "gasto_de_ia", arguments: { desde: "2026-12-10", ate: "2026-12-01T00:00" } });
    expect(r.isError).toBe(true);
    expect(chamadas).toHaveLength(0);
  });

  it("gasto de IA volta em dólares, por modelo e por empresa", async () => {
    const client = await conectar();
    const c = corpo(await client.callTool({ name: "gasto_de_ia", arguments: { dias: 7 } }));
    expect(c.gasto_total_dolares).toBe(2.5);
    expect(c.por_modelo[0]).toMatchObject({ modelo: "gpt-4.1-mini", dolares: 2.5 });
    expect(c.empresas_que_mais_gastaram[0]).toMatchObject({ empresa: "Sorriso" });
  });

  it("uso da plataforma: só números, valor ganho em reais", async () => {
    const client = await conectar();
    const c = corpo(await client.callTool({ name: "uso_da_plataforma", arguments: { desde: "2026-12-01" } }));
    expect(c).toMatchObject({ mensagens_recebidas: 40, leads_ganhos: 2, valor_ganho_reais: 1500 });
    for (const v of Object.values(c)) if (typeof v !== "object") expect(typeof v === "number" || v === null).toBe(true);
  });

  it("pessoas online: agora, 24 horas e 7 dias", async () => {
    const client = await conectar();
    const c = corpo(await client.callTool({ name: "pessoas_online", arguments: {} }));
    expect(c).toMatchObject({ online_na_ultima_hora: 4, nas_ultimas_24_horas: 12, nos_ultimos_7_dias: 30 });
  });

  it("clientes no período: filtro de situação chega ao banco e a lista só vem quando pedida", async () => {
    const client = await conectar();
    const sem = corpo(await client.callTool({ name: "clientes_no_periodo", arguments: { situacao: "cancelado", dias: 30 } }));
    expect(sem.clientes).toBeUndefined();
    expect(sem.no_periodo).toMatchObject({ cancelamentos: 1 });
    expect((chamadas[0]!.args[0] as { situacao: string; limite: number })).toMatchObject({ situacao: "cancelado", limite: 1 });

    const com = corpo(
      await client.callTool({ name: "clientes_no_periodo", arguments: { listar_clientes: true, limite: 5 } }),
    );
    expect(com.clientes[0]).toMatchObject({ empresa: "Sorriso", mensal_reais: 199 });
    expect((chamadas[1]!.args[0] as { limite: number }).limite).toBe(5);
  });

  it("texto escrito por cliente sai marcado como dado, e o servidor avisa nas instruções (auditoria run-7)", async () => {
    const client = await conectar();
    expect(client.getInstructions()).toContain(AVISO_DE_TEXTO_DE_CLIENTE);
    const clientes = corpo(await client.callTool({ name: "clientes_no_periodo", arguments: { listar_clientes: true } }));
    expect(clientes.aviso).toBe(AVISO_DE_TEXTO_DE_CLIENTE);
    const gasto = corpo(await client.callTool({ name: "gasto_de_ia", arguments: { dias: 7 } }));
    expect(gasto.aviso).toBe(AVISO_DE_TEXTO_DE_CLIENTE);
    // Só números: sem aviso, para não poluir.
    const uso = corpo(await client.callTool({ name: "uso_da_plataforma", arguments: { dias: 7 } }));
    expect(uso.aviso).toBeUndefined();
  });
});
