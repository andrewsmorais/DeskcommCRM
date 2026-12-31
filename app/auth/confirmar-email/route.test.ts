import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Link aberto de novo por quem já confirmou (auditoria run-11, LOGIN-6). O clique vem
 * do webmail e o cookie de sessão é `Strict`: um 302 para /app caía no login de quem
 * estava logado.
 */
const conta = vi.hoisted(() => ({ app_metadata: {} as Record<string, unknown> }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { id: "u1", email: "c@x.com", ...conta } } }),
      },
    },
  }),
}));
vi.mock("@/lib/auth/confirmacao-de-email", () => ({
  lerToken: () => ({ userId: "u1" }),
  tokenConfere: () => true,
  contaDoCheckoutAReivindicar: () => false,
  marcarEmailConfirmado: vi.fn(async () => true),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: async () => ({ nome: "ChatAI" }) }));
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "http://localhost:3000" } }));

import { GET } from "./route";

const abrir = () => GET(new NextRequest("http://localhost:3000/auth/confirmar-email?t=x"));

describe("GET /auth/confirmar-email", () => {
  beforeEach(() => {
    conta.app_metadata = {};
  });

  it("já confirmado: entra pela ponte, nunca por 302", async () => {
    const res = await abrir();
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toContain('window.location.replace("/app")');
  });

  it("por confirmar: só mostra o botão", async () => {
    conta.app_metadata = { email_a_confirmar: true };
    expect(await (await abrir()).text()).toContain("confirmar-email-botao");
  });
});
