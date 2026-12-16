import { describe, expect, it, vi } from "vitest";

import { ErroDoBanco } from "./erro";
import {
  conferirChave,
  conferirCobranca,
  confirmarAviso,
  criarCobranca,
  idDoAviso,
  linkDoMercadoPago,
} from "./mercadopago";

const cred = { chave: "APP_USR-token-ficticio-0000000000", ambiente: "production" as const };
const REF = "0b7c1f0e-6a51-4f7c-9f38-2b1b2f1f8a11";

function resposta(status: number, corpo: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(corpo), { status })) as unknown as typeof fetch;
}
const chamadas = (b: typeof fetch) => (b as unknown as ReturnType<typeof vi.fn>).mock.calls;

describe("Mercado Pago — criar a cobrança (preferência do Checkout Pro)", () => {
  it("manda valor em reais, a referência, o aviso e o prazo; devolve o init_point", async () => {
    const buscar = resposta(201, {
      id: "123456-abc-def",
      init_point: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=123456-abc-def",
    });
    const agora = new Date("2026-12-15T12:00:00.000Z");
    const r = await criarCobranca(
      cred,
      { referencia: REF, valorCents: 19790, descricao: "Curso", validadeMinutos: 1440 },
      "https://crm.exemplo.com/pagamento/concluido",
      "https://crm.exemplo.com/api/v1/webhooks/pagamentos/abc",
      buscar,
      agora,
    );
    expect(r.idNoBanco).toBe("123456-abc-def");
    expect(r.link).toContain("mercadopago.com.br");
    const [url, init] = chamadas(buscar)[0]!;
    expect(url).toBe("https://api.mercadopago.com/checkout/preferences");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${cred.chave}` });
    const corpo = JSON.parse((init as RequestInit).body as string);
    expect(corpo.items[0].unit_price).toBe(197.9);
    expect(corpo.external_reference).toBe(REF);
    expect(corpo.notification_url).toBe("https://crm.exemplo.com/api/v1/webhooks/pagamentos/abc");
    expect(corpo.expires).toBe(true);
    expect(corpo.expiration_date_to).toBe("2026-12-16T12:00:00.000+00:00");
  });

  it("instalação sem https: não manda aviso nem retorno (o Mercado Pago os recusaria)", async () => {
    const buscar = resposta(201, { id: "123456-abc", init_point: "https://www.mercadopago.com.br/x" });
    await criarCobranca(
      cred,
      { referencia: REF, valorCents: 1000, descricao: "X", validadeMinutos: 60 },
      "http://localhost:3000/pagamento/concluido",
      "http://localhost:3000/api/v1/webhooks/pagamentos/abc",
      buscar,
    );
    const corpo = JSON.parse((chamadas(buscar)[0]![1] as RequestInit).body as string);
    expect(corpo).not.toHaveProperty("notification_url");
    expect(corpo).not.toHaveProperty("back_urls");
  });

  it("link que não é do Mercado Pago é recusado", async () => {
    const buscar = resposta(201, { id: "123456-abc", init_point: "https://golpe.exemplo.com/pagar" });
    await expect(
      criarCobranca(cred, { referencia: REF, valorCents: 1000, descricao: "X", validadeMinutos: 60 }, "https://a.b/c", null, buscar),
    ).rejects.toMatchObject({ codigo: "resposta_invalida" });
    expect(linkDoMercadoPago("http://www.mercadopago.com.br/x")).toBeNull();
    expect(linkDoMercadoPago("https://mercadopago.com.br.golpe.com/x")).toBeNull();
  });

  it("chave recusada vira chave_recusada", async () => {
    await expect(conferirChave(cred, resposta(401, {}))).rejects.toBeInstanceOf(ErroDoBanco);
    await expect(conferirChave(cred, resposta(401, {}))).rejects.toMatchObject({ codigo: "chave_recusada" });
  });
});

describe("Mercado Pago — conferir", () => {
  it("pago só quando um pagamento DESTA referência foi aprovado pelo valor cheio", async () => {
    const r = await conferirCobranca(
      cred,
      { idNoBanco: "pref", referencia: REF, valorCents: 19790 },
      resposta(200, {
        results: [
          { id: 1, status: "approved", external_reference: "outra-coisa", transaction_amount: 197.9 },
          { id: 2, status: "approved", external_reference: REF, transaction_amount: 10 },
          { id: 3, status: "approved", external_reference: REF, transaction_amount: 197.9 },
        ],
      }),
    );
    expect(r).toEqual({ estado: "paid", idDoPagamento: "3" });
  });

  it("pagamento a menor ou de outra referência não quita", async () => {
    const r = await conferirCobranca(
      cred,
      { idNoBanco: "pref", referencia: REF, valorCents: 19790 },
      resposta(200, {
        results: [
          { id: 1, status: "approved", external_reference: "outra", transaction_amount: 500 },
          { id: 2, status: "approved", external_reference: REF, transaction_amount: 10 },
        ],
      }),
    );
    expect(r).toEqual({ estado: "pending", idDoPagamento: null });
  });
});

describe("Mercado Pago — aviso", () => {
  it("lê o id do pagamento no corpo ou na query, só para tipo payment", () => {
    expect(idDoAviso({ type: "payment", data: { id: "123" } }, new URLSearchParams())).toBe("123");
    expect(idDoAviso({}, new URLSearchParams("type=payment&data.id=456"))).toBe("456");
    expect(idDoAviso({ type: "merchant_order", data: { id: "1" } }, new URLSearchParams())).toBeNull();
    expect(idDoAviso({ type: "payment", data: { id: "../x" } }, new URLSearchParams())).toBeNull();
  });

  it("confere o pagamento no Mercado Pago com o token da organização — o corpo não vale sozinho", async () => {
    const buscar = resposta(200, { id: 789, status: "approved", external_reference: REF, transaction_amount: 50 });
    const r = await confirmarAviso(cred, { type: "payment", data: { id: "789" } }, new URLSearchParams(), buscar);
    expect(chamadas(buscar)[0]![0]).toBe("https://api.mercadopago.com/v1/payments/789");
    expect(r).toEqual({ novoEstado: "paid", referencia: REF, idDoPagamento: "789", valorPagoCents: 5000 });
  });

  it("Mercado Pago fora do ar lança (o endereço responde 503 e ele reenvia)", async () => {
    await expect(
      confirmarAviso(cred, { type: "payment", data: { id: "1" } }, new URLSearchParams(), resposta(500, {})),
    ).rejects.toMatchObject({ codigo: "indisponivel" });
  });
});
