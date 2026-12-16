/**
 * Auditoria run-5 (16/12/2026): a conta bancária que recebe as vendas do agente
 * é do ADMIN DA ORGANIZAÇÃO. Uma linha em `platform_admins` — inclusive com escopo
 * `support_readonly`, que o produto limita a leitura — não é papel na organização.
 *
 * Antes, `autorizar()` pulava o papel para qualquer `is_platform_admin`, e um
 * membro "viewer" com linha de suporte só-leitura trocava o banco do agente
 * (`selected_at`) pela conta dele. As quatro ações de Pagamentos são cobertas.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const usuario: { atual: Record<string, unknown>; papel: string } = { atual: {}, papel: "viewer" };
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(async () => usuario.atual),
  resolveActiveOrg: vi.fn(async () => ({ orgId: "org-cliente", name: "Cliente", role: usuario.papel })),
  mfaEmDivida: vi.fn(async () => false),
}));
vi.mock("@/lib/webhooks/secrets", () => ({
  encryptWebhookSecret: vi.fn(async () => "cifrado"),
  decryptWebhookSecret: vi.fn(async () => null),
}));
vi.mock("@/lib/pagamentos/bancos", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, conferirChaveNoBanco: vi.fn(async () => undefined) };
});

const gravacoes: Array<{ op: string; tabela: string }> = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(tabela: string) {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "order", "limit"]) b[m] = () => b;
      b.maybeSingle = async () => ({ data: null, error: null });
      b.single = async () => ({ data: { id: "00000000-0000-4000-8000-000000000001" }, error: null });
      b.insert = () => {
        gravacoes.push({ op: "insert", tabela });
        return Object.assign(Promise.resolve({ error: null }), b);
      };
      b.update = () => {
        gravacoes.push({ op: "update", tabela });
        return b;
      };
      b.delete = () => {
        gravacoes.push({ op: "delete", tabela });
        return b;
      };
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok);
      return b;
    },
  }),
}));

import {
  desconectarBancoDePagamento,
  removerLinkDeProduto,
  salvarConexaoDePagamento,
  salvarLinkDeProduto,
} from "@/app/actions/settings/conexaoDePagamento";

const conexao = {
  banco: "mercadopago" as const,
  ambiente: "production" as const,
  chave: "APP_USR-TOKEN-DE-OUTRA-CONTA-0000000000",
  teto_reais: null,
  agente_de_recuperacao_id: null,
  espera_horas: 5,
};
const produto = { plataforma: "kiwify" as const, nome: "Curso", preco_reais: 10, link: "https://pay.kiwify.com.br/abc" };
const ID = "00000000-0000-4000-8000-000000000009";

const acoes = [
  ["salvarConexaoDePagamento", () => salvarConexaoDePagamento(conexao)],
  ["desconectarBancoDePagamento", () => desconectarBancoDePagamento("mercadopago")],
  ["salvarLinkDeProduto", () => salvarLinkDeProduto(produto)],
  ["removerLinkDeProduto", () => removerLinkDeProduto(ID)],
] as const;

beforeEach(() => {
  gravacoes.length = 0;
});

describe("Pagamentos: só o admin da organização mexe no banco e nos links", () => {
  for (const [nome, chamar] of acoes) {
    it(`${nome}: membro viewer com linha em platform_admins é recusado, sem gravar nada`, async () => {
      usuario.atual = { id: "u-suporte", email: "s@x", is_platform_admin: true, support: null, organizations: [] };
      usuario.papel = "viewer";
      expect(await chamar()).toEqual({ ok: false, error: "forbidden_role" });
      expect(gravacoes).toHaveLength(0);
    });
  }

  it("o admin da organização continua conectando o banco", async () => {
    usuario.atual = { id: "u-admin", email: "a@x", is_platform_admin: false, support: null, organizations: [] };
    usuario.papel = "admin";
    const r = await salvarConexaoDePagamento(conexao);
    expect(r.ok).toBe(true);
    expect(gravacoes[0]).toMatchObject({ op: "insert", tabela: "payment_connections" });
  });
});
