import { describe, expect, it, vi } from "vitest";
import {
  FalhaDoAssistente,
  MODELO_FORTE,
  MODELO_LEVE,
  modelosDoPedido,
  pedidoDeAjudaSchema,
  perguntarAoAssistente,
} from "@/lib/ajuda/assistente";

function resposta(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status });
}

const base = {
  chave: "sk-ant-teste-0000000000000000",
  sistemaFixo: "FIXO",
  sistemaDoCliente: "CLIENTE",
};

describe("assistente de ajuda", () => {
  it("dúvida de uso vai para o modelo leve; estratégia, erro, texto solto e print vão para o forte", () => {
    const print = { tipo: "image/png" as const, base64: "AA" };
    expect(modelosDoPedido({ assunto: "duvida" })).toEqual([MODELO_LEVE, MODELO_FORTE]);
    for (const p of [{ assunto: "negocio" as const }, { assunto: "erro" as const }, {}, { assunto: "duvida" as const, imagem: print }])
      expect(modelosDoPedido(p)).toEqual([MODELO_FORTE, MODELO_LEVE]);
    expect(pedidoDeAjudaSchema.safeParse({ mensagem: "oi", assunto: "outro" }).success).toBe(false);
  });

  it("manda o fixo com cache, o do cliente sem, e tira o marcador de escalar", async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) =>
      resposta(200, {
        content: [{ type: "text", text: "Fale com a equipe.\n[ESCALAR]" }],
        usage: { input_tokens: 10, cache_read_input_tokens: 900, output_tokens: 20 },
      }),
    );
    const r = await perguntarAoAssistente({
      ...base,
      fetch: f as unknown as typeof fetch,
      pedido: pedidoDeAjudaSchema.parse({
        mensagem: "Fui cobrado duas vezes",
        historico: [{ papel: "assistant", texto: "Olá!" }],
        tela: "/app/settings/billing",
      }),
    });
    expect(r).toEqual({
      texto: "Fale com a equipe.",
      escalou: true,
      uso: { entrada: 10, cache: 900, saida: 20 },
    });
    const corpo = JSON.parse(String(f.mock.calls[0]![1]!.body));
    expect(corpo.model).toBe(MODELO_FORTE);
    expect(corpo.system[0]).toMatchObject({ text: "FIXO", cache_control: { type: "ephemeral", ttl: "1h" } });
    expect(corpo.system[1].cache_control).toBeUndefined();
    expect(corpo.messages[0].role).toBe("user");
    expect(JSON.stringify(corpo.messages)).toContain("/app/settings/billing");
  });

  it("chave recusada não tenta de novo", async () => {
    const f = vi.fn(async () => resposta(401, { error: {} }));
    await expect(
      perguntarAoAssistente({
        ...base,
        fetch: f as unknown as typeof fetch,
        pedido: pedidoDeAjudaSchema.parse({ mensagem: "oi" }),
      }),
    ).rejects.toBeInstanceOf(FalhaDoAssistente);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("o modelo forte falhou (sobrecarga, sem acesso, rede ou vazio): o reserva responde", async () => {
    const boa = () => resposta(200, { content: [{ type: "text", text: "Resolvido" }] });
    for (const primeira of [
      async () => resposta(529, {}),
      async () => resposta(400, {}),
      async () => { throw new TypeError("rede"); },
      async () => resposta(200, { content: [], stop_reason: "refusal" }),
    ]) {
      const f = vi.fn(async (_u: string, _i?: RequestInit) => boa()).mockImplementationOnce(primeira as never);
      const r = await perguntarAoAssistente({ ...base, fetch: f as unknown as typeof fetch, pedido: pedidoDeAjudaSchema.parse({ mensagem: "oi" }) });
      expect(r.texto).toBe("Resolvido");
      expect(f.mock.calls.map((c) => JSON.parse(String(c[1]!.body)).model)).toEqual([MODELO_FORTE, MODELO_LEVE]);
    }
  });

  it("um prompt comprido que nós escrevemos cabe no histórico da próxima pergunta", () => {
    expect(pedidoDeAjudaSchema.safeParse({ mensagem: "ficou bom", historico: [{ papel: "assistant", texto: "a".repeat(20_000) }] }).success).toBe(true);
  });

  it("instabilidade nos dois modelos para em duas chamadas", async () => {
    const f = vi.fn(async () => resposta(529, {}));
    await expect(
      perguntarAoAssistente({
        ...base,
        fetch: f as unknown as typeof fetch,
        pedido: pedidoDeAjudaSchema.parse({ mensagem: "oi" }),
      }),
    ).rejects.toMatchObject({ motivo: "indisponivel" });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("o esquema recusa campo extra, imagem de tipo errado e tela estranha", () => {
    expect(pedidoDeAjudaSchema.safeParse({ mensagem: "oi", organization_id: "x" }).success).toBe(
      false,
    );
    expect(
      pedidoDeAjudaSchema.safeParse({ mensagem: "oi", imagem: { tipo: "image/gif", base64: "AA" } })
        .success,
    ).toBe(false);
    expect(
      pedidoDeAjudaSchema.safeParse({ mensagem: "oi", tela: "javascript:alert(1)" }).success,
    ).toBe(false);
  });
});
