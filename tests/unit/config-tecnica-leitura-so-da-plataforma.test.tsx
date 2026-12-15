/**
 * A CONFIGURAÇÃO TÉCNICA DE IA NÃO CHEGA AO CLIENTE PELA LEITURA.
 *
 * Auditoria de 14/12/2026 (run-4, item confirmado): o #15 fechou as telas
 * Credenciais, Provedores e Uso, mas o gerente da empresa cliente ainda via
 * provedor e modelo no cartão do agente, e pela API recebia catálogo com
 * preços, teto e gasto. Decisão do dono: o cliente final nunca vê provedor,
 * modelo, teto de gasto nem limite.
 */
import { render, screen } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    throw new Error("não devia consultar o banco para quem não é dono");
  }),
}));
vi.mock("@/lib/ai/budget/check", () => ({
  getBudgetStatus: vi.fn(async () => {
    throw new Error("não devia calcular o teto para quem não é dono");
  }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const GERENTE = {
  ok: true,
  user: { id: "gerente", idioma: "pt-BR", is_platform_admin: false },
  org: { orgId: "11111111-1111-4111-8111-111111111111", role: "manager" },
};

describe("GET das rotas técnicas para o gerente do cliente", () => {
  beforeEach(() => {
    vi.mocked(requireRole).mockResolvedValue(
      GERENTE as unknown as Awaited<ReturnType<typeof requireRole>>,
    );
  });
  afterEach(() => vi.clearAllMocks());

  it("provedores: 403", async () => {
    const { GET } = await import("@/app/api/v1/ai/providers/route");
    expect((await GET()).status).toBe(403);
  });

  it("teto: 403", async () => {
    const { GET } = await import("@/app/api/v1/ai/budget/route");
    expect((await GET(new NextRequest("http://localhost/api/v1/ai/budget"))).status).toBe(403);
  });

  it("uso: 403", async () => {
    const { GET } = await import("@/app/api/v1/ai/usage/route");
    expect((await GET(new NextRequest("http://localhost/api/v1/ai/usage"))).status).toBe(403);
  });

  it("credenciais: 403", async () => {
    const { GET } = await import("@/app/api/v1/ai/credentials/route");
    expect((await GET()).status).toBe(403);
  });

  it("cadastrar, trocar e apagar chave: 403 também", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ...GERENTE,
      org: { ...GERENTE.org, role: "admin" },
    } as unknown as Awaited<ReturnType<typeof requireRole>>);
    const post = await import("@/app/api/v1/ai/credentials/route");
    const corpo = JSON.stringify({ provider: "openai", label: "x", api_key: "sk-abcdefghijklmnop" });
    expect(
      (await post.POST(new NextRequest("http://localhost/api/v1/ai/credentials", { method: "POST", body: corpo }))).status,
    ).toBe(403);
    const umaId = await import("@/app/api/v1/ai/credentials/[id]/route");
    const ctx = { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) };
    expect(
      (await umaId.DELETE(new NextRequest("http://localhost/api/v1/ai/credentials/x", { method: "DELETE" }), ctx as never)).status,
    ).toBe(403);
  });

  it("Jev (provedor, custo e credencial): 403", async () => {
    const { GET } = await import("@/app/api/v1/ai/jev/route");
    expect((await GET()).status).toBe(403);
  });
});

describe("cartão do agente", () => {
  const agente = {
    id: "a1",
    organization_id: "org-1",
    name: "Atendente",
    description: null,
    model: "gpt-5.4-nano",
    kind: "mcp_agent",
    priority: 0,
    is_active: true,
    is_default: false,
    published_version_id: "v1",
    versao_publicada: { provider: "openai", model: "gpt-5.4-nano" },
  };

  it("sem a permissão da plataforma, não mostra provedor nem modelo", async () => {
    const { AgentCard } = await import("@/app/app/ai/agents/_components/AgentCard");
    render(<AgentCard agent={agente as never} canWrite={false} />);
    expect(screen.getByText("Atendente")).toBeTruthy();
    expect(document.body.textContent).not.toContain("gpt-5.4-nano");
    expect(document.body.textContent).not.toContain("openai");
  });

  it("para a plataforma, mostra", async () => {
    const { AgentCard } = await import("@/app/app/ai/agents/_components/AgentCard");
    render(<AgentCard agent={agente as never} canWrite={false} mostrarConfigTecnica />);
    expect(document.body.textContent).toContain("openai · gpt-5.4-nano");
  });
});
