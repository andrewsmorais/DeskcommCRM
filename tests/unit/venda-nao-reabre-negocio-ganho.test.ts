/**
 * Negócio GANHO só ouve aviso de pós-venda.
 *
 * Auditoria de 21/11/2026. `atualizarNegocioDaVenda` aplicava qualquer aviso
 * sem olhar o estado do negócio: um carrinho abandonado da mesma pessoa e
 * produto (no formato do Wix sem número de pedido a chave do carrinho é a
 * mesma da compra) mesclava campos e movia o negócio ganho para a etapa do
 * carrinho, e o gatilho de etapa o reabria.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  negocio: { stage_id: "etapa-pago", status: "won" } as { stage_id: string; status: string },
  atualizou: 0,
  moveu: [] as string[],
}));

vi.mock("@/app/api/v1/leads/_handler", () => ({
  updateLeadHandler: vi.fn(async () => {
    estado.atualizou++;
    return {};
  }),
  moveLeadHandler: vi.fn(async (_a: unknown, _c: unknown, _id: string, i: { to_stage_id: string }) => {
    estado.moveu.push(i.to_stage_id);
    return {};
  }),
}));

import { atualizarNegocioDaVenda } from "@/lib/webhooks/negocio-da-venda";
import type { AvisoDeVenda, EventoDaVenda } from "@/lib/webhooks/plataformas-de-venda";

const admin = {
  from: () => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: estado.negocio }) };
    return q;
  },
} as never;

const ETAPAS = [
  { id: "etapa-carrinho", name: "Carrinho abandonado" },
  { id: "etapa-pago", name: "Pago" },
  { id: "etapa-reembolso", name: "Reembolso" },
];

const aviso = (evento: EventoDaVenda | null): AvisoDeVenda => ({
  name: "Ana",
  phone: "+5511999990000",
  email: null,
  custom_fields: { plataforma: "loja", ...(evento ? { evento_da_venda: evento } : {}) },
  source_metadata: {},
  plataforma: "loja",
  evento,
  externalId: "loja:carrinho:+5511999990000:implante",
  chaveDoCarrinho: null,
  valorEmCentavos: 100,
});

const aplicar = (evento: EventoDaVenda | null) =>
  atualizarNegocioDaVenda(
    admin,
    { organizationId: "org-1", webhookSourceId: "fonte-1", requestId: "r1" },
    "lead-1",
    aviso(evento),
    ETAPAS,
  );

beforeEach(() => {
  estado.negocio = { stage_id: "etapa-pago", status: "won" };
  estado.atualizou = 0;
  estado.moveu = [];
});

describe("aviso de venda sobre negócio ganho", () => {
  it("carrinho abandonado não mexe no negócio ganho: nem campos, nem etapa", async () => {
    expect(await aplicar("carrinho_abandonado")).toEqual({ movido: false });
    expect(estado.atualizou).toBe(0);
    expect(estado.moveu).toEqual([]);
  });

  it("aviso sem evento também não mexe", async () => {
    await aplicar(null);
    expect(estado.atualizou).toBe(0);
  });

  it("reembolso ainda move o negócio ganho", async () => {
    expect(await aplicar("reembolso")).toEqual({ movido: true });
    expect(estado.atualizou).toBe(1);
    expect(estado.moveu).toEqual(["etapa-reembolso"]);
  });

  it("controle: com o negócio aberto, o carrinho segue movendo como antes", async () => {
    estado.negocio = { stage_id: "etapa-pago", status: "open" };
    expect(await aplicar("carrinho_abandonado")).toEqual({ movido: true });
    expect(estado.moveu).toEqual(["etapa-carrinho"]);
  });
});
