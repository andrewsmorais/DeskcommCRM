/**
 * "Compra aprovada" nunca se perde (auditoria run-11, F5), e aviso atrasado não
 * devolve negócio pago para a cobrança (F3).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/types";

const e = vi.hoisted(() => ({ negocio: {} as Record<string, unknown>, moveu: [] as string[], falhas: [] as unknown[] }));
vi.mock("@/app/api/v1/leads/_handler", () => ({
  updateLeadHandler: vi.fn(async () => ({})),
  moveLeadHandler: vi.fn(async (_a: unknown, _c: unknown, _i: string, x: { to_stage_id: string }) => {
    const falha = e.falhas.shift();
    if (falha) throw falha;
    e.moveu.push(x.to_stage_id);
  }),
}));

import { atualizarNegocioDaVenda } from "@/lib/webhooks/negocio-da-venda";

const ETAPAS = [
  { id: "ag", name: "Aguardando pagamento" },
  { id: "pg", name: "Pago", is_won: false },
];
const aplicar = (evento: string) => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: e.negocio, error: null }) };
  return atualizarNegocioDaVenda(
    { from: () => q } as never,
    { organizationId: "o", webhookSourceId: "s", requestId: "r" },
    "lead",
    { evento, plataforma: "yampi", custom_fields: {}, valorEmCentavos: null } as never,
    ETAPAS,
  );
};
const corrida = () => new ApiError(409, "lead_stage_changed_concurrent", undefined, "r", "corrida");

beforeEach(() => {
  e.negocio = { stage_id: "ag", status: "open", custom_fields: { evento_da_venda: "aguardando_pagamento" } };
  e.moveu = [];
  e.falhas = [];
});

describe("aviso de venda em corrida", () => {
  it("outra escrita passou na frente: relê e aplica", async () => {
    e.falhas = [corrida(), corrida()];
    expect(await aplicar("compra_aprovada")).toEqual({ movido: true });
    expect(e.moveu).toEqual(["pg"]);
  });

  it("não conseguiu nem relendo, ou o banco caiu: falhou, e a loja reenvia", async () => {
    e.falhas = [corrida(), corrida(), corrida()];
    expect(await aplicar("compra_aprovada")).toEqual({ movido: false, falhou: true });
    e.falhas = [new ApiError(500, "internal_error", undefined, "r", "banco")];
    expect(await aplicar("compra_aprovada")).toEqual({ movido: false, falhou: true });
  });

  it("recusa de regra do funil não pede reenvio: repetir não muda a resposta", async () => {
    e.falhas = [new ApiError(422, "required_fields_missing", undefined, "r", "campos")];
    expect(await aplicar("compra_aprovada")).toEqual({ movido: false });
  });
});

describe("negócio pago numa etapa “Pago” que não é a de ganho", () => {
  beforeEach(() => {
    e.negocio = { stage_id: "pg", status: "open", custom_fields: { evento_da_venda: "compra_aprovada" } };
  });
  it.each(["aguardando_pagamento", "pagamento_expirado", "carrinho_abandonado"])(
    "aviso atrasado de %s não o devolve para a cobrança",
    async (evento) => {
      expect(await aplicar(evento)).toEqual({ movido: false });
      expect(e.moveu).toEqual([]);
    },
  );
});
