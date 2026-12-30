/**
 * "Confirme seu e-mail" da conta criada pela página de vendas (decisão do dono
 * em 03/12/2026). Regra em `lib/auth/email-a-confirmar.ts`.
 *
 *   - a marca vale só quando é `true` em `app_metadata` (o que só o servidor grava);
 *   - o link é assinado sobre o e-mail ATUAL e vence em 48 h;
 *   - o `proxy.ts` fecha tela e API para a conta marcada, e deixa a tela de
 *     confirmação, o link e o login abertos.
 */
import { createHmac } from "node:crypto";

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

const SERVICE = "service-role-de-teste-com-mais-de-32-caracteres-xx";
const BEARER = "bearer-do-agendador-com-mais-de-32-caracteres-xxxx";

describe("o link assinado", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE);
    vi.stubEnv("LINK_SIGNING_SECRET", "");
    vi.stubEnv("INTERNAL_SECRET", BEARER);
  });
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
    // Outra raiz, outra assinatura.
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "outra-service-role-com-mais-de-32-caracteres");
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

describe("a chave do link não é a do agendador (auditoria de 14/12/2026)", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE);
    vi.stubEnv("LINK_SIGNING_SECRET", "");
    vi.stubEnv("INTERNAL_SECRET", BEARER);
  });
  afterEach(() => vi.unstubAllEnvs());

  // O mesmo formato do produto, calculado só com o Bearer que o agendador
  // recebe. Antes do conserto, este token destravava a conta.
  const forjarComBearer = (userId: string, email: string, expira: number) =>
    `${userId}.${expira}.${createHmac("sha256", BEARER)
      .update(`confirmar-email|${userId}|${email}|${expira}`)
      .digest()
      .toString("base64url")}`;

  it("token feito com o INTERNAL_SECRET não confere", async () => {
    const { lerToken, tokenConfere } = await import("@/lib/auth/confirmacao-de-email");
    const agora = Date.UTC(2026, 11, 14, 12);
    const lido = lerToken(forjarComBearer(ID, "cliente@exemplo.com", agora + 3_600_000));
    expect(lido).not.toBeNull();
    expect(tokenConfere(lido!, "cliente@exemplo.com", agora)).toBe(false);
  });

  it("token feito com a chave derivada do rótulo confere", async () => {
    const { lerToken, tokenConfere } = await import("@/lib/auth/confirmacao-de-email");
    const { chaveDeAssinatura, ROTULOS_DE_ASSINATURA } = await import(
      "@/lib/auth/chave-de-assinatura"
    );
    const agora = Date.UTC(2026, 11, 14, 12);
    const expira = agora + 3_600_000;
    const sig = createHmac("sha256", chaveDeAssinatura(ROTULOS_DE_ASSINATURA.confirmarEmail))
      .update(`confirmar-email|${ID}|cliente@exemplo.com|${expira}`)
      .digest()
      .toString("base64url");
    expect(tokenConfere(lerToken(`${ID}.${expira}.${sig}`)!, "cliente@exemplo.com", agora)).toBe(
      true,
    );
  });

  it("sem raiz utilizável, não assina nem confere (falha fechada)", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "curta");
    const { gerarToken } = await import("@/lib/auth/confirmacao-de-email");
    expect(() => gerarToken(ID, "cliente@exemplo.com")).toThrow();
  });
});

describe("conta do checkout reivindicada pelo dono do e-mail (auditoria de 14/12/2026)", () => {
  const chamadas: Array<{ tipo: string; args: unknown }> = [];
  let usuario: Record<string, unknown>;
  let rpcFalha = false;

  beforeEach(() => {
    chamadas.length = 0;
    rpcFalha = false;
    vi.resetModules();
    vi.doMock("@/lib/supabase/admin", () => ({
      createAdminClient: () => ({
        auth: {
          admin: {
            getUserById: async () => ({ data: { user: usuario }, error: null }),
            updateUserById: async (_id: string, patch: unknown) => {
              chamadas.push({ tipo: "update", args: patch });
              return { data: {}, error: null };
            },
          },
        },
        rpc: async (nome: string, args: unknown) => {
          chamadas.push({ tipo: `rpc:${nome}`, args });
          return { data: {}, error: rpcFalha ? { message: "falhou" } : null };
        },
      }),
    }));
  });
  afterEach(() => {
    vi.doUnmock("@/lib/supabase/admin");
    vi.resetModules();
  });

  it("quem precisa: conta do checkout, com Google, ainda não reivindicada — nas duas ordens", async () => {
    const { contaDoCheckoutAReivindicar } = await import("@/lib/auth/confirmacao-de-email");
    const google = [{ provider: "email" }, { provider: "google" }];
    // Google ligado antes de abrir o link.
    expect(contaDoCheckoutAReivindicar({ app_metadata: { email_a_confirmar: true }, identities: google })).toBe(true);
    // Link aberto antes (até por leitor automático de e-mail), Google depois.
    expect(contaDoCheckoutAReivindicar({ app_metadata: { email_a_confirmar: false }, identities: google })).toBe(true);
    // `identities` ausente: vale a lista do próprio Auth.
    expect(
      contaDoCheckoutAReivindicar({ app_metadata: { email_a_confirmar: false, providers: ["email", "google"] } }),
    ).toBe(true);
    // Controles.
    expect(contaDoCheckoutAReivindicar({ app_metadata: { email_a_confirmar: true }, identities: [{ provider: "email" }] })).toBe(false);
    expect(contaDoCheckoutAReivindicar({ app_metadata: {}, identities: google })).toBe(false);
    expect(
      contaDoCheckoutAReivindicar({
        app_metadata: { email_a_confirmar: false, conta_reivindicada_em: "2026-12-14T00:00:00Z" },
        identities: google,
      }),
    ).toBe(false);
  });

  it("conta só com e-mail e senha: confirmar só tira a marca", async () => {
    usuario = { id: ID, app_metadata: { email_a_confirmar: true }, identities: [{ provider: "email" }] };
    const { marcarEmailConfirmado } = await import("@/lib/auth/confirmacao-de-email");
    expect(await marcarEmailConfirmado(ID)).toBe(true);
    expect(chamadas.map((c) => c.tipo)).toEqual(["update"]);
    expect(JSON.stringify(chamadas[0]!.args)).not.toContain("password");
  });

  it("conta com Google ligado: troca a senha, derruba acessos e só então tira a marca", async () => {
    usuario = {
      id: ID,
      app_metadata: { email_a_confirmar: true },
      identities: [{ provider: "email" }, { provider: "google" }],
    };
    const { marcarEmailConfirmado } = await import("@/lib/auth/confirmacao-de-email");
    expect(await marcarEmailConfirmado(ID)).toBe(true);
    expect(chamadas.map((c) => c.tipo)).toEqual(["update", "rpc:fn_encerrar_acessos_do_usuario", "update"]);
    const senha = (chamadas[0]!.args as { password?: string }).password;
    expect(senha!.length).toBeGreaterThanOrEqual(48);
    expect(chamadas[1]!.args).toEqual({ p_user_id: ID, p_manter_sessao: null });
    expect((chamadas[2]!.args as { app_metadata: Record<string, unknown> }).app_metadata).toMatchObject({
      email_a_confirmar: false,
    });
    expect(
      (chamadas[2]!.args as { app_metadata: Record<string, unknown> }).app_metadata.conta_reivindicada_em,
    ).toBeTruthy();
  });

  it("pelo Google, preserva só a sessão de quem acabou de provar o e-mail", async () => {
    usuario = { id: ID, app_metadata: { email_a_confirmar: false }, identities: [{ provider: "google" }] };
    const { reivindicarContaDoCheckout } = await import("@/lib/auth/confirmacao-de-email");
    const sessao = "99999999-8888-4777-8666-555555555555";
    expect(await reivindicarContaDoCheckout(ID, { manterSessao: sessao })).toBe(true);
    expect(chamadas[1]!.args).toEqual({ p_user_id: ID, p_manter_sessao: sessao });
  });

  it("se não conseguir derrubar os acessos, a conta não é dada como reivindicada (falha fechada)", async () => {
    usuario = { id: ID, app_metadata: { email_a_confirmar: true }, identities: [{ provider: "google" }] };
    rpcFalha = true;
    const { marcarEmailConfirmado } = await import("@/lib/auth/confirmacao-de-email");
    expect(await marcarEmailConfirmado(ID)).toBe(false);
    expect(chamadas.map((c) => c.tipo)).toEqual(["update", "rpc:fn_encerrar_acessos_do_usuario"]);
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
      email: "ana@x.com",
      url: "https://crm.exemplo.com.br/auth/confirmar-email?t=abc",
      urlDoApp: "https://crm.exemplo.com.br",
    });
    expect(e.subject).toMatch(/confirme seu e-mail/i);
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

describe("boas-vindas de quem comprou pela página de vendas", () => {
  const avisos: Array<Record<string, unknown>> = [];

  beforeEach(() => {
    avisos.length = 0;
    vi.resetModules();
    const consulta = {
      select: () => consulta,
      eq: () => consulta,
      is: () => consulta,
      limit: () => consulta,
      maybeSingle: async () => ({ data: { organization_id: "org-1" } }),
    };
    vi.doMock("@/lib/supabase/admin", () => ({
      createAdminClient: () => ({
        auth: {
          admin: {
            getUserById: async () => ({
              data: { user: { id: ID, app_metadata: { email_a_confirmar: true } } },
              error: null,
            }),
            updateUserById: async () => ({ data: {}, error: null }),
          },
        },
        from: () => consulta,
        rpc: async (nome: string, args: Record<string, unknown>) => {
          if (nome === "emit_event") avisos.push(args);
          return { data: {}, error: null };
        },
      }),
    }));
  });
  afterEach(() => {
    vi.doUnmock("@/lib/supabase/admin");
    vi.resetModules();
  });

  it("confirmar o e-mail pede o boas-vindas da empresa dele", async () => {
    const { marcarEmailConfirmado } = await import("@/lib/auth/confirmacao-de-email");
    expect(await marcarEmailConfirmado(ID)).toBe(true);
    expect(avisos).toEqual([
      expect.objectContaining({
        p_event_type: "conta.criada",
        p_organization_id: "org-1",
        p_payload: { user_id: ID },
      }),
    ]);
  });
});
