/**
 * Auditoria run-6 (reforço): trocar a chave do Mercado Pago ou da InfinitePay não
 * pode trocar o endereço do aviso — ele vai DENTRO de cada link já enviado, e o
 * link pendente passaria a avisar um endereço morto. No Asaas o aviso mora na
 * conta e é recadastrado, então ali o endereço troca.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(async () => ({ id: "u-admin", email: "a@b.com", is_platform_admin: false, support: null })),
  resolveActiveOrg: vi.fn(async () => ({ orgId: "org-1", name: "Org", role: "admin" })),
  mfaEmDivida: vi.fn(async () => false),
}));
vi.mock("@/lib/webhooks/secrets", () => ({
  encryptWebhookSecret: vi.fn(async () => "cifrado"),
  decryptWebhookSecret: vi.fn(async () => "chave-antiga"),
}));
vi.mock("@/lib/pagamentos/bancos", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, conferirChaveNoBanco: vi.fn(async () => undefined) };
});
vi.mock("@/lib/pagamentos/asaas", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, removerAviso: vi.fn(async () => undefined), cadastrarAviso: vi.fn(async () => "wh-novo") };
});

const estado = vi.hoisted(() => ({ banco: "mercadopago", updates: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(tabela: string) {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "order", "limit", "in"]) b[m] = () => b;
      b.maybeSingle = async () =>
        tabela === "payment_connections"
          ? {
              data: {
                id: "conn-1",
                environment: "production",
                api_key_encrypted: "x",
                webhook_path_token: "caminho-antigo",
                provider_webhook_id: estado.banco === "asaas" ? "wh-antigo" : null,
              },
              error: null,
            }
          : { data: null, error: null };
      b.update = (v: Record<string, unknown>) => {
        if (tabela === "payment_connections") estado.updates.push(v);
        return b;
      };
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return b;
    },
  }),
}));

import { salvarConexaoDePagamento } from "@/app/actions/settings/conexaoDePagamento";

const pedido = (banco: string, chave: string) =>
  salvarConexaoDePagamento({
    banco: banco as never,
    ambiente: "production",
    chave,
    teto_reais: null,
    agente_de_recuperacao_id: null,
    espera_horas: 5,
  } as never);

beforeEach(() => {
  estado.updates = [];
});

describe("endereço do aviso na troca de chave", () => {
  it("Mercado Pago: mantém o endereço que os links já enviados carregam", async () => {
    estado.banco = "mercadopago";
    await pedido("mercadopago", "APP_USR-1234567890-NOVA-CHAVE-DE-TESTE-000000");
    expect(estado.updates[0]).toMatchObject({ webhook_path_token: "caminho-antigo" });
  });

  it("Asaas: o endereço troca (o aviso é recadastrado na conta)", async () => {
    estado.banco = "asaas";
    await pedido("asaas", "$aact_prod_000000000000000000000000000000000000000000000000000000");
    expect(estado.updates[0]?.webhook_path_token).toBeDefined();
    expect(estado.updates[0]?.webhook_path_token).not.toBe("caminho-antigo");
  });
});
