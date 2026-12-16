/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Auditoria run-5 (16/12/2026): quem já pagou não vai para o agente de recuperação.
 *
 * O agente gera um link NOVO na mesma conversa quando o antigo vence ou o valor
 * muda. O cliente paga o novo; o antigo fica pendente/vencido. A conferência
 * decidia por cobrança e passava a conversa ao agente de recuperação mesmo assim.
 * Agora uma cobrança paga (ou estornada) criada no mesmo instante ou depois, na
 * mesma conversa, tira a antiga da fila. Paga ANTES da antiga não conta.
 *
 * Banco falso que APLICA os filtros às linhas (do verificador independente).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/app/api/v1/leads/_handler", () => ({ updateLeadHandler: vi.fn(), moveLeadHandler: vi.fn() }));
vi.mock("@/lib/webhooks/negocio-da-venda", () => ({ etapasDoFunil: vi.fn(async () => []), EVENTOS_DE_POS_VENDA: new Set() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({ getRequestPool: () => ({}) }));
const transferir = vi.fn(async () => ({ agenteAnteriorId: "agente-vendas", agenteDestinoId: "agente-recup" }));
vi.mock("@/lib/agent-engine/agent/transferir-agente", () => ({
  transferirAgenteDaConversa: (...a: unknown[]) => transferir(...(a as [])),
  TransferenciaDeAgenteRecusada: class extends Error {},
}));
vi.mock("@/lib/pagamentos/conexao", () => ({
  conexaoDaOrganizacao: vi.fn(async () => ({
    id: "conn-1", organizationId: "org-1", provedor: "asaas", ambiente: "sandbox", final: "1234",
    estado: "active", motivo: null, tetoCents: null, agenteDeRecuperacaoId: "agente-recup",
    esperaMinutos: 60, avisoCadastrado: true, escolhidaEm: null,
  })),
  // sem credencial: conferirAgora devolve o estado atual sem ir ao banco (A segue pendente, como de fato está)
  conexaoDoAgente: vi.fn(), avisoDaConexao: vi.fn(), credencialDaConexao: vi.fn(async () => null),
}));

import { conferirPagamentos } from "@/app/api/v1/cron/conferir-pagamentos/route";

type Linha = Record<string, any>;
const M = 60_000;
const agora = Date.parse("2026-12-20T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

function banco(linhas: Linha[]) {
  const updates: { id: string; patch: unknown }[] = [];
  const admin = {
    from(t: string) {
      expect(t).toBe("payment_charges");
      const preds: ((l: Linha) => boolean)[] = [];
      let patch: Linha | null = null;
      const b: any = {};
      b.select = () => b; b.order = () => b; b.limit = () => b;
      b.eq = (c: string, v: unknown) => (preds.push((l) => l[c] === v), b);
      b.is = (c: string, v: unknown) => (preds.push((l) => (l[c] ?? null) === v), b);
      b.in = (c: string, v: unknown[]) => (preds.push((l) => v.includes(l[c])), b);
      b.lt = (c: string, v: string) => (preds.push((l) => l[c] < v), b);
      b.gt = (c: string, v: string) => (preds.push((l) => l[c] > v), b);
      b.gte = (c: string, v: string) => (preds.push((l) => l[c] >= v), b);
      b.neq = (c: string, v: unknown) => (preds.push((l) => l[c] !== v), b);
      b.or = (s: string) => {
        expect(s).toBe("status.eq.pending,and(status.eq.expired,recovery_started_at.is.null)");
        preds.push((l) => l.status === "pending" || (l.status === "expired" && !l.recovery_started_at));
        return b;
      };
      b.update = (p: Linha) => ((patch = p), b);
      b.then = (ok: (v: unknown) => unknown) => {
        const sel = linhas.filter((l) => preds.every((p) => p(l)));
        if (patch) { for (const l of sel) { Object.assign(l, patch); updates.push({ id: l.id, patch }); } }
        return Promise.resolve({ data: sel.map((l) => ({ ...l })), error: null }).then(ok);
      };
      return b;
    },
  } as never;
  return { admin, updates };
}

const base = { organization_id: "org-1", connection_id: "conn-1", provider: "asaas", description: "Curso",
  contact_id: "c1", lead_id: "lead-1", conversation_id: "conv-1", agent_id: "agente-vendas", paid_at: null };

beforeEach(() => transferir.mockClear());

describe("conferir-pagamentos: cliente que pagou o link mais novo", () => {
  it("troca de valor: A pendente, B paga depois — A NÃO vai ao agente e sai da fila", async () => {
    const linhas: Linha[] = [
      { ...base, id: "cob-A", provider_checkout_id: "chk_A", link: "https://x/A", amount_cents: 19790, status: "pending",
        created_at: iso(agora - 120 * M), expires_at: iso(agora + 22 * 60 * M), recovery_started_at: null, last_checked_at: iso(agora - 5 * M) },
      { ...base, id: "cob-B", provider_checkout_id: "chk_B", link: "https://x/B", amount_cents: 24790, status: "paid",
        paid_at: iso(agora - 100 * M), created_at: iso(agora - 110 * M), expires_at: iso(agora + 22 * 60 * M), recovery_started_at: null, last_checked_at: null },
    ];
    const { admin } = banco(linhas);
    const r = await conferirPagamentos(admin, agora);
    expect(r.passadasAoAgente).toBe(0);
    expect(transferir).not.toHaveBeenCalled();
    expect(linhas[0]!.recovery_started_at).toBe(iso(agora));
  });

  it("vencimento: A vencida, B paga depois, espera de 2 dias — não vai ao agente", async () => {
    const conexao = await import("@/lib/pagamentos/conexao");
    (conexao.conexaoDaOrganizacao as any).mockResolvedValueOnce({ id: "conn-1", provedor: "asaas", estado: "active",
      agenteDeRecuperacaoId: "agente-recup", esperaMinutos: 2880 });
    const linhas: Linha[] = [
      { ...base, id: "cob-A", provider_checkout_id: "chk_A", link: "https://x/A", amount_cents: 19790, status: "expired",
        created_at: iso(agora - 49 * 60 * M), expires_at: iso(agora - 25 * 60 * M), recovery_started_at: null, last_checked_at: iso(agora - 20 * 60 * M) },
      { ...base, id: "cob-B", provider_checkout_id: "chk_B", link: "https://x/B", amount_cents: 19790, status: "paid",
        paid_at: iso(agora - 22 * 60 * M), created_at: iso(agora - 23 * 60 * M), expires_at: iso(agora + 60 * M), recovery_started_at: null, last_checked_at: null },
    ];
    const { admin } = banco(linhas);
    expect((await conferirPagamentos(admin, agora)).passadasAoAgente).toBe(0);
    expect(transferir).not.toHaveBeenCalled();
  });

  it("controle: a única paga é ANTERIOR à pendente (compra antiga) — a pendente vai ao agente", async () => {
    const linhas: Linha[] = [
      { ...base, id: "cob-A", provider_checkout_id: "chk_A", link: "https://x/A", amount_cents: 19790, status: "pending",
        created_at: iso(agora - 120 * M), expires_at: iso(agora + 22 * 60 * M), recovery_started_at: null, last_checked_at: iso(agora - 5 * M) },
      { ...base, id: "cob-velha", provider_checkout_id: "chk_V", link: "https://x/V", amount_cents: 9900, status: "paid",
        paid_at: iso(agora - 30 * 24 * 60 * M), created_at: iso(agora - 31 * 24 * 60 * M), expires_at: iso(agora - 30 * 24 * 60 * M), recovery_started_at: null, last_checked_at: null },
    ];
    const { admin } = banco(linhas);
    expect((await conferirPagamentos(admin, agora)).passadasAoAgente).toBe(1);
    expect(transferir).toHaveBeenCalledTimes(1);
  });

  it("controle: sem cobrança irmã, a pendente vencida no prazo vai ao agente", async () => {
    const linhas: Linha[] = [
      { ...base, id: "cob-A", provider_checkout_id: "chk_A", link: "https://x/A", amount_cents: 19790, status: "pending",
        created_at: iso(agora - 120 * M), expires_at: iso(agora + 22 * 60 * M), recovery_started_at: null, last_checked_at: iso(agora - 5 * M) },
    ];
    const { admin } = banco(linhas);
    expect((await conferirPagamentos(admin, agora)).passadasAoAgente).toBe(1);
  });
});
