import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  list: vi.fn(),
  entregar: vi.fn(),
  gravar: vi.fn(),
  recusado: vi.fn(),
}));
vi.mock("./captacao", () => ({
  clienteDaLoja: async () => ({ list: fake.list }),
  fonteDaLoja: async () => ({ id: "f", path_token: "t", secret_encrypted: null }),
  entregarNaCaptacao: fake.entregar,
  gravarNaLoja: fake.gravar,
  marcarTokenRecusado: fake.recusado,
}));

import { NuvemshopApiError } from "./api-client";
import type { LojaConectada } from "./captacao";
import { lerPedidosDaLoja } from "./pedidos-por-leitura";

const AGORA = Date.parse("2027-01-10T12:00:00Z");
const loja = (extra: Record<string, unknown> = {}): LojaConectada => ({
  integracaoId: "i",
  organizationId: "o",
  storeId: "1",
  tokenCifrado: "x",
  storeMetadata: {
    store_id: "1",
    conectada_em: "2027-01-10T10:00:00.000Z",
    pedidos_desde: "2027-01-10T11:50:00.000Z",
    ...extra,
  },
});
const pedido = (id: number, updated: string, extra = {}) => ({
  id,
  created_at: "2027-01-10T11:00:00+0000",
  updated_at: updated,
  status: "open",
  payment_status: "pending",
  contact_name: "Ana",
  contact_phone: "+5511988887777",
  products: [{ name: "Bolo" }],
  total: "50.00",
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  fake.entregar.mockResolvedValue({ tipo: "entregue", status: 200 });
});

describe("pedidos da Nuvemshop lidos pelo código", () => {
  it("entrega em ordem e anda o ponto de leitura, guardando a sobra", async () => {
    fake.list.mockResolvedValue([
      pedido(2, "2027-01-10T11:59:30.000Z", { payment_status: "paid" }),
      pedido(1, "2027-01-10T11:55:00.000Z"),
    ]);
    const l = loja();
    expect(await lerPedidosDaLoja({} as never, l, AGORA)).toEqual({ entregues: 2, ignorados: 0, falhas: 0 });
    expect(fake.entregar.mock.calls.map((c) => c[2].evento_da_venda)).toEqual([
      "aguardando_pagamento",
      "compra_aprovada",
    ]);
    expect(fake.gravar).toHaveBeenCalledWith({}, l, {
      pedidos_desde: "2027-01-10T11:58:00.000Z",
      pedidos_vistos: ["2|2027-01-10T11:59:30.000Z"],
    });
  });

  it("não repete o que já entregou, nem mexe em pedido de antes da conexão", async () => {
    fake.list.mockResolvedValue([
      pedido(2, "2027-01-10T11:59:30.000Z"),
      pedido(3, "2027-01-10T11:59:00.000Z", { created_at: "2026-12-01T10:00:00Z", payment_status: "paid" }),
    ]);
    const l = loja({ pedidos_vistos: ["2|2027-01-10T11:59:30.000Z"] });
    expect((await lerPedidosDaLoja({} as never, l, AGORA)).entregues).toBe(0);
    expect(fake.entregar).not.toHaveBeenCalled();
  });

  it("entrega que falhou segura o ponto naquele pedido", async () => {
    fake.list.mockResolvedValue([pedido(1, "2027-01-10T11:52:00.000Z"), pedido(2, "2027-01-10T11:53:00.000Z")]);
    fake.entregar
      .mockResolvedValueOnce({ tipo: "entregue", status: 200 })
      .mockResolvedValueOnce({ tipo: "tentar_depois", status: 503, motivo: "x" });
    await lerPedidosDaLoja({} as never, loja(), AGORA);
    expect(fake.gravar.mock.calls[0]![2]).toEqual({
      pedidos_desde: "2027-01-10T11:53:00.000Z",
      pedidos_vistos: [],
    });
  });

  it("código recusado marca a loja; Nuvemshop fora do ar só espera", async () => {
    fake.list.mockRejectedValueOnce(new NuvemshopApiError(401, "unauthorized", ""));
    expect((await lerPedidosDaLoja({} as never, loja(), AGORA)).falhas).toBe(1);
    expect(fake.recusado).toHaveBeenCalledTimes(1);
    fake.list.mockRejectedValueOnce(new NuvemshopApiError(502, "upstream_error", ""));
    await lerPedidosDaLoja({} as never, loja(), AGORA);
    expect(fake.recusado).toHaveBeenCalledTimes(1);
    expect(fake.gravar).not.toHaveBeenCalled();
  });

  it("pedidos demais: encolhe o pedaço até caber, em vez de parar ali para sempre", async () => {
    // 3.000 alterações espalhadas por 10 minutos, de pedidos de antes da conexão.
    const inicio = Date.parse("2027-01-10T11:50:00.000Z");
    const todos = Array.from({ length: 3000 }, (_, i) =>
      pedido(i, new Date(inicio + i * 200).toISOString(), { created_at: "2026-01-01T00:00:00Z" }),
    );
    fake.list.mockImplementation(async (caminho: string) => {
      const q = new URLSearchParams(caminho.split("?")[1]);
      const de = Date.parse(q.get("updated_at_min")!);
      const ate = Date.parse(q.get("updated_at_max")!);
      const pagina = Number(q.get("page"));
      return todos
        .filter((p) => Date.parse(p.updated_at) >= de && Date.parse(p.updated_at) <= ate)
        .slice((pagina - 1) * 100, pagina * 100);
    });
    const l = loja();
    fake.gravar.mockImplementation(async (_a, alvo: LojaConectada, v: object) => {
      alvo.storeMetadata = { ...alvo.storeMetadata, ...v };
    });
    for (let i = 0; i < 6; i++) await lerPedidosDaLoja({} as never, l, AGORA);
    expect(l.storeMetadata.pedidos_desde).toBe("2027-01-10T11:58:00.000Z");
    expect(l.storeMetadata.pedidos_janela_ms).toBeGreaterThan(5 * 60_000);
  });
});
