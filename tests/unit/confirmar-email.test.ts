/**
 * "Confirme seu e-mail" da conta criada pela página de vendas (decisão do dono
 * em 03/12/2026). Regra em `lib/auth/email-a-confirmar.ts`.
 *
 *   - a marca vale só quando é `true` em `app_metadata` (o que só o servidor grava);
 *   - o link é assinado sobre o e-mail ATUAL e vence em 48 h;
 *   - o `proxy.ts` fecha tela e API para a conta marcada, e deixa a tela de
 *     confirmação, o link e o login abertos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { livreSemConfirmar, precisaConfirmarEmail } from "@/lib/auth/email-a-confirmar";

const ID = "11111111-2222-4333-8444-555555555555";

describe("a marca", () => {
  it("só vale quando é true em app_metadata", () => {
    expect(precisaConfirmarEmail({ app_metadata: { email_a_confirmar: true } })).toBe(true);
    expect(precisaConfirmarEmail({ app_metadata: { email_a_confirmar: false } })).toBe(false);
    expect(precisaConfirmarEmail({ app_metadata: { email_a_confirmar: "true" } })).toBe(false);
    expect(precisaConfirmarEmail({ app_metadata: {} })).toBe(false);
    expect(precisaConfirmarEmail(null)).toBe(false);
  });

  it("só a tela de confirmação, o link e o login ficam abertos", () => {
    for (const livre of ["/confirmar-email", "/auth/confirmar-email", "/login", "/login/forgot"]) {
      expect(livreSemConfirmar(livre), livre).toBe(true);
    }
    for (const fechado of [
      "/app",
      "/app/inbox",
      "/onboarding/welcome",
      "/api/v1/contacts",
      "/confirmar-email/x",
    ]) {
      expect(livreSemConfirmar(fechado), fechado).toBe(false);
    }
  });
});

describe("o link assinado", () => {
  beforeEach(() => vi.stubEnv("INTERNAL_SECRET", "segredo-de-teste-sem-valor"));
  afterEach(() => vi.unstubAllEnvs());

  it("confere com o e-mail da conta e vence em 48 horas", async () => {
    const { gerarToken, lerToken, tokenConfere, VALIDADE_DO_LINK_MS } =
      await import("@/lib/auth/confirmacao-de-email");
    const agora = Date.UTC(2026, 11, 3, 12);
    const lido = lerToken(gerarToken(ID, "Cliente@Exemplo.com", agora));
    expect(lido).not.toBeNull();
    expect(tokenConfere(lido!, "cliente@exemplo.com", agora)).toBe(true);
    expect(tokenConfere(lido!, "outra@exemplo.com", agora)).toBe(false);
    expect(tokenConfere(lido!, "cliente@exemplo.com", agora + VALIDADE_DO_LINK_MS + 1)).toBe(false);
  });

  it("link mexido ou fora da forma não vale", async () => {
    const { gerarToken, lerToken, tokenConfere } = await import("@/lib/auth/confirmacao-de-email");
    const agora = Date.UTC(2026, 11, 3, 12);
    const token = gerarToken(ID, "cliente@exemplo.com", agora);
    const [id, expira, sig] = token.split(".");
    // Alongar a validade quebra a assinatura.
    const maisTempo = lerToken(`${id}.${Number(expira) + 86_400_000}.${sig}`);
    expect(maisTempo && tokenConfere(maisTempo, "cliente@exemplo.com", agora)).toBe(false);
    // Outro segredo, outra assinatura.
    vi.stubEnv("INTERNAL_SECRET", "outro-segredo");
    expect(tokenConfere(lerToken(token)!, "cliente@exemplo.com", agora)).toBe(false);
    for (const lixo of [
      null,
      "",
      "abc",
      `${id}.${expira}`,
      `${id}.${expira}.${sig}x`,
      "x".repeat(400),
    ]) {
      expect(lerToken(lixo)).toBeNull();
    }
  });
});

describe("o e-mail", () => {
  it("leva o botão com o link e não injeta HTML pelo nome", async () => {
    const { montarConfirmacaoDeEmail } = await import("@/lib/emails-transacionais/modelos");
    const e = montarConfirmacaoDeEmail({
      marca: {
        nome: "ChatAI Online",
        accent: "#2563eb",
        accentFg: "#ffffff",
        logoUrl: null,
      } as never,
      nome: "<b>Ana</b>",
      url: "https://crm.exemplo.com.br/auth/confirmar-email?t=abc",
    });
    expect(e.subject).toContain("Confirme seu e-mail");
    expect(e.html).toContain("Confirmar meu e-mail");
    expect(e.html).toContain("https://crm.exemplo.com.br/auth/confirmar-email?t=abc");
    expect(e.html).not.toContain("<b>Ana</b>");
    expect(e.text).toContain("https://crm.exemplo.com.br/auth/confirmar-email?t=abc");
  });
});

describe("proxy — conta com e-mail por confirmar", () => {
  let usuario: Record<string, unknown> | null = null;

  beforeEach(() => {
    vi.resetModules();
    vi.doMock("@/lib/env", () => ({
      env: {
        NEXT_PUBLIC_SUPABASE_URL: "https://supabase.exemplo",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-de-teste",
        SUPABASE_SERVICE_ROLE_KEY: "service-de-teste",
        NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com.br",
        SUPABASE_SERVER_URL: "",
      },
    }));
    vi.doMock("@supabase/ssr", () => ({
      createServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: usuario }, error: null }) },
        rpc: async () => ({ data: false, error: null }),
      }),
    }));
  });
  afterEach(() => {
    vi.doUnmock("@/lib/env");
    vi.doUnmock("@supabase/ssr");
  });

  const pedir = async (caminho: string) => {
    const { proxy } = await import("@/proxy");
    const { NextRequest } = await import("next/server");
    return proxy(new NextRequest(`https://crm.exemplo.com.br${caminho}`));
  };

  it("tela do CRM vai para /confirmar-email", async () => {
    usuario = { id: ID, app_metadata: { email_a_confirmar: true } };
    for (const tela of ["/app", "/app/inbox", "/onboarding/welcome"]) {
      const res = await pedir(tela);
      expect(res.status, tela).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname, tela).toBe("/confirmar-email");
    }
  });

  it("API do CRM responde 403 email_nao_confirmado", async () => {
    usuario = { id: ID, app_metadata: { email_a_confirmar: true } };
    const res = await pedir("/api/v1/ai/agents");
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "email_nao_confirmado",
    );
  });

  it("a própria tela de confirmação passa", async () => {
    usuario = { id: ID, app_metadata: { email_a_confirmar: true } };
    const res = await pedir("/confirmar-email");
    expect(res.headers.get("location")).toBeNull();
  });

  it("controle: conta sem a marca entra no CRM", async () => {
    usuario = { id: ID, app_metadata: {} };
    const res = await pedir("/app/inbox");
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("requireRole — rotas que o proxy não decide", () => {
  afterEach(() => {
    vi.doUnmock("@/lib/auth/server");
    vi.resetModules();
  });

  it("conta com e-mail por confirmar leva 403 email_nao_confirmado", async () => {
    vi.resetModules();
    vi.doMock("@/lib/auth/server", () => ({
      loadAuthUser: async () => ({
        id: ID,
        email: "c@exemplo.com",
        is_platform_admin: false,
        email_a_confirmar: true,
        organizations: [],
        idioma: "pt-BR",
      }),
      mfaEmDivida: async () => false,
      resolveActiveOrg: async () => null,
    }));
    const { requireRole } = await import("@/lib/auth/require-role");
    const r = await requireRole("viewer");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(403);
      expect(((await r.response.json()) as { error: { code: string } }).error.code).toBe(
        "email_nao_confirmado",
      );
    }
  });
});
