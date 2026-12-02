/**
 * A tool MCP `crm_list_webhook_sources` aceita atendente (e a IA), e o client
 * dela é service-role, que ignora a RLS. O endereço secreto da Captação
 * (`path_token`) é de quem administra a Captação — a tela e a RLS (0574) exigem
 * gerente —, então abaixo de gerente ele não sai (item V6 da auditoria de
 * segurança de 21/11/2026).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/operacao/entradas-automaticas", async (original) => ({
  ...(await original<typeof import("@/lib/operacao/entradas-automaticas")>()),
  listarEntradasAutomaticas: vi.fn(async () => [
    { id: "f1", name: "Loja", path_token: "tok-secreto", has_secret: false },
  ]),
}));

import { crmListWebhookSources } from "@/lib/mcp/tools/operacao";

const ctx = (role: string) =>
  ({ role, organizationId: "org", requestId: "r", supabase: {} as never, actor: {} }) as never;

describe("crm_list_webhook_sources e o endereço secreto", () => {
  it("atendente: a fonte vem sem o endereço", async () => {
    const r = (await crmListWebhookSources.handler({ only_active: false }, ctx("agent"))) as {
      entradas: Array<Record<string, unknown>>;
    };
    expect(r.entradas).toHaveLength(1);
    expect(r.entradas[0]).not.toHaveProperty("path_token");
    expect(r.entradas[0]).toMatchObject({ id: "f1", name: "Loja" });
  });

  it("gerente: o endereço vem, como na tela de Webhooks", async () => {
    const r = (await crmListWebhookSources.handler({ only_active: false }, ctx("manager"))) as {
      entradas: Array<Record<string, unknown>>;
    };
    expect(r.entradas[0]).toHaveProperty("path_token", "tok-secreto");
  });
});
