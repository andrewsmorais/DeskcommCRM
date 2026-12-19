/**
 * Auditoria run-6, C3: a recuperação do agente legado recebia provedor, modelo e
 * chave do CORPO e publicava na chave da instalação para qualquer admin de
 * organização. Provedor, modelo e chave são da plataforma
 * (docs/chataionline/DECISOES-DO-DONO.md): para quem não é o dono, o corpo não
 * escolhe nada.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  user: { id: "ator", idioma: "pt-BR", is_platform_admin: false, support: null } as Record<string, unknown>,
  publicar: vi.fn(async () => ({ published: true })),
}));

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: estado.user,
    org: { orgId: "11111111-1111-4111-8111-111111111111", role: "admin" },
  }),
}));
vi.mock("@/lib/ai/agents/first-publication", () => ({ publishFirstVersion: estado.publicar }));
vi.mock("@/lib/ai/agents/legacy-notice", () => ({
  recordLegacyNotice: async () => undefined,
  legacyRecoveryCause: () => "pronto",
  legacyRecoveryMessage: () => "",
}));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const agente = {
      id: "33333333-3333-4333-8333-333333333333",
      kind: "rag_bot",
      system_prompt: "Você atende.",
      published_version_id: null,
      archived_at: null,
    };
    const chain: Record<string, unknown> = {};
    for (const m of ["from", "select", "eq"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: agente, error: null });
    chain.limit = async () => ({ data: [], error: null });
    return chain;
  },
}));

import { configTecnicaDaPlataforma } from "@/lib/ai/agents/config-tecnica";
import { POST } from "@/app/api/v1/ai/agents/[id]/reconcile/route";

function pedir() {
  return POST(
    new NextRequest("http://localhost/api/v1/ai/agents/x/reconcile", {
      method: "POST",
      body: JSON.stringify({
        channel_id: "22222222-2222-4222-8222-222222222222",
        provider: "openai",
        model: "gpt-5.4-pro",
        credential_id: "44444444-4444-4444-8444-444444444444",
      }),
    }),
    { params: Promise.resolve({ id: "33333333-3333-4333-8333-333333333333" }) },
  );
}

beforeEach(() => {
  estado.publicar.mockClear();
});

describe("recuperar agente legado: quem escolhe o modelo é a plataforma", () => {
  it("admin de organização: o corpo é ignorado, vale o modelo da plataforma na chave da instalação", async () => {
    estado.user = { id: "ator", idioma: "pt-BR", is_platform_admin: false, support: null };
    const res = await pedir();
    expect(res.status).toBe(200);
    const plataforma = configTecnicaDaPlataforma();
    const escolha = (estado.publicar.mock.calls[0] as unknown[])[5] as Record<string, unknown>;
    expect(escolha).toMatchObject({ provider: plataforma.provider, model: plataforma.model, credentialId: null });
    expect(escolha.model).not.toBe("gpt-5.4-pro");
  });

  it("dono da plataforma (fora de suporte): a escolha dele vale", async () => {
    estado.user = { id: "dono", idioma: "pt-BR", is_platform_admin: true, support: null };
    await pedir();
    const escolha = (estado.publicar.mock.calls[0] as unknown[])[5] as Record<string, unknown>;
    expect(escolha).toMatchObject({
      provider: "openai",
      model: "gpt-5.4-pro",
      credentialId: "44444444-4444-4444-8444-444444444444",
    });
  });
});
