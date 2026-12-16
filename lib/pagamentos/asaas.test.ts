import { describe, expect, it, vi } from "vitest";

import {
  cadastrarAviso,
  conferirCobranca,
  criarCobranca,
  ErroDoAsaas,
  EVENTOS_ESCUTADOS,
  lerAviso,
  linkDoAsaas,
} from "./asaas";

const cred = { chave: "chave-ficticia-do-teste-0000000000", ambiente: "sandbox" as const };

function resposta(status: number, corpo: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(corpo), { status })) as unknown as typeof fetch;
}

describe("criarCobranca (checkout do Asaas)", () => {
  it("manda Pix e cartão, a referência e o valor em reais, e monta o link pelo id", async () => {
    const buscar = resposta(200, { id: "c7b1c696-b27b-4d3d-80b9-d1c018e387f8" });
    const r = await criarCobranca(
      cred,
      { referencia: "ref-1", valorCents: 19790, descricao: "Curso", validadeMinutos: 1440 },
      "https://crm.exemplo.com/pagamento/concluido",
      buscar,
    );
    expect(r).toEqual({
      idNoBanco: "c7b1c696-b27b-4d3d-80b9-d1c018e387f8",
      link: "https://sandbox.asaas.com/checkoutSession/show?id=c7b1c696-b27b-4d3d-80b9-d1c018e387f8",
    });
    const [url, init] = (buscar as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe("https://api-sandbox.asaas.com/v3/checkouts");
    expect((init as RequestInit).headers).toMatchObject({ access_token: cred.chave });
    const corpo = JSON.parse(String((init as RequestInit).body));
    expect(corpo).toMatchObject({
      billingTypes: ["PIX", "CREDIT_CARD"],
      chargeTypes: ["DETACHED"],
      minutesToExpire: 1440,
      externalReference: "ref-1",
      items: [{ name: "Curso", quantity: 1, value: 197.9 }],
    });
    expect(corpo.callback.successUrl).toBe("https://crm.exemplo.com/pagamento/concluido");
  });

  it("produção abre o checkout em asaas.com, e o link da resposta só vale se for do Asaas", async () => {
    const prod = { ...cred, ambiente: "production" as const };
    const a = await criarCobranca(
      prod,
      { referencia: "r", valorCents: 1000, descricao: "x", validadeMinutos: 60 },
      "https://a.b/c",
      resposta(200, { id: "abc123", link: "https://evil.example.com/pague" }),
    );
    expect(a.link).toBe("https://asaas.com/checkoutSession/show?id=abc123");
  });

  it("chave recusada vira erro com código, e a validade fica entre 10 e 1440 minutos", async () => {
    await expect(
      criarCobranca(cred, { referencia: "r", valorCents: 1000, descricao: "x", validadeMinutos: 99999 }, "https://a.b", resposta(401, {})),
    ).rejects.toMatchObject({ codigo: "chave_recusada" });
    const buscar = resposta(200, { id: "abc123" });
    await criarCobranca(cred, { referencia: "r", valorCents: 1000, descricao: "x", validadeMinutos: 99999 }, "https://a.b", buscar);
    const corpo = JSON.parse(String(((buscar as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit).body));
    expect(corpo.minutesToExpire).toBe(1440);
  });

  it("recusa do banco traz a descrição para a tela", async () => {
    const err = await criarCobranca(
      cred,
      { referencia: "r", valorCents: 1000, descricao: "x", validadeMinutos: 60 },
      "https://a.b",
      resposta(400, { errors: [{ code: "invalid_value", description: "Valor mínimo é R$ 5,00" }] }),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErroDoAsaas);
    expect(err).toMatchObject({ codigo: "recusado", detalhe: "Valor mínimo é R$ 5,00" });
  });
});

describe("conferirCobranca", () => {
  it("pago quando algum pagamento do checkout está pago", async () => {
    const r = await conferirCobranca(
      cred,
      "abc123",
      resposta(200, {
        data: [
          { id: "pay_1", status: "PENDING", checkoutSession: "abc123" },
          { id: "pay_2", status: "RECEIVED", checkoutSession: "abc123" },
        ],
      }),
    );
    expect(r).toEqual({ estado: "paid", idDoPagamento: "pay_2" });
  });

  it("ignora pagamento pago de OUTRO checkout, mesmo que o Asaas devolva a conta inteira", async () => {
    // Auditoria de 15/12/2026: se o filtro do lado do Asaas falhar, um pagamento
    // qualquer da conta não pode marcar esta cobrança como paga.
    const r = await conferirCobranca(
      cred,
      "abc123",
      resposta(200, {
        data: [
          { id: "pay_9", status: "RECEIVED", checkoutSession: "outro-checkout" },
          { id: "pay_8", status: "RECEIVED" },
        ],
      }),
    );
    expect(r).toEqual({ estado: "pending", idDoPagamento: null });
  });

  it("aceita o pagamento que traz a nossa referência externa", async () => {
    const r = await conferirCobranca(
      cred,
      "abc123",
      resposta(200, { data: [{ id: "pay_3", status: "CONFIRMED", externalReference: "ref-da-cobranca" }] }),
      "ref-da-cobranca",
    );
    expect(r).toEqual({ estado: "paid", idDoPagamento: "pay_3" });
  });

  it("pendente quando ainda não há pagamento pago", async () => {
    expect(await conferirCobranca(cred, "abc123", resposta(200, { data: [] }))).toEqual({
      estado: "pending",
      idDoPagamento: null,
    });
  });

  it("resposta que não fecha não muda nada", async () => {
    expect(await conferirCobranca(cred, "abc123", resposta(500, {}))).toEqual({ estado: null, idDoPagamento: null });
    expect(await conferirCobranca(cred, "id com espaço", resposta(200, { data: [] }))).toEqual({
      estado: null,
      idDoPagamento: null,
    });
  });

  it("consulta pelo filtro checkoutSession", async () => {
    const buscar = resposta(200, { data: [] });
    await conferirCobranca(cred, "abc123", buscar);
    expect((buscar as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe(
      "https://api-sandbox.asaas.com/v3/payments?checkoutSession=abc123&limit=20",
    );
  });
});

describe("cadastrarAviso", () => {
  it("cadastra os eventos escutados com o token de autenticação", async () => {
    const buscar = resposta(200, { id: "wh_123" });
    const id = await cadastrarAviso(
      cred,
      { url: "https://crm.exemplo.com/api/v1/webhooks/pagamentos/abc", tokenDoAviso: "t".repeat(64), email: "a@b.com", nome: "x" },
      buscar,
    );
    expect(id).toBe("wh_123");
    const corpo = JSON.parse(String(((buscar as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit).body));
    expect(corpo).toMatchObject({ authToken: "t".repeat(64), enabled: true, interrupted: false, events: [...EVENTOS_ESCUTADOS] });
  });

  it("recusa token curto (o Asaas exige de 32 a 255)", async () => {
    await expect(
      cadastrarAviso(cred, { url: "https://a.b", tokenDoAviso: "curto", email: "a@b.com", nome: "x" }, resposta(200, {})),
    ).rejects.toMatchObject({ codigo: "recusado" });
  });
});

describe("lerAviso", () => {
  it("checkout pago casa pelo id do checkout", () => {
    expect(
      lerAviso({ id: "evt_1", event: "CHECKOUT_PAID", checkout: { id: "abc123", status: "PAID" } }),
    ).toEqual({ idDoEvento: "evt_1", novoEstado: "paid", idNoBanco: "abc123", referencia: null, idDoPagamento: null });
  });

  it("pagamento recebido casa pelo checkoutSession ou pela referência", () => {
    expect(
      lerAviso({
        id: "evt_2",
        event: "PAYMENT_RECEIVED",
        payment: { id: "pay_9", checkoutSession: "abc123", externalReference: "ref-1", status: "RECEIVED" },
      }),
    ).toEqual({ idDoEvento: "evt_2", novoEstado: "paid", idNoBanco: "abc123", referencia: "ref-1", idDoPagamento: "pay_9" });
  });

  it("evento que não muda nada aqui vem sem estado", () => {
    expect(lerAviso({ event: "PAYMENT_CREATED", payment: { id: "pay_1" } }).novoEstado).toBeNull();
    expect(lerAviso({ event: "CHECKOUT_EXPIRED", checkout: { id: "abc123" } }).novoEstado).toBe("expired");
    expect(lerAviso({ event: "PAYMENT_REFUNDED", payment: { id: "pay_1" } }).novoEstado).toBe("refunded");
  });
});

describe("linkDoAsaas", () => {
  it("só aceita https no domínio do Asaas", () => {
    expect(linkDoAsaas("https://sandbox.asaas.com/x")).toBe("https://sandbox.asaas.com/x");
    expect(linkDoAsaas("http://asaas.com/x")).toBeNull();
    expect(linkDoAsaas("https://asaas.com.evil.io/x")).toBeNull();
  });
});
