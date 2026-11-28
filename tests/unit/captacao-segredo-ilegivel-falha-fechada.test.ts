/**
 * Captação: fonte COM segredo cujo segredo não pôde ser lido falha FECHADA.
 *
 * Auditoria de 21/11/2026. `decryptWebhookSecret` devolve `null` em qualquer
 * erro do RPC (chave da instalação ausente ou trocada, banco fora do ar). A
 * rota tratava esse `null` como "a fonte não tem segredo": a conferência da
 * assinatura sumia, o envio SEM assinatura entrava, e o arquivo ainda
 * gravava `valid_signature: true`.
 *
 * O certo: 503 com Retry-After (as lojas e a ponte da Nuvemshop reenviam), um
 * registro de recusa visível na tela e nada no arquivo de eventos.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  arquivo: [] as Array<Record<string, unknown>>,
  captacoes: [] as Array<Record<string, unknown>>,
  auditorias: [] as string[],
  segredo: null as string | null,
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
              name: "Shopify",
              organization_id: "org-1",
              secret_encrypted: "\\xcifrado",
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
          insert: (linha: Record<string, unknown>) => {
            estado.arquivo.push(linha);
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
vi.mock("@/lib/billing/acesso", () => ({ verificarRecursoDoPlano: async () => ({ ok: true }) }));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: { action: string }) => {
    estado.auditorias.push(e.action);
  }),
}));
vi.mock("@/lib/webhooks/captacao", async (original) => ({
  ...(await original<typeof import("@/lib/webhooks/captacao")>()),
  registrarCaptacao: vi.fn(async (_admin: unknown, c: Record<string, unknown>) => {
    estado.captacoes.push(c);
  }),
}));
vi.mock("@/lib/webhooks/secrets", () => ({
  decryptWebhookSecret: async () => estado.segredo,
}));

import { POST } from "@/app/api/v1/webhooks/in/[token]/route";

const bater = () =>
  POST(
    new NextRequest("http://localhost/api/v1/webhooks/in/token-da-fonte-1", {
      method: "POST",
      headers: { "content-type": "application/json", "x-shopify-topic": "orders/paid" },
      body: JSON.stringify({ id: 99, phone: "11999990000", financial_status: "paid" }),
    }),
    { params: Promise.resolve({ token: "token-da-fonte-1" }) },
  );

beforeEach(() => {
  estado.arquivo = [];
  estado.captacoes = [];
  estado.auditorias = [];
  estado.segredo = null;
});

describe("captação: segredo da fonte ilegível", () => {
  it("envio sem assinatura recebe 503, fica registrado como recusa e não entra", async () => {
    const res = await bater();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(estado.arquivo).toHaveLength(0);
    expect(estado.auditorias).toContain("webhook.inbound_secret_unavailable");
    expect(estado.captacoes).toEqual([
      expect.objectContaining({ outcome: "recusado", rejectReason: "segredo_indisponivel" }),
    ]);
  });

  it("controle: com o segredo legível, o mesmo envio sem assinatura é 401", async () => {
    estado.segredo = "segredo-da-loja";
    const res = await bater();
    expect(res.status).toBe(401);
    expect(estado.arquivo).toHaveLength(0);
  });
});
