/**
 * Auditoria de 15/12/2026 — a cobrança pelo agente e o VALOR DO NEGÓCIO.
 *
 * O cliente pode convencer o modelo a gerar um link mais barato. Duas guardas:
 *   1. valor menor que o valor do negócio registrado → recusa (desconto é de pessoa);
 *   2. o valor que a equipe pôs no negócio nunca é sobrescrito pelo valor cobrado.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/app/api/v1/leads/_handler", () => ({
  updateLeadHandler: vi.fn(async () => undefined),
  moveLeadHandler: vi.fn(async () => undefined),
}));
vi.mock("@/lib/webhooks/negocio-da-venda", () => ({
  etapasDoFunil: vi.fn(async () => []),
  EVENTOS_DE_POS_VENDA: new Set<string>(),
}));
vi.mock("./conexao", () => {
  const conexao = {
    id: "conn-1",
    organizationId: "org-1",
    provedor: "asaas",
    ambiente: "sandbox",
    final: "1234",
    estado: "active",
    motivo: null,
    tetoCents: null,
    agenteDeRecuperacaoId: null,
    esperaMinutos: 60,
    avisoCadastrado: true,
    escolhidaEm: null,
  };
  return {
    conexaoDaOrganizacao: vi.fn(async () => conexao),
    conexaoDoAgente: vi.fn(async () => conexao),
    avisoDaConexao: vi.fn(async () => "https://crm.exemplo.com/api/v1/webhooks/pagamentos/abc"),
    credencialDaConexao: vi.fn(async () => ({ chave: "chave-ficticia", ambiente: "sandbox" })),
  };
});
vi.mock("./asaas", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    criarCobranca: vi.fn(async () => ({ idNoBanco: "chk_abc123", link: "https://sandbox.asaas.com/c/chk_abc123" })),
  };
});

import { updateLeadHandler } from "@/app/api/v1/leads/_handler";

import * as asaas from "./asaas";
import { CobrancaRecusada, criarCobrancaParaConversa } from "./cobrancas";

type Tabela = "conversations" | "payment_charges" | "crm_leads";

/** Banco falso: cada tabela devolve o que o teste mandou; inserts ficam guardados. */
function bancoFalso(lead: { value_cents: number | null } | null) {
  const inserts: Array<{ tabela: string; valores: unknown }> = [];
  const dados: Record<Tabela, unknown> = {
    conversations: { id: "conv-1", contact_id: "contato-1" },
    payment_charges: null,
    crm_leads: lead
      ? { id: "lead-1", pipeline_id: "pipe-1", stage_id: "etapa-1", status: "open", ...lead }
      : null,
  };
  const admin = {
    from(tabela: Tabela) {
      let inserindo = false;
      const b: Record<string, unknown> = {};
      const encadeia = () => b;
      for (const m of ["select", "eq", "gt", "order", "limit", "is", "in", "update", "delete"]) b[m] = encadeia;
      b.insert = (valores: unknown) => {
        inserts.push({ tabela, valores });
        inserindo = true;
        return b;
      };
      b.maybeSingle = async () => ({ data: dados[tabela], error: null });
      b.single = async () =>
        inserindo ? { data: { id: "cobranca-1" }, error: null } : { data: null, error: null };
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return b;
    },
  };
  return { admin: admin as never, inserts };
}

const pedido = (valorCents: number) => ({
  organizationId: "org-1",
  conversationId: "conv-1",
  agentId: "agente-1",
  valorCents,
  descricao: "Curso completo",
});

beforeEach(() => vi.clearAllMocks());

describe("criarCobrancaParaConversa e o valor do negócio", () => {
  it("recusa cobrar MENOS que o valor do negócio, sem ir ao banco nem criar linha", async () => {
    const { admin, inserts } = bancoFalso({ value_cents: 19_790 });
    const erro = await criarCobrancaParaConversa(admin, pedido(500)).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(CobrancaRecusada);
    expect((erro as CobrancaRecusada).codigo).toBe("valor_abaixo_do_negocio");
    expect(asaas.criarCobranca).not.toHaveBeenCalled();
    expect(inserts).toHaveLength(0);
  });

  it("cobra o valor do negócio e NÃO troca o valor que a equipe registrou", async () => {
    const { admin } = bancoFalso({ value_cents: 19_790 });
    const c = await criarCobrancaParaConversa(admin, pedido(19_790));
    expect(c.link).toBe("https://sandbox.asaas.com/c/chk_abc123");
    const patch = vi.mocked(updateLeadHandler).mock.calls[0]![3] as Record<string, unknown>;
    expect(patch).not.toHaveProperty("value_cents");
  });

  it("o piso é o MAIOR negócio aberto, não o mais recente (auditoria run-11, AG-6)", async () => {
    // O agente também abre negócio: um segundo de R$ 5 não pode virar a régua do de R$ 197,90.
    const recente = { id: "lead-2", pipeline_id: "pipe-1", stage_id: "etapa-1", status: "open", value_cents: 500 };
    const { admin, inserts } = bancoFalso({ value_cents: 19_790 });
    const original = (admin as unknown as { from: (t: string) => Record<string, unknown> }).from;
    (admin as unknown as { from: unknown }).from = (tabela: string) => {
      const b = original(tabela);
      if (tabela !== "crm_leads") return b;
      b.order = (coluna: string) => {
        if (coluna === "updated_at") b.maybeSingle = async () => ({ data: recente, error: null });
        return b;
      };
      return b;
    };
    const erro = await criarCobrancaParaConversa(admin, pedido(500)).catch((e: unknown) => e);
    expect((erro as CobrancaRecusada).codigo).toBe("valor_abaixo_do_negocio");
    expect(inserts).toHaveLength(0);
  });

  it("negócio sem valor recebe o valor cobrado", async () => {
    const { admin } = bancoFalso({ value_cents: null });
    await criarCobrancaParaConversa(admin, pedido(9_900));
    const patch = vi.mocked(updateLeadHandler).mock.calls[0]![3] as Record<string, unknown>;
    expect(patch.value_cents).toBe(9_900);
  });

  it("sem negócio aberto, cobra normalmente", async () => {
    const { admin } = bancoFalso(null);
    const c = await criarCobrancaParaConversa(admin, pedido(9_900));
    expect(c.valorCents).toBe(9_900);
    expect(updateLeadHandler).not.toHaveBeenCalled();
  });
});

describe("reaproveitar link só da conexão atual (auditoria run-6, C1)", () => {
  it("a busca do link pendente filtra pela conexão que o agente usa agora", async () => {
    const filtros: Array<[string, unknown]> = [];
    const admin = {
      from(tabela: string) {
        const b: Record<string, unknown> = {};
        for (const m of ["select", "gt", "order", "limit", "is", "in", "update", "delete", "insert"]) b[m] = () => b;
        b.eq = (coluna: string, valor: unknown) => {
          if (tabela === "payment_charges") filtros.push([coluna, valor]);
          return b;
        };
        b.maybeSingle = async () => ({
          data:
            tabela === "conversations"
              ? { id: "conv-1", contact_id: "contato-1" }
              : tabela === "crm_leads"
                ? null
                : null,
          error: null,
        });
        b.single = async () => ({ data: { id: "cobranca-1" }, error: null });
        b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
        return b;
      },
    };
    await criarCobrancaParaConversa(admin as never, pedido(15_000)).catch(() => undefined);
    expect(filtros).toContainEqual(["connection_id", "conn-1"]);
  });
});
