// @vitest-environment node
/**
 * Excluir chatbot: a rota DELETE existia, mas a tela nunca ganhou o botão
 * (relato do dono do ChatAI Online, 09/12/2026: "não tem a opção de excluir").
 * Com o botão, a rota passa a ser alcançada por qualquer gerente — e apagar
 * leva junto, em cascata, as sessões em andamento. Daí as três regras:
 *
 *   1. fluxo LIGADO não se apaga (409 `state_conflict`), e nada é deletado;
 *   2. fluxo desligado se apaga, só dentro da organização de quem pede, e
 *      deixa a entrada `chatbot_flow.deleted` na auditoria;
 *   3. id de outra organização (ou inexistente) responde 404, sem apagar.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FLUXO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const estado: {
  linha: { id: string; is_active: boolean } | null;
  deletes: Array<Record<string, unknown>>;
  auditorias: Array<Record<string, unknown>>;
} = { linha: null, deletes: [], auditorias: [] };

function construtor() {
  let op: "select" | "delete" = "select";
  const filtros: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  const fim = () => {
    if (op === "delete") {
      estado.deletes.push({ ...filtros });
      return { data: null, error: null };
    }
    const daOrg = filtros.organization_id === ORG && filtros.id === estado.linha?.id;
    return { data: daOrg ? estado.linha : null, error: null };
  };
  Object.assign(b, {
    select: () => b,
    delete: () => ((op = "delete"), b),
    eq: (coluna: string, valor: unknown) => ((filtros[coluna] = valor), b),
    maybeSingle: async () => fim(),
    then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve(fim()).then(res, rej),
  });
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: () => construtor() }),
}));
vi.mock("@/lib/audit", () => ({
  audit: async (e: Record<string, unknown>) => {
    estado.auditorias.push(e);
  },
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    org: { orgId: ORG },
    user: { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", is_platform_admin: false, support: null },
  }),
}));

const { DELETE } = await import("@/app/api/v1/chatbot-flows/[id]/route");

const apagar = (id = FLUXO) =>
  DELETE(new Request(`http://localhost/api/v1/chatbot-flows/${id}`, { method: "DELETE" }) as never, {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  estado.linha = null;
  estado.deletes = [];
  estado.auditorias = [];
});

describe("DELETE /api/v1/chatbot-flows/[id]", () => {
  it("recusa apagar um chatbot LIGADO e não apaga nada", async () => {
    estado.linha = { id: FLUXO, is_active: true };
    const res = await apagar();
    expect(res.status).toBe(409);
    const corpo = await res.json();
    expect(corpo.error.code).toBe("state_conflict");
    expect(corpo.error.message).toMatch(/Desligue o chatbot/);
    expect(estado.deletes).toHaveLength(0);
    expect(estado.auditorias).toHaveLength(0);
  });

  it("apaga o chatbot desligado, só na organização de quem pede, e audita", async () => {
    estado.linha = { id: FLUXO, is_active: false };
    const res = await apagar();
    expect(res.status).toBe(200);
    expect(estado.deletes).toEqual([{ id: FLUXO, organization_id: ORG }]);
    expect(estado.auditorias).toHaveLength(1);
    expect(estado.auditorias[0]).toMatchObject({
      action: "chatbot_flow.deleted",
      organizationId: ORG,
      resourceId: FLUXO,
    });
  });

  it("responde 404 para chatbot que não é da organização, sem apagar", async () => {
    estado.linha = null;
    const res = await apagar();
    expect(res.status).toBe(404);
    expect(estado.deletes).toHaveLength(0);
  });
});
