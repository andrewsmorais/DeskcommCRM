import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const conexao = {
  id: "11111111-1111-4111-8111-111111111111",
  organizationId: "22222222-2222-4222-8222-222222222222",
  provedor: "asaas",
};
const conexaoMp = { ...conexao, provedor: "mercadopago" };
const cobranca = {
  id: "33333333-3333-4333-8333-333333333333",
  organization_id: conexao.organizationId,
  status: "pending",
  amount_cents: 19790,
};
const confirmarAvisoMp = vi.fn();

const conexaoPeloToken = vi.fn();
const tokenDoAviso = vi.fn();
const aplicarEstado = vi.fn();
const filtros: Array<[string, unknown]> = [];
let linhaDoBanco: unknown = cobranca;

vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true })),
}));
vi.mock("@/lib/pagamentos/conexao", () => ({
  conexaoPeloToken: (...a: unknown[]) => conexaoPeloToken(...a),
  tokenDoAviso: (...a: unknown[]) => tokenDoAviso(...a),
  credencialDaConexao: vi.fn(async () => ({ chave: "APP_USR-ficticio", ambiente: "production" })),
  LeituraDaConexaoFalhou: class extends Error {},
}));
vi.mock("@/lib/pagamentos/mercadopago", () => ({
  confirmarAviso: (...a: unknown[]) => confirmarAvisoMp(...a),
}));
vi.mock("@/lib/pagamentos/cobrancas", () => ({
  aplicarEstado: (...a: unknown[]) => aplicarEstado(...a),
  COLUNAS_DA_COBRANCA: "*",
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => {
        filtros.push([c, v]);
        return q;
      },
      limit: () => q,
      maybeSingle: async () => ({ data: linhaDoBanco, error: null }),
    };
    return { from: () => q };
  },
}));

import { POST } from "./route";

const TOKEN = "a".repeat(48);
const SEGREDO = "s".repeat(64);

function pedido(corpo: unknown, cabecalho: string | null = SEGREDO) {
  return new NextRequest(`http://localhost/api/v1/webhooks/pagamentos/${TOKEN}`, {
    method: "POST",
    headers: cabecalho ? { "asaas-access-token": cabecalho } : {},
    body: JSON.stringify(corpo),
  });
}
const ctx = { params: Promise.resolve({ token: TOKEN }) };

beforeEach(() => {
  conexaoPeloToken.mockReset().mockResolvedValue(conexao);
  tokenDoAviso.mockReset().mockResolvedValue(SEGREDO);
  aplicarEstado.mockReset().mockResolvedValue(true);
  filtros.length = 0;
  linhaDoBanco = cobranca;
  confirmarAvisoMp.mockReset();
});

describe("aviso do Mercado Pago (sem assinatura: vale a conferência no banco)", () => {
  const avisoMp = () =>
    new NextRequest(`http://localhost/api/v1/webhooks/pagamentos/${TOKEN}`, {
      method: "POST",
      body: JSON.stringify({ type: "payment", data: { id: "789" } }),
    });

  it("pagamento confirmado pelo Mercado Pago, pelo valor cheio: acha pela referência e marca paga", async () => {
    conexaoPeloToken.mockResolvedValue(conexaoMp);
    confirmarAvisoMp.mockResolvedValue({ novoEstado: "paid", referencia: cobranca.id, idDoPagamento: "789", valorPagoCents: 19790 });
    const r = await POST(avisoMp(), ctx);
    expect(r.status).toBe(200);
    expect(filtros).toEqual(
      expect.arrayContaining([
        ["organization_id", conexao.organizationId],
        ["provider", "mercadopago"],
        ["id", cobranca.id],
      ]),
    );
    expect(aplicarEstado).toHaveBeenCalledWith(expect.anything(), cobranca, "paid", expect.objectContaining({ idDoPagamento: "789" }));
    expect(tokenDoAviso).not.toHaveBeenCalled();
  });

  it("pago a MENOR não quita a cobrança", async () => {
    conexaoPeloToken.mockResolvedValue(conexaoMp);
    confirmarAvisoMp.mockResolvedValue({ novoEstado: "paid", referencia: cobranca.id, idDoPagamento: "789", valorPagoCents: 500 });
    const r = await POST(avisoMp(), ctx);
    expect(r.status).toBe(200);
    expect(aplicarEstado).not.toHaveBeenCalled();
  });

  it("Mercado Pago fora do ar: 503, para ele reenviar", async () => {
    conexaoPeloToken.mockResolvedValue(conexaoMp);
    const { ErroDoBanco } = await import("@/lib/pagamentos/erro");
    confirmarAvisoMp.mockRejectedValue(new ErroDoBanco("indisponivel"));
    expect((await POST(avisoMp(), ctx)).status).toBe(503);
    expect(aplicarEstado).not.toHaveBeenCalled();
  });
});

describe("aviso de pagamento do banco", () => {
  it("token do cabeçalho errado ou ausente: 401 e nada muda", async () => {
    expect((await POST(pedido({ event: "CHECKOUT_PAID", checkout: { id: "abc123" } }, "x".repeat(64)), ctx)).status).toBe(401);
    expect((await POST(pedido({ event: "CHECKOUT_PAID", checkout: { id: "abc123" } }, null), ctx)).status).toBe(401);
    expect(aplicarEstado).not.toHaveBeenCalled();
  });

  it("endereço desconhecido: 404", async () => {
    conexaoPeloToken.mockResolvedValue(null);
    expect((await POST(pedido({}), ctx)).status).toBe(404);
  });

  it("sem conseguir decifrar o token: 503, nunca aceita", async () => {
    tokenDoAviso.mockResolvedValue(null);
    expect((await POST(pedido({ event: "CHECKOUT_PAID", checkout: { id: "abc123" } }), ctx)).status).toBe(503);
    expect(aplicarEstado).not.toHaveBeenCalled();
  });

  it("checkout pago: acha a cobrança DENTRO da organização da conexão e marca paga", async () => {
    const r = await POST(pedido({ id: "evt", event: "CHECKOUT_PAID", checkout: { id: "abc123" } }), ctx);
    expect(r.status).toBe(200);
    expect(filtros).toContainEqual(["organization_id", conexao.organizationId]);
    expect(filtros).toContainEqual(["provider_checkout_id", "abc123"]);
    expect(aplicarEstado).toHaveBeenCalledWith(expect.anything(), cobranca, "paid", {
      origem: "aviso",
      idDoPagamento: null,
    });
  });

  it("aviso que não é nosso (sem cobrança) responde 200 sem aplicar", async () => {
    linhaDoBanco = null;
    const r = await POST(pedido({ event: "PAYMENT_RECEIVED", payment: { id: "pay_1", checkoutSession: "zzz999" } }), ctx);
    expect(r.status).toBe(200);
    expect(aplicarEstado).not.toHaveBeenCalled();
  });

  it("evento que não muda nada: 200 sem consultar", async () => {
    const r = await POST(pedido({ event: "PAYMENT_CREATED", payment: { id: "pay_1" } }), ctx);
    expect(r.status).toBe(200);
    expect(filtros).toHaveLength(0);
  });
});
