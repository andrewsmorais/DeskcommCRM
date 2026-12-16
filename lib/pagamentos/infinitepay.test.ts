import { describe, expect, it, vi } from "vitest";

import { confirmarAviso, criarCobranca, linkDaInfinitePay, normalizarHandle } from "./infinitepay";

const cred = { chave: "minhaloja", ambiente: "production" as const };
const REF = "0b7c1f0e-6a51-4f7c-9f38-2b1b2f1f8a11";

function resposta(status: number, corpo: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(corpo), { status })) as unknown as typeof fetch;
}
const chamadas = (b: typeof fetch) => (b as unknown as ReturnType<typeof vi.fn>).mock.calls;

describe("InfinitePay — InfiniteTag", () => {
  it("aceita com ou sem $, ou o link, e recusa o que não serve", () => {
    expect(normalizarHandle("$MinhaLoja")).toBe("minhaloja");
    expect(normalizarHandle(" minha.loja ")).toBe("minha.loja");
    expect(normalizarHandle("https://infinitepay.io/minhaloja")).toBe("minhaloja");
    expect(normalizarHandle("minha loja")).toBeNull();
    expect(normalizarHandle("$")).toBeNull();
  });
});

describe("InfinitePay — criar a cobrança", () => {
  it("manda o valor em CENTAVOS, o nosso order_nsu e o aviso; aceita só link da InfinitePay", async () => {
    const buscar = resposta(200, { url: "https://checkout.infinitepay.io/minhaloja/abc" });
    const r = await criarCobranca(
      cred,
      { referencia: REF, valorCents: 19790, descricao: "Curso", validadeMinutos: 1440 },
      "https://crm.exemplo.com/pagamento/concluido",
      "https://crm.exemplo.com/api/v1/webhooks/pagamentos/abc",
      buscar,
    );
    expect(r).toEqual({ idNoBanco: REF, link: "https://checkout.infinitepay.io/minhaloja/abc" });
    const [url, init] = chamadas(buscar)[0]!;
    expect(url).toBe("https://api.checkout.infinitepay.io/links");
    const corpo = JSON.parse((init as RequestInit).body as string);
    expect(corpo).toMatchObject({
      handle: "minhaloja",
      order_nsu: REF,
      items: [{ quantity: 1, price: 19790, description: "Curso" }],
      webhook_url: "https://crm.exemplo.com/api/v1/webhooks/pagamentos/abc",
    });
    expect(linkDaInfinitePay("https://infinitepay.io.golpe.com/x")).toBeNull();
  });

  it("resposta com link de outro domínio é recusada", async () => {
    await expect(
      criarCobranca(
        cred,
        { referencia: REF, valorCents: 1000, descricao: "X", validadeMinutos: 60 },
        "https://a.b/c",
        null,
        resposta(200, { url: "https://golpe.exemplo.com/x" }),
      ),
    ).rejects.toMatchObject({ codigo: "resposta_invalida" });
  });
});

describe("InfinitePay — aviso (sem assinatura: só vale o payment_check)", () => {
  const aviso = { order_nsu: REF, transaction_nsu: "tx-123", invoice_slug: "slug-9", amount: 19790, paid_amount: 19790 };

  it("pergunta à InfinitePay com a NOSSA InfiniteTag e o nosso order_nsu, e vale a resposta dela", async () => {
    const buscar = resposta(200, { success: true, paid: true, amount: 19790, paid_amount: 19790 });
    const r = await confirmarAviso(cred, aviso, buscar);
    const [url, init] = chamadas(buscar)[0]!;
    expect(url).toBe("https://api.checkout.infinitepay.io/payment_check");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      handle: "minhaloja",
      order_nsu: REF,
      transaction_nsu: "tx-123",
      slug: "slug-9",
    });
    expect(r).toEqual({ novoEstado: "paid", referencia: REF, idDoPagamento: "tx-123", valorPagoCents: 19790 });
  });

  it("aviso forjado: a InfinitePay diz que não foi pago, e nada muda", async () => {
    const r = await confirmarAviso(cred, aviso, resposta(200, { success: false, paid: false }));
    expect(r.novoEstado).toBeNull();
  });

  it("aviso sem os códigos nem chega a perguntar", async () => {
    const buscar = resposta(200, {});
    expect((await confirmarAviso(cred, { order_nsu: REF }, buscar)).novoEstado).toBeNull();
    expect(chamadas(buscar)).toHaveLength(0);
  });

  it("valor com casas decimais é lido como reais", async () => {
    const r = await confirmarAviso(cred, aviso, resposta(200, { success: true, paid: true, paid_amount: 197.9 }));
    expect(r.valorPagoCents).toBe(19790);
  });

  it("InfinitePay fora do ar lança (ela reenvia o aviso)", async () => {
    await expect(confirmarAviso(cred, aviso, resposta(503, {}))).rejects.toMatchObject({ codigo: "indisponivel" });
  });
});
