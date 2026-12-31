/**
 * PROVEDOR SEM SALDO — o que decide esperar a recarga, e o que NÃO decide.
 *
 * O caso de campo (24/09/2026): a Anthropic respondeu 400 "Your credit balance
 * is too low…" por 74 minutos, a fila queimou as 5 tentativas em 2,5 minutos e
 * um cliente ficou sem resposta. A espera só serve se reconhecer ESTA frase — e
 * só é segura se NÃO reconhecer as parecidas: um limite de ritmo (429) passa
 * sozinho e já tem a espera curta da fila; esperar horas por ele atrasaria
 * respostas que sairiam em segundos.
 *
 * O SQL (reagendar sem gastar tentativa, o aviso único, fechar o aviso) é
 * provado contra Postgres em `tests/invariants/espera-de-saldo.test.ts`.
 */
import type pg from "pg";
import { describe, expect, it } from "vitest";

import { normalizarErro } from "@/lib/agent-engine/edge/llm/run-model-call";
import {
  JANELA_DA_ESPERA_MS,
  PREFIXO_DA_ESPERA,
  adiarAteORecarregar,
  avisarFaltaDeSaldo,
  deveEsperarProvedor,
  deveEsperarSaldo,
  marcarInicioDaEspera,
  encerrarAvisoDeFaltaDeSaldo,
  esperouPorSaldo,
  intervaloDaEspera,
  jaNaoHaOQueResponder,
  provedorSemSaldo,
} from "@/lib/agent-engine/queue/espera-de-saldo";
import { marcarSeForPassageira } from "@/lib/agent-engine/edge/llm/falha-passageira";
import type { JobRow } from "@/lib/agent-engine/queue/queue";

const ANTHROPIC =
  "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";
const OPENAI = "You exceeded your current quota, please check your plan and billing details.";
const AGORA = Date.parse("2026-09-24T12:48:49Z");
const criadoHa = (ms: number) => ({ created_at: new Date(AGORA - ms) });

describe("qual erro é falta de saldo", () => {
  it("a frase da Anthropic (400) e as da OpenAI (429) — com o provedor certo", () => {
    expect(provedorSemSaldo(Object.assign(new Error(ANTHROPIC), { statusCode: 400 }))).toBe("anthropic");
    expect(provedorSemSaldo(new Error(OPENAI))).toBe("openai");
    expect(provedorSemSaldo(new Error('429 {"error":{"code":"insufficient_quota"}}'))).toBe("openai");
  });

  it("reconhece o erro do provedor embrulhado pelo SDK", () => {
    expect(provedorSemSaldo(new Error("Failed after 3 attempts", { cause: new Error(ANTHROPIC) }))).toBe(
      "anthropic",
    );
  });

  it("NÃO confunde com limite de ritmo, chave recusada nem pedido malformado", () => {
    expect(provedorSemSaldo(new Error("429 rate limit reached for tokens (TPM)"))).toBeNull();
    expect(provedorSemSaldo(new Error("API key is invalid."))).toBeNull();
    expect(provedorSemSaldo(new Error("messages: at least one message is required"))).toBeNull();
    expect(provedorSemSaldo("socket hang up")).toBeNull();
  });
});

describe("quando esperar a recarga", () => {
  it("espera enquanto o job tem menos de 6 horas; depois, segue o caminho comum", () => {
    const erro = new Error(ANTHROPIC);
    expect(deveEsperarSaldo(criadoHa(0), erro, AGORA)).toBe(true);
    expect(deveEsperarSaldo(criadoHa(JANELA_DA_ESPERA_MS - 1), erro, AGORA)).toBe(true);
    expect(deveEsperarSaldo(criadoHa(JANELA_DA_ESPERA_MS), erro, AGORA)).toBe(false);
  });

  it("nunca espera por um erro que não é falta de saldo", () => {
    expect(deveEsperarSaldo(criadoHa(0), new Error("429 rate limit reached"), AGORA)).toBe(false);
  });

  it("tenta a cada 2 min na primeira meia hora e a cada 10 min depois", () => {
    expect(intervaloDaEspera(criadoHa(0), AGORA)).toBe(120_000);
    expect(intervaloDaEspera(criadoHa(29 * 60_000), AGORA)).toBe(120_000);
    expect(intervaloDaEspera(criadoHa(30 * 60_000), AGORA)).toBe(600_000);
  });

  it("o job que volta da espera é reconhecido pelo last_error", () => {
    expect(esperouPorSaldo({ last_error: `${PREFIXO_DA_ESPERA}${ANTHROPIC}` })).toBe(true);
    expect(esperouPorSaldo({ last_error: ANTHROPIC })).toBe(false);
    expect(esperouPorSaldo({ last_error: null })).toBe(false);
  });
});

describe("a tela de Execuções dá o nome certo à recusa", () => {
  it("o 400 de saldo da Anthropic é limite_ou_saldo, não erro_desconhecido", () => {
    expect(normalizarErro(Object.assign(new Error(ANTHROPIC), { statusCode: 400 })).error_code).toBe(
      "limite_ou_saldo",
    );
  });
});

/** Um `pg` de mentira que guarda cada consulta e responde pela primeira palavra-chave que casar. */
function bancoFalso(respostas: Array<[RegExp, Record<string, unknown>[]]> = []) {
  const consultas: { sql: string; params: unknown[] }[] = [];
  const db = {
    async query(sql: string, params: unknown[] = []) {
      consultas.push({ sql, params });
      const achou = respostas.find(([re]) => re.test(sql));
      const rows = achou?.[1] ?? [];
      return { rows, rowCount: rows.length } as never;
    },
  };
  // O mesmo objeto serve de `Queryable` e do `Pick<pg.Pool, "query">` do repositório.
  return { db: db as typeof db & Pick<pg.Pool, "query">, consultas };
}

describe("provedor fora do ar (auditoria run-11, AG-5)", () => {
  const passageiro = (e: Error & { statusCode?: number; lastError?: unknown }) => {
    marcarSeForPassageira(e);
    return e;
  };
  const doProvedor = (statusCode: number) => passageiro(Object.assign(new Error("falhou"), { statusCode }));

  it("5xx, 429 e rede esperam; erro de pedido e chave recusada seguem o caminho curto", () => {
    expect(deveEsperarProvedor(criadoHa(0), doProvedor(503), AGORA)).toBe(true);
    expect(deveEsperarProvedor(criadoHa(0), doProvedor(429), AGORA)).toBe(true);
    expect(deveEsperarProvedor(criadoHa(0), passageiro(new Error("fetch failed")), AGORA)).toBe(true);
    // O SDK embrulha a última falha depois das tentativas dele.
    const embrulhado = Object.assign(new Error("Failed after 3 attempts"), { lastError: doProvedor(500) });
    expect(deveEsperarProvedor(criadoHa(0), passageiro(embrulhado), AGORA)).toBe(true);
    expect(deveEsperarProvedor(criadoHa(0), doProvedor(400), AGORA)).toBe(false);
    expect(deveEsperarProvedor(criadoHa(0), doProvedor(401), AGORA)).toBe(false);
  });

  it("a mesma frase vinda do banco ou do WhatsApp, sem a marca, não espera horas", () => {
    expect(deveEsperarProvedor(criadoHa(0), new Error("fetch failed"), AGORA)).toBe(false);
  });

  it("tenta de perto no começo e para de esperar no teto", () => {
    expect(intervaloDaEspera(criadoHa(0), AGORA, doProvedor(503))).toBe(20_000);
    expect(intervaloDaEspera(criadoHa(10 * 60_000), AGORA, doProvedor(503))).toBe(120_000);
    expect(deveEsperarProvedor(criadoHa(JANELA_DA_ESPERA_MS), doProvedor(503), AGORA)).toBe(false);
  });

  it("turno adiado a noite toda conta a espera da primeira falha, não da criação", async () => {
    const { db } = bancoFalso();
    const job = { id: "j", last_error: null, payload: {}, ...criadoHa(12 * 60 * 60_000) } as unknown as JobRow;
    const erro = doProvedor(503);
    await marcarInicioDaEspera(db, job, erro, AGORA);
    expect(deveEsperarProvedor(job, erro, AGORA)).toBe(true);
    expect(deveEsperarProvedor(job, erro, AGORA + JANELA_DA_ESPERA_MS)).toBe(false);
  });
});

describe("o que vai para o banco", () => {
  const job = { id: "job-1", created_at: new Date(AGORA) } as Pick<JobRow, "id" | "created_at">;

  it("adiar reagenda SEM gastar tentativa, com o motivo marcado", async () => {
    const { db, consultas } = bancoFalso();
    await adiarAteORecarregar(db, job, "w1", new Error(ANTHROPIC), "2026-09-24 12:48:49.1+00", AGORA);
    const [c] = consultas;
    expect(c?.sql).toMatch(/attempts = greatest\(attempts - 1, 0\)/);
    expect(c?.params).toEqual(["job-1", "w1", 120_000, `${PREFIXO_DA_ESPERA}${ANTHROPIC}`, "2026-09-24 12:48:49.1+00"]);
  });

  it("só o inbound_turn pergunta se já foi respondido, e sempre com a organização", async () => {
    const { db, consultas } = bancoFalso([[/from conversations/, [{ respondida: true }]]]);
    const base = { organization_id: "org-1", payload: { conversation_id: "conv-1" } };
    expect(await jaNaoHaOQueResponder(db, { ...base, kind: "followup_turn" })).toBe(false);
    expect(consultas).toHaveLength(0);
    expect(await jaNaoHaOQueResponder(db, { ...base, kind: "inbound_turn" })).toBe(true);
    expect(consultas[0]?.params).toEqual(["conv-1", "org-1"]);
  });

  const DONO: [RegExp, Record<string, unknown>[]] = [/from platform_admins/, [{ organization_id: "org-dono", email: null }]];
  const avisos = (consultas: { sql: string; params: unknown[] }[]) =>
    consultas.filter((c) => /insert into agent_inbox_items/.test(c.sql)).map((c) => c.params);

  it("a empresa lê um aviso neutro, no idioma dela, e um só; a causa vai ao dono da plataforma", async () => {
    const { db, consultas } = bancoFalso([[/select locale/, [{ locale: "es" }]], DONO]);
    await avisarFaltaDeSaldo(db, "org-1", new Error(ANTHROPIC));
    const [empresa, dono] = avisos(consultas);
    expect(empresa!.slice(0, 4)).toEqual(["org-1", "other", "critical", "La IA está inestable"]);
    expect(String(empresa![4])).not.toMatch(/anthropic|openai|proveedor|saldo/i);
    expect(empresa!.slice(7)).toEqual([false, true]); // um aberto por título
    expect(dono!.slice(0, 4)).toEqual(["org-dono", "other", "critical", "A conta do provedor de IA está sem saldo"]);
    expect(String(dono![4])).toMatch(/anthropic/);
  });

  it("queda curta não avisa ninguém; a que passa de 3 minutos avisa os dois", async () => {
    const queda = new Error("The server had an error processing your request");
    const { db, consultas } = bancoFalso([DONO]);
    await avisarFaltaDeSaldo(db, "org-1", queda, { created_at: new Date(AGORA - 60_000) }, AGORA);
    expect(consultas).toHaveLength(0);
    await avisarFaltaDeSaldo(db, "org-1", queda, { created_at: new Date(AGORA - 4 * 60_000) }, AGORA);
    expect(avisos(consultas).map((p) => p[0])).toEqual(["org-1", "org-dono"]);
  });

  it("encerrar fecha o aviso aberto da organização pelo título no idioma dela", async () => {
    const { db, consultas } = bancoFalso([[/from organizations/, [{ locale: "es" }]]]);
    await encerrarAvisoDeFaltaDeSaldo(db, "org-1");
    expect(consultas[1]?.sql).toMatch(/set status = 'resolved', resolved_at = now\(\)/);
    expect(consultas[1]?.params).toEqual(["org-1", "La IA está inestable"]);
  });
});
