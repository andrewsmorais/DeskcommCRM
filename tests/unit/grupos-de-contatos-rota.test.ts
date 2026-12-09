// @vitest-environment node
/**
 * Rota dos grupos de contatos (pedido do dono, 09/12/2026), com o banco
 * simulado. Guarda o que o banco não vê:
 *   1. a organização vai da SESSÃO para a função, nunca do corpo;
 *   2. juntar sem nome, ou com nome de 41 caracteres, é 422 sem tocar o banco;
 *   3. as origens repetidas chegam uma vez só;
 *   4. juntar e excluir ficam na auditoria com contagens, sem os nomes.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const chamadas: Array<{ fn: string; args: Record<string, unknown> }> = [];
const auditorias: Array<Record<string, unknown>> = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      chamadas.push({ fn, args });
      if (fn === "fn_grupos_de_contatos") return { data: [{ nome: "clinicas", contatos: "3" }], error: null };
      return { data: 2, error: null };
    },
  }),
}));
vi.mock("@/lib/audit", () => ({
  audit: async (e: Record<string, unknown>) => {
    auditorias.push(e);
  },
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/instalacao/disparo-em-massa", () => ({ seDisparoEmMassaDesligado: async () => null }));
vi.mock("@/lib/billing/extras", () => ({ exigirExtra: async () => null }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({ ok: true, org: { orgId: ORG }, user: { id: "u1", idioma: "pt-BR" } }),
}));

const { GET, POST } = await import("@/app/api/v1/campaign-groups/route");

const postar = (body: unknown) =>
  POST(
    new Request("http://localhost/api/v1/campaign-groups", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
  );

beforeEach(() => {
  chamadas.length = 0;
  auditorias.length = 0;
});

describe("/api/v1/campaign-groups", () => {
  it("lista os grupos da organização da sessão, com a contagem em número", async () => {
    const res = await GET();
    expect(await res.json()).toMatchObject({ data: [{ nome: "clinicas", contatos: 3 }] });
    expect(chamadas[0]).toEqual({ fn: "fn_grupos_de_contatos", args: { p_org: ORG } });
  });

  it("juntar leva a organização da sessão e as origens sem repetição", async () => {
    const res = await postar({
      acao: "juntar",
      origens: ["clinicas", "dentistas", "clinicas"],
      nome: "saude",
      organization_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    });
    expect(res.status).toBe(200);
    expect(chamadas[0]).toEqual({
      fn: "fn_juntar_grupos",
      args: { p_org: ORG, p_origens: ["clinicas", "dentistas"], p_nome: "saude" },
    });
    expect(auditorias[0]).toMatchObject({ action: "campaign_group.merged", metadata: { origens: 2, contatos: 2 } });
    expect(JSON.stringify(auditorias[0])).not.toContain("clinicas");
  });

  it("nome vazio ou longo demais é 422 sem tocar o banco", async () => {
    expect((await postar({ acao: "juntar", origens: ["a"], nome: " " })).status).toBe(422);
    expect((await postar({ acao: "juntar", origens: ["a"], nome: "x".repeat(41) })).status).toBe(422);
    expect((await postar({ acao: "apagar-tudo" })).status).toBe(422);
    expect(chamadas).toHaveLength(0);
  });

  it("excluir tira o grupo e audita a contagem", async () => {
    const res = await postar({ acao: "excluir", nome: "clinicas" });
    expect(res.status).toBe(200);
    expect(chamadas[0]).toEqual({ fn: "fn_excluir_grupo", args: { p_org: ORG, p_nome: "clinicas" } });
    expect(auditorias[0]).toMatchObject({ action: "campaign_group.deleted", metadata: { contatos: 2 } });
  });
});
