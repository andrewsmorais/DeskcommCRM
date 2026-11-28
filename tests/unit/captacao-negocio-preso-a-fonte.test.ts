/**
 * Captação: o aviso de venda só alcança o negócio que A PRÓPRIA FONTE criou.
 *
 * Auditoria de 21/11/2026. A chave do negócio (`external_id`) é montada do
 * corpo, que quem envia escolhe. A busca filtrava só organização + chave: um
 * envio SEM assinatura a uma segunda fonte da mesma empresa (sem segredo)
 * achava o negócio criado por uma fonte ASSINADA e reescrevia valor, link e
 * etapa. Reproduzido na auditoria: valor 18990 → 100.
 *
 * O teste roda a rota até as duas buscas em `crm_leads` (a do pedido e a do
 * carrinho que a compra herda) e confere que as duas — e a troca de chave do
 * carrinho — levam o filtro da fonte que se autenticou.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Filtro = [string, unknown];
const estado = vi.hoisted(() => ({
  buscas: [] as Filtro[][],
  trocas: [] as Filtro[][],
  achaCarrinho: false,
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
              id: "fonte-sem-segredo",
              name: "Formulário",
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
      if (tabela === "webhook_events_log") return { insert: async () => ({ error: null }) };
      if (tabela === "crm_leads") {
        return {
          select: () => {
            const filtros: Filtro[] = [];
            estado.buscas.push(filtros);
            const q = {
              eq: (c: string, v: unknown) => {
                filtros.push([c, v]);
                return q;
              },
              maybeSingle: async () => {
                const ehCarrinho = filtros.some(
                  ([c, v]) => c === "external_id" && String(v).includes(":carrinho:"),
                );
                if (ehCarrinho && estado.achaCarrinho)
                  return { data: { id: "lead-1", contact_id: null }, error: null };
                if (ehCarrinho) throw new Error("parou-depois-das-buscas");
                return { data: null, error: null };
              },
            };
            return q;
          },
          update: () => {
            const filtros: Filtro[] = [];
            estado.trocas.push(filtros);
            const q = {
              eq: (c: string, v: unknown) => {
                filtros.push([c, v]);
                if (filtros.length >= 3) throw new Error("parou-na-troca");
                return q;
              },
            };
            return q;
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
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/webhooks/captacao", async (original) => ({
  ...(await original<typeof import("@/lib/webhooks/captacao")>()),
  registrarCaptacao: vi.fn(async () => undefined),
}));

import { POST } from "@/app/api/v1/webhooks/in/[token]/route";

// Compra no formato ChatAI, com pedido: chave `loja:PED-1` e o carrinho da mesma pessoa.
const COMPRA = {
  nome: "Ana",
  telefone: "11999990000",
  produto: "Implante",
  evento_da_venda: "compra_aprovada",
  id_do_pedido: "PED-1",
  valor: "1,00",
};

const bater = () =>
  POST(
    new NextRequest("http://localhost/api/v1/webhooks/in/token-sem-segredo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(COMPRA),
    }),
    { params: Promise.resolve({ token: "token-sem-segredo" }) },
  );

const daFonte = (f: Filtro[]) =>
  f.some(([c, v]) => c === "source_metadata->>webhook_source_id" && v === "fonte-sem-segredo");

beforeEach(() => {
  estado.buscas = [];
  estado.trocas = [];
  estado.achaCarrinho = false;
});

describe("captação: negócio preso à fonte que se autenticou", () => {
  it("as buscas pelo pedido e pelo carrinho só olham negócios desta fonte", async () => {
    await expect(bater()).rejects.toThrow("parou-depois-das-buscas");
    expect(estado.buscas).toHaveLength(2);
    for (const busca of estado.buscas) expect(daFonte(busca)).toBe(true);
  });

  it("a troca da chave do carrinho também só alcança negócio desta fonte", async () => {
    estado.achaCarrinho = true;
    await expect(bater()).rejects.toThrow("parou-na-troca");
    expect(estado.trocas).toHaveLength(1);
    expect(daFonte(estado.trocas[0]!)).toBe(true);
  });
});
