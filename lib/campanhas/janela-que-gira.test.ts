/**
 * A janela das campanhas GIRA (auditoria de segurança de 09/12/2026, 0584).
 *
 * O worker lê uma janela só, para a instalação inteira, de 30 campanhas
 * `running`. Ordenada só por `started_at`, 30 campanhas que não andam (aqui: a
 * empresa A está sem o extra) ocupavam as 30 vagas em toda rodada, e a campanha
 * da empresa B — começada depois — nunca era olhada.
 *
 * O banco aqui é de memória, mas honra o que importa: `eq`, as duas ordens
 * (`ultima_avaliacao_em` nulos primeiro, depois `started_at`), `limit`, e o
 * carimbo por `update().in().eq()`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/billing/extras", () => ({ extraForaDaOrganizacao: vi.fn(async () => true) }));
vi.mock("@/lib/billing/acesso", () => ({ verificarRecursoDoPlano: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: vi.fn() }));
vi.mock("@/lib/agent-engine/db/request-pool", () => ({ getRequestPool: vi.fn(() => ({ query: vi.fn() })) }));

const { rodarUmaRodadaDeCampanha } = await import("@/lib/campanhas/rodada");

type Linha = Record<string, unknown> & { id: string; status: string };

function bancoDeMemoria(campanhas: Linha[]) {
  return {
    from(tabela: string) {
      const filtros: Array<(l: Linha) => boolean> = [];
      const ordens: Array<{ col: string; nullsFirst: boolean }> = [];
      let limite = Infinity;
      let alteracao: Record<string, unknown> | null = null;
      const linhas = () => (tabela === "campaigns" ? campanhas : []);
      const executar = () => {
        const casam = linhas().filter((l) => filtros.every((f) => f(l)));
        if (alteracao) {
          for (const l of casam) Object.assign(l, alteracao);
          return { data: casam, error: null };
        }
        const ordenadas = [...casam].sort((a, b) => {
          for (const { col, nullsFirst } of ordens) {
            const va = a[col] as string | null | undefined;
            const vb = b[col] as string | null | undefined;
            if (va == null && vb == null) continue;
            if (va == null) return nullsFirst ? -1 : 1;
            if (vb == null) return nullsFirst ? 1 : -1;
            if (va !== vb) return va < vb ? -1 : 1;
          }
          return 0;
        });
        return { data: ordenadas.slice(0, limite), error: null };
      };
      const b = {
        select: () => b,
        update: (a: Record<string, unknown>) => ((alteracao = a), b),
        eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), b),
        in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), b),
        not: () => b,
        lte: () => b,
        order: (c: string, o?: { nullsFirst?: boolean }) => (ordens.push({ col: c, nullsFirst: !!o?.nullsFirst }), b),
        limit: (n: number) => ((limite = n), b),
        then: (r: (v: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(r),
      };
      return b;
    },
  } as unknown as SupabaseClient;
}

describe("a janela das campanhas gira", () => {
  it("30 campanhas paradas de uma empresa não escondem a campanha da outra", async () => {
    const campanhas: Linha[] = Array.from({ length: 30 }, (_, i) => ({
      id: `a${String(i).padStart(7, "0")}-parada`,
      organization_id: "org-a",
      channel_session_id: "canal-a",
      status: "running",
      started_at: `2026-12-01T00:00:${String(i).padStart(2, "0")}Z`,
      ultima_avaliacao_em: null,
    }));
    campanhas.push({
      id: "b0000000-vitima",
      organization_id: "org-b",
      channel_session_id: "canal-b",
      status: "running",
      started_at: "2026-12-02T00:00:00Z",
      ultima_avaliacao_em: null,
    });

    const admin = bancoDeMemoria(campanhas);
    const primeira = await rodarUmaRodadaDeCampanha(admin, new Date("2026-12-09T12:00:00Z"));
    expect(primeira.detalhe).not.toContain("b0000000");

    // Sem o carimbo, a segunda rodada veria de novo as mesmas 30.
    const segunda = await rodarUmaRodadaDeCampanha(admin, new Date("2026-12-09T12:01:00Z"));
    expect(segunda.detalhe, "a campanha da outra empresa entrou na janela").toContain("b0000000");
  });

  it("carimba só quem a rodada olhou", async () => {
    const campanhas: Linha[] = [
      { id: "c1", organization_id: "org-a", channel_session_id: "x", status: "running", started_at: "1", ultima_avaliacao_em: null },
      { id: "c2", organization_id: "org-a", channel_session_id: "x", status: "paused", started_at: "2", ultima_avaliacao_em: null },
    ];
    const agora = new Date("2026-12-09T12:00:00Z");
    await rodarUmaRodadaDeCampanha(bancoDeMemoria(campanhas), agora);
    expect(campanhas[0]!.ultima_avaliacao_em).toBe(agora.toISOString());
    expect(campanhas[1]!.ultima_avaliacao_em).toBeNull();
  });
});

describe("a semana inteira desligada é recusada na entrada", () => {
  it("todos os sete dias nulos não passam; um dia ligado ou ausente passa", async () => {
    const { ritmoSchema } = await import("@/lib/campanhas/schemas");
    const nulos = Object.fromEntries(["0", "1", "2", "3", "4", "5", "6"].map((k) => [k, null]));
    expect(ritmoSchema.safeParse({ janela_por_dia: nulos }).success).toBe(false);
    expect(ritmoSchema.safeParse({ janela_por_dia: { ...nulos, "3": { inicio: 9, fim: 18 } } }).success).toBe(true);
    // Dia AUSENTE usa o horário geral — não é dia desligado.
    const { "6": _, ...semSabado } = nulos;
    expect(ritmoSchema.safeParse({ janela_por_dia: semSabado }).success).toBe(true);
    expect(ritmoSchema.safeParse({ janela_por_dia: null }).success).toBe(true);
  });
});
