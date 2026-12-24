import { describe, expect, it, vi } from "vitest";

import {
  lerPainelDaLoja,
  montarResumo,
  nomeDaLoja,
  paginaDaUrl,
  PEDIDOS_POR_PAGINA,
  periodoDoPainel,
  situacaoDaUrl,
} from "./painel-da-loja";

const linha = (situacao: string, pedidos: number, valor = 0, extra = {}) => ({
  situacao,
  pedidos,
  valor_cents: valor,
  sem_valor: 0,
  recuperados: 0,
  recuperado_cents: 0,
  ...extra,
});

describe("montarResumo", () => {
  it("mantém os quatro cartões principais mesmo zerados e esconde reembolso e assinatura vazios", () => {
    const r = montarResumo([linha("pago", 2, 30000, { recuperados: "1", recuperado_cents: "10000" })]);
    expect(r.cartoes.map((c) => [c.situacao, c.pedidos])).toEqual([
      ["carrinho", 0],
      ["aguardando", 0],
      ["pago", 2],
      ["nao_pago", 0],
    ]);
    expect(r).toMatchObject({ total: 2, recuperados: 1, recuperadoCents: 10000 });
  });

  it("mostra reembolso quando há, e soma os pedidos sem valor", () => {
    const r = montarResumo([
      linha("devolvido", 1, 0, { sem_valor: 1 }),
      linha("aguardando", 3, 500, { sem_valor: 2 }),
    ]);
    expect(r.cartoes.map((c) => c.situacao)).toContain("devolvido");
    expect(r.cartoes.map((c) => c.situacao)).not.toContain("assinatura");
    expect(r.semValor).toBe(3);
  });
});

describe("o que vem da URL", () => {
  it("só aceita os períodos, situações e páginas conhecidos", () => {
    expect([periodoDoPainel("7"), periodoDoPainel("9999"), periodoDoPainel(["90", "7"])]).toEqual([7, 30, 90]);
    expect([situacaoDaUrl("pago"), situacaoDaUrl("x"), situacaoDaUrl(undefined)]).toEqual(["pago", null, null]);
    expect(["2", "0", "-1", "1.5", "abc", "999999"].map(paginaDaUrl)).toEqual([2, 1, 1, 1, 1, 1000]);
  });

  it("nome de loja conhecido fica bonito; desconhecido aparece como veio", () => {
    expect([nomeDaLoja("woocommerce"), nomeDaLoja("asaas"), nomeDaLoja(null)]).toEqual(["WooCommerce", "asaas", null]);
  });
});

describe("lerPainelDaLoja", () => {
  function banco(pedidos: unknown[], erro: { message: string } | null = null) {
    const range = vi.fn(async () => ({ data: pedidos, error: erro }));
    const lista = { eq: vi.fn(() => lista), order: vi.fn(() => lista), range };
    const rpc = vi.fn((fn: string, _args: Record<string, unknown>) =>
      fn === "fn_vendas_da_loja" ? lista : Promise.resolve({ data: [], error: null }),
    );
    return { admin: { rpc } as never, rpc, lista, range };
  }

  it("as duas leituras usam a organização da sessão e o mesmo período", async () => {
    const b = banco([]);
    const agora = new Date("2026-12-24T12:00:00Z");
    await lerPainelDaLoja(b.admin, "org-1", { dias: 7, situacao: "aguardando", pagina: 2 }, agora);
    const args = { p_org: "org-1", p_desde: "2026-12-17T12:00:00.000Z", p_ate: "2026-12-24T12:00:00.000Z" };
    expect(b.rpc.mock.calls.map((c) => c[1])).toEqual([args, args]);
    expect(b.lista.eq).toHaveBeenCalledWith("situacao", "aguardando");
    expect(b.range).toHaveBeenCalledWith(PEDIDOS_POR_PAGINA, PEDIDOS_POR_PAGINA * 2);
  });

  it("sabe que existe próxima página sem mostrar o pedido a mais", async () => {
    const cheio = Array.from({ length: PEDIDOS_POR_PAGINA + 1 }, (_, i) => ({ lead_id: String(i) }));
    const r = await lerPainelDaLoja(banco(cheio).admin, "o", { dias: 30, situacao: null, pagina: 1 });
    expect([r.pedidos.length, r.temMais]).toEqual([PEDIDOS_POR_PAGINA, true]);
  });

  it("erro do banco não vira painel zerado", async () => {
    await expect(
      lerPainelDaLoja(banco([], { message: "caiu" }).admin, "o", { dias: 30, situacao: null, pagina: 1 }),
    ).rejects.toThrow("caiu");
  });
});
