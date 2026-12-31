/**
 * Captação: o aviso de venda só alcança o negócio que A PRÓPRIA FONTE criou.
 *
 * Auditoria de 21/11/2026. A chave do negócio (`external_id`) é montada do
 * corpo, que quem envia escolhe. A busca filtrava só organização + chave: um
 * envio SEM assinatura a uma segunda fonte da mesma empresa (sem segredo)
 * achava o negócio criado por uma fonte ASSINADA e reescrevia valor, link e
 * etapa. Reproduzido na auditoria: valor 18990 → 100.
 *
 * Revisão independente (29/11/2026): com a busca presa à fonte, a chave de
 * OUTRA fonte batia no índice único e a rota respondia 500 — e loja que recebe
 * 5xx reenvia para sempre. Agora: dona existente → 200 recusado, nada muda;
 * dona apagada (a Nuvemshop recria a fonte dela) → esta fonte herda o negócio.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Filtro = [string, unknown];
const estado = vi.hoisted(() => ({
  buscas: [] as Filtro[][],
  trocas: [] as Array<{ campos: Record<string, unknown>; filtros: Filtro[] }>,
  achaCarrinho: false,
  /** O negócio que a chave já tem, criado por outra fonte (busca sem filtro de fonte). */
  alheio: null as null | { id: string; contact_id: string | null; source_metadata: Record<string, unknown> },
  donaExiste: true,
  herdou: false,
  captacoes: [] as Array<Record<string, unknown>>,
  /** Cenário do carrinho novo depois de compra sem número de pedido. */
  ganhoNaChaveDoCarrinho: false,
  criou: 0,
}));

const PARA_AQUI = new Error("parou-depois-das-buscas");

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      if (tabela === "webhook_sources") {
        const filtros: Filtro[] = [];
        const q = {
          select: () => q,
          eq: (c: string, v: unknown) => {
            filtros.push([c, v]);
            return q;
          },
          maybeSingle: async () => {
            // A busca da fonte DONA (por id) — a outra é a da própria fonte (por token).
            if (filtros.some(([c]) => c === "id"))
              return { data: estado.donaExiste ? { id: "fonte-assinada" } : null, error: null };
            return {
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
            };
          },
        };
        return q;
      }
      if (tabela === "webhook_events_log") return { insert: async () => ({ error: null }) };
      if (tabela === "crm_leads") {
        return {
          select: (colunas?: string) => {
            const filtros: Filtro[] = [];
            estado.buscas.push(filtros);
            const q = {
              eq: (c: string, v: unknown) => {
                filtros.push([c, v]);
                return q;
              },
              maybeSingle: async () => {
                if (estado.ganhoNaChaveDoCarrinho) {
                  if (colunas?.startsWith("status")) return { data: { status: "won" }, error: null };
                  const presa = filtros.some(([c]) => c === "source_metadata->>webhook_source_id");
                  if (presa) return { data: { id: "lead-ganho", contact_id: null }, error: null };
                  return { data: null, error: null };
                }
                const daFonte = filtros.some(([c]) => c === "source_metadata->>webhook_source_id");
                const ehCarrinho = filtros.some(
                  ([c, v]) => c === "external_id" && String(v).includes(":carrinho:"),
                );
                if (!daFonte && estado.alheio) return { data: estado.alheio, error: null };
                if (daFonte && estado.herdou && !ehCarrinho)
                  return { data: { id: estado.alheio!.id, contact_id: null }, error: null };
                if (ehCarrinho && estado.achaCarrinho)
                  return { data: { id: "lead-1", contact_id: null }, error: null };
                if (ehCarrinho) throw PARA_AQUI;
                return { data: null, error: null };
              },
            };
            return q;
          },
          update: (campos: Record<string, unknown>) => {
            const filtros: Filtro[] = [];
            estado.trocas.push({ campos, filtros });
            const q = {
              eq: (c: string, v: unknown) => {
                filtros.push([c, v]);
                if ("external_id" in campos && estado.ganhoNaChaveDoCarrinho)
                  return filtros.length >= 4 ? Promise.resolve({ error: null }) : q;
                if ("source_metadata" in campos && filtros.length >= 3) {
                  estado.herdou = true;
                  return Promise.resolve({ error: null });
                }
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
  registrarCaptacao: vi.fn(async (_a: unknown, c: Record<string, unknown>) => {
    estado.captacoes.push(c);
  }),
}));
vi.mock("@/lib/webhooks/negocio-da-venda", async (original) => ({
  ...(await original<typeof import("@/lib/webhooks/negocio-da-venda")>()),
  atualizarNegocioDaVenda: vi.fn(async () => {
    throw new Error("parou-no-negocio");
  }),
}));

vi.mock("@/app/api/v1/leads/_handler", async (original) => ({
  ...(await original<typeof import("@/app/api/v1/leads/_handler")>()),
  createLeadHandler: vi.fn(async () => {
    estado.criou++;
    throw new Error("parou-na-criacao");
  }),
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
  estado.alheio = null;
  estado.donaExiste = true;
  estado.herdou = false;
  estado.captacoes = [];
  estado.ganhoNaChaveDoCarrinho = false;
  estado.criou = 0;
});

describe("captação: negócio preso à fonte que se autenticou", () => {
  it("as buscas pelo pedido e pelo carrinho só olham negócios desta fonte", async () => {
    await expect(bater()).rejects.toThrow("parou-depois-das-buscas");
    const doPedidoOuCarrinho = estado.buscas.filter((f) => f.some(([c]) => c === "external_id"));
    // pedido (presa) → quem é a dona da chave (de propósito sem a fonte) → carrinho (presa)
    expect(doPedidoOuCarrinho.filter(daFonte)).toHaveLength(2);
    expect(doPedidoOuCarrinho.filter((f) => !daFonte(f))).toHaveLength(1);
  });

  it("a troca da chave do carrinho também só alcança negócio desta fonte", async () => {
    estado.achaCarrinho = true;
    await expect(bater()).rejects.toThrow("parou-na-troca");
    expect(estado.trocas).toHaveLength(1);
    expect(daFonte(estado.trocas[0]!.filtros)).toBe(true);
  });

  it("a chave é de um negócio de OUTRA fonte que existe: 200, recusa visível, nada muda", async () => {
    estado.alheio = { id: "lead-assinado", contact_id: null, source_metadata: { webhook_source_id: "fonte-assinada" } };
    const res = await bater();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { accepted: boolean } }).data.accepted).toBe(false);
    expect(estado.trocas).toHaveLength(0);
    expect(estado.captacoes).toEqual([
      expect.objectContaining({ outcome: "recusado", rejectReason: "negocio_de_outra_fonte" }),
    ]);
  });

  it("negócio anonimizado (procedência limpa): também recusa com 200, sem herdar", async () => {
    estado.alheio = { id: "lead-anonimizado", contact_id: null, source_metadata: {} };
    const res = await bater();
    expect(res.status).toBe(200);
    expect(estado.trocas).toHaveLength(0);
  });

  // Segunda revisão (29/11/2026): herdar pela rota pública entregava o negócio
  // de uma fonte apagada a QUALQUER fonte da empresa — até um formulário sem
  // segredo. Quem herda agora é só a ponte da Nuvemshop (`fonteDaLoja`).
  it("a fonte dona foi APAGADA: a rota pública NÃO herda — recusa com 200", async () => {
    estado.alheio = { id: "lead-da-fonte-apagada", contact_id: null, source_metadata: { webhook_source_id: "fonte-apagada" } };
    estado.donaExiste = false;
    const res = await bater();
    expect(res.status).toBe(200);
    expect(estado.trocas).toHaveLength(0);
  });

  it("negócio DESTA fonte que a busca presa não achou (leitura instável): 503, a loja reenvia", async () => {
    estado.alheio = { id: "lead-meu", contact_id: null, source_metadata: { webhook_source_id: "fonte-sem-segredo" } };
    const res = await bater();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(estado.captacoes).toHaveLength(0);
  });
});

describe("carrinho novo depois de compra sem número de pedido (formato do Wix)", () => {
  it("o negócio ganho sai da chave do carrinho e o carrinho novo vira negócio novo", async () => {
    estado.ganhoNaChaveDoCarrinho = true;
    const carrinho = { nome: "Ana", telefone: "11999990000", produto: "Implante", evento_da_venda: "carrinho_abandonado" };
    await expect(
      POST(
        new NextRequest("http://localhost/api/v1/webhooks/in/token-sem-segredo", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(carrinho),
        }),
        { params: Promise.resolve({ token: "token-sem-segredo" }) },
      ),
    ).rejects.toThrow(/tabela inesperada|parou-na-criacao/);
    const troca = estado.trocas.find((t) => "external_id" in t.campos);
    expect(String(troca?.campos.external_id)).toMatch(/:carrinho:.*:ganho:lead-ganho$/);
    expect(troca?.filtros).toContainEqual(["status", "won"]);
    // O caminho seguiu para a CRIAÇÃO (contato, negócio novo), e não para
    // atualizar o negócio ganho (`atualizarNegocioDaVenda` lançaria "parou-no-negocio").
  });
});
