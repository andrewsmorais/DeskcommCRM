/**
 * Captação: aviso de LOJA vale em todos os planos; o resto, do Impulso.
 *
 * Decisão do dono, 20/11/2026: receber o aviso da Shopify, Yampi, Kiwify… não
 * custa nada, então a recuperação de carrinho e de Pix entra no Essencial. O
 * que pede o recurso `webhooks` (Impulso) é formulário, Zapier e o resto.
 *
 * A rota roda de verdade até o INSERT no arquivo de eventos e para ali: o que
 * importa é que o plano foi perguntado pelo recurso certo, ANTES de gravar.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  gravou: 0,
  perguntado: [] as string[],
  noPlano: new Set<string>(["lojas"]),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela === "webhook_sources") {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: async () => ({
            data: {
              id: "fonte-1",
              name: "Loja",
              organization_id: "org-1",
              secret_encrypted: null,
              default_pipeline_id: null,
              default_stage_id: null,
              field_map: {},
              redirect_to: null,
              is_active: true,
            },
            error: null,
          }),
        };
        return q;
      }
      if (tabela === "webhook_events_log") {
        return {
          insert: () => {
            estado.gravou++;
            throw new Error("parou-no-arquivo");
          },
        };
      }
      throw new Error(`tabela inesperada: ${tabela}`);
    },
  }),
}));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: true }),
}));
vi.mock("@/lib/billing/acesso", () => ({
  verificarRecursoDoPlano: async (_org: string, recurso: string) => {
    estado.perguntado.push(recurso);
    return estado.noPlano.has(recurso)
      ? { ok: true }
      : { ok: false, code: "billing_feature", status: 403, message: "do Impulso" };
  },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/webhooks/captacao", async (original) => ({
  ...(await original<typeof import("@/lib/webhooks/captacao")>()),
  registrarCaptacao: vi.fn(async () => undefined),
}));

import { POST } from "@/app/api/v1/webhooks/in/[token]/route";

const bater = (corpo: Record<string, unknown>, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest("http://localhost/api/v1/webhooks/in/token-da-fonte-1", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(corpo),
    }),
    { params: Promise.resolve({ token: "token-da-fonte-1" }) },
  );

beforeEach(() => {
  estado.gravou = 0;
  estado.perguntado = [];
  estado.noPlano = new Set(["lojas"]);
});

describe("captação: o plano é decidido pelo que o aviso é", () => {
  it("Essencial: o checkout da Shopify passa pelo recurso `lojas` e segue", async () => {
    await expect(
      bater(
        { phone: "11999990000", completed_at: null, line_items: [{ title: "Mochila" }] },
        { "x-shopify-topic": "checkouts/create" },
      ),
    ).rejects.toThrow("parou-no-arquivo");
    expect(estado.perguntado).toEqual(["lojas"]);
  });

  it("Essencial: a venda da Kiwify também é `lojas`", async () => {
    await expect(
      bater({
        webhook_event_type: "order_approved",
        order_id: "k1",
        Customer: { full_name: "Zé", mobile: "11999998888" },
      }),
    ).rejects.toThrow("parou-no-arquivo");
    expect(estado.perguntado).toEqual(["lojas"]);
  });

  it("Essencial: formulário comum é `webhooks` — 403 com a frase que explica, e nada gravado", async () => {
    const res = await bater({ nome: "Ana", telefone: "11999990000" });
    expect(res.status).toBe(403);
    expect(estado.perguntado).toEqual(["webhooks"]);
    const corpo = (await res.json()) as { error: { message: string } };
    expect(corpo.error.message).toMatch(/lojas e plataformas de venda/);
    expect(corpo.error.message).toMatch(/Impulso/);
    expect(estado.gravou).toBe(0);
  });

  // Auditoria de 21/11/2026: o plano era decidido pela FORMA do corpo, e quem
  // envia controla a forma. `?plataforma=cartpanda` sozinho, um campo
  // escondido no formulário ou um RD Station com o parâmetro passavam como
  // aviso de loja e davam ao Essencial a captação do Impulso.
  describe("o atalho pela forma do corpo não dá o recurso do Impulso", () => {
    const naUrl = (q: string, corpo: string, tipo: string) =>
      POST(
        new NextRequest(`http://localhost/api/v1/webhooks/in/token-da-fonte-1${q}`, {
          method: "POST",
          headers: { "content-type": tipo },
          body: corpo,
        }),
        { params: Promise.resolve({ token: "token-da-fonte-1" }) },
      );

    // Sem evento, `?plataforma=cartpanda` não vale como aviso de loja: nada é
    // captado. A resposta é 200 (e não 403) porque uma CartPanda DE VERDADE manda
    // aviso de status sem venda (enviado, entregue), e 403 a faria desligar o webhook.
    it("formulário comum com ?plataforma=cartpanda, sem evento: nada captado, `webhooks` perguntado", async () => {
      const res = await naUrl(
        "?plataforma=cartpanda",
        JSON.stringify({ name: "Ana Souza", phone: "11999990000", email: "ana@exemplo.com" }),
        "application/json",
      );
      expect(res.status).toBe(200);
      expect(((await res.json()) as { data: { accepted: boolean } }).data.accepted).toBe(false);
      expect(estado.perguntado).toEqual(["webhooks"]);
      expect(estado.gravou).toBe(0);
    });

    it("RD Station com ?plataforma=cartpanda: 403 `webhooks` (é gravado pelo mapeador do RD)", async () => {
      const res = await naUrl(
        "?plataforma=cartpanda",
        JSON.stringify({
          leads: [
            {
              id: "rd-123",
              name: "Bruno Lima",
              email: "bruno@exemplo.com",
              mobile_phone: "+55 (11) 98888-7777",
              event: "order_paid",
            },
          ],
        }),
        "application/json",
      );
      expect(res.status).toBe(403);
      expect(estado.perguntado).toEqual(["webhooks"]);
      expect(estado.gravou).toBe(0);
    });

    it("formulário HTML com evento_da_venda escondido: 403 `webhooks`", async () => {
      const res = await naUrl(
        "",
        "nome=Carla+Dias&telefone=11977776666&evento_da_venda=carrinho_abandonado",
        "application/x-www-form-urlencoded",
      );
      expect(res.status).toBe(403);
      expect(estado.perguntado).toEqual(["webhooks"]);
      expect(estado.gravou).toBe(0);
    });

    it("CartPanda de verdade (com evento) continua `lojas`", async () => {
      await expect(
        naUrl(
          "?plataforma=cartpanda",
          JSON.stringify({ event: "order.paid", order: { id: "cp1", phone: "11999990000" } }),
          "application/json",
        ),
      ).rejects.toThrow("parou-no-arquivo");
      expect(estado.perguntado).toEqual(["lojas"]);
    });

    it("formato ChatAI em JSON com evento reconhecido continua `lojas` (decisão do dono)", async () => {
      await expect(
        bater({ nome: "Zé", telefone: "11999998888", evento_da_venda: "carrinho_abandonado" }),
      ).rejects.toThrow("parou-no-arquivo");
      expect(estado.perguntado).toEqual(["lojas"]);
    });

    it("WooCommerce sem evento (rascunho do checkout) continua `lojas`", async () => {
      await expect(
        bater(
          { id: 7, status: "checkout-draft", billing: { phone: "11999990000" } },
          { "x-wc-webhook-topic": "order.updated" },
        ),
      ).rejects.toThrow("parou-no-arquivo");
      expect(estado.perguntado).toEqual(["lojas"]);
    });

    it("Shopify checkout já concluído (sem evento) continua `lojas`", async () => {
      await expect(
        bater(
          { phone: "11999990000", completed_at: "2026-11-21T10:00:00Z", line_items: [] },
          { "x-shopify-topic": "checkouts/update" },
        ),
      ).rejects.toThrow("parou-no-arquivo");
      expect(estado.perguntado).toEqual(["lojas"]);
    });
  });

  it("Impulso: formulário comum passa", async () => {
    estado.noPlano = new Set(["lojas", "webhooks"]);
    await expect(bater({ nome: "Ana", telefone: "11999990000" })).rejects.toThrow(
      "parou-no-arquivo",
    );
  });
});
