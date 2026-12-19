import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import type * as ConfirmacaoDeEmail from "@/lib/auth/confirmacao-de-email";
import { reivindicarContaDoCheckout } from "@/lib/auth/confirmacao-de-email";
import { createClient } from "@/lib/supabase/server";

/**
 * Auditoria run-6, C11: o link de recuperação de senha prova a caixa de e-mail
 * como o Google prova. Numa conta criada pelo checkout e ainda não reivindicada,
 * ele reivindica antes da tela de senha nova — senão as chaves de API, os
 * convites e os fatores deixados pelo comprador sobreviviam à retomada.
 */

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/confirmacao-de-email", async (original) => ({
  ...(await original<typeof ConfirmacaoDeEmail>()),
  reivindicarContaDoCheckout: vi.fn(async () => true),
}));
vi.mock("@/lib/auth/aplicar-convite", () => ({ aplicarConvite: vi.fn() }));
vi.mock("@/lib/auth/convite-no-signup", () => ({ decidirConviteDoSignup: vi.fn() }));
vi.mock("@/lib/auth/provision", () => ({ ensureTenantForUser: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/politica-de-cadastro", () => ({ modoDeCadastro: vi.fn(async () => "aberto") }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "http://localhost:3000" } }));

const SESSAO = "55555555-5555-4555-8555-555555555555";
const jwt = (session_id: string) =>
  `x.${Buffer.from(JSON.stringify({ session_id })).toString("base64url")}.y`;

function comUsuario(appMetadata: Record<string, unknown>, verificou = true) {
  const user = { id: "11111111-1111-4111-8111-111111111111", email: "dono@example.com", app_metadata: appMetadata };
  const signOut = vi.fn(async () => ({ error: null }));
  vi.mocked(createClient).mockResolvedValue({
    auth: {
      verifyOtp: vi.fn(async () =>
        verificou
          ? { data: { user, session: { access_token: jwt(SESSAO) } }, error: null }
          : { data: { user: null }, error: { message: "Email link is invalid or has expired" } },
      ),
      getUser: vi.fn(async () => ({ data: { user } })),
      signOut,
    },
  } as never);
  return { signOut };
}

async function abrirLinkDeRecuperacao() {
  const { GET } = await import("./route");
  const res = await GET(new NextRequest("http://localhost:3000/auth/confirm?token_hash=abc&type=recovery"));
  return new URL(res.headers.get("location") ?? "").pathname + new URL(res.headers.get("location") ?? "").search;
}

describe("recuperação de senha numa conta do checkout", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reivindica antes da senha nova, mantendo só a sessão do link", async () => {
    comUsuario({ email_a_confirmar: true });
    expect(await abrirLinkDeRecuperacao()).toBe("/login/reset");
    expect(reivindicarContaDoCheckout).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", {
      manterSessao: SESSAO,
    });
  });

  it("conta normal (sem a marca do checkout) não é reivindicada", async () => {
    comUsuario({});
    expect(await abrirLinkDeRecuperacao()).toBe("/login/reset");
    expect(reivindicarContaDoCheckout).not.toHaveBeenCalled();
  });

  it("conta já reivindicada não é reivindicada de novo", async () => {
    comUsuario({ email_a_confirmar: false, conta_reivindicada_em: "2026-12-01T00:00:00Z" });
    await abrirLinkDeRecuperacao();
    expect(reivindicarContaDoCheckout).not.toHaveBeenCalled();
  });

  it("link que NÃO verificou (sessão preservada) não prova nada e não reivindica", async () => {
    comUsuario({ email_a_confirmar: true }, false);
    await abrirLinkDeRecuperacao();
    expect(reivindicarContaDoCheckout).not.toHaveBeenCalled();
  });

  it("falha na reivindicação fecha a porta: sai da sessão e volta ao login", async () => {
    const { signOut } = comUsuario({ email_a_confirmar: true });
    vi.mocked(reivindicarContaDoCheckout).mockResolvedValueOnce(false);
    expect(await abrirLinkDeRecuperacao()).toBe("/login?error=link_invalido");
    expect(signOut).toHaveBeenCalled();
  });
});
