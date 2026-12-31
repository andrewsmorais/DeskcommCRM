/**
 * AS TELAS FECHADAS TÊM PORTA (auditoria run-11, LOGIN-3, 4 e 5).
 *
 * "Sair" em /assinatura e /account-suspended era só um link para o login: a sessão
 * continuava aberta. Nenhuma das duas deixava ir para a outra empresa. E quem gerou o
 * Pix e não pagou era levado a um assistente que recusava o WhatsApp.
 */
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  billing: null as unknown,
  onboardedAt: null as string | null,
  pathname: "/app",
  signOut: vi.fn(async () => {}),
}));
const usuario = {
  id: "u1",
  email: "c@x.com",
  idioma: "pt-BR",
  is_platform_admin: false,
  support: null,
  organizations: [
    { organization_id: "o1", organization_name: "Sem plano", role: "admin", organization_status: "active" },
    { organization_id: "o2", organization_name: "Clínica Vida", role: "admin", organization_status: "active" },
    { organization_id: "o3", organization_name: "Fechada", role: "admin", organization_status: "suspended" },
  ],
};

vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: async () => usuario,
  requireAuth: async () => usuario,
  resolveActiveOrg: async () => ({ orgId: "o1", name: "Sem plano", role: "admin" }),
  isMfaEnrolled: async () => false,
  requiresMfa: async () => false,
}));
vi.mock("@/lib/billing", () => ({ getOrganizationBilling: async () => ({ ok: true, billing: estado.billing }) }));
vi.mock("@/lib/billing/fatura-em-aberto", () => ({ faturaEmAberto: async () => null }));
vi.mock("@/app/actions/auth/signOut", () => ({ signOut: estado.signOut }));
vi.mock("@/app/actions/shell/setActiveOrg", () => ({ setActiveOrg: vi.fn() }));
vi.mock("@/app/actions/onboarding/_shared", () => ({
  loadOnboardingState: async () => ({ state: {}, onboardedAt: estado.onboardedAt }),
}));
vi.mock("@/app/onboarding/_components/SkipToEnd", () => ({ SkipToEnd: () => null }));
vi.mock("@/app/onboarding/_components/Stepper", () => ({ Stepper: () => null }));
vi.mock("@/components/shell/OrganizationTransitionProvider", () => ({
  useOrganizationTransition: () => ({ begin: vi.fn(), cancel: vi.fn() }),
}));
vi.mock("@/lib/branding/saida", () => ({ emailDeSuporte: async () => null }));
vi.mock("@/lib/branding/instalacao", () => ({ marcaDaInstalacao: async () => ({}) }));
vi.mock("@/lib/channels/health", () => ({ listarConexoesCaidas: async () => [] }));
vi.mock("@/lib/instalacao/modulos", () => ({ modulosLigados: async () => [] }));
vi.mock("@/lib/telefonia/em-uso", () => ({ telefoniaEmUso: async () => false }));
vi.mock("@/lib/auth/vinculo-revogado", () => ({ acessoFoiRevogado: async () => false }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { onboarded_at: estado.onboardedAt, status: "active", settings: null },
          }),
        }),
      }),
    }),
  }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ "x-pathname": estado.pathname }),
}));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
  useRouter: () => ({ refresh: vi.fn() }),
}));

beforeEach(() => {
  vi.stubEnv("EXIGIR_ASSINATURA", "true");
  estado.billing = null;
  estado.onboardedAt = null;
  estado.pathname = "/app";
  estado.signOut.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const TELAS: Array<[string, () => Promise<ReactElement>]> = [
  ["/assinatura", async () => (await import("@/app/assinatura/page")).default()],
  ["/account-suspended", async () => (await import("@/app/account-suspended/page")).default()],
];

describe("telas fechadas", () => {
  it.each(TELAS)("%s: Sair encerra a sessão, não é um link para o login", async (_rota, montar) => {
    render(await montar());
    expect(screen.queryByRole("link", { name: "Sair" })).toBeNull();
    const form = screen.getByRole("button", { name: "Sair" }).closest("form")!;
    form.requestSubmit();
    await vi.waitFor(() => expect(estado.signOut).toHaveBeenCalled());
  });

  it.each(TELAS)("%s: oferece a outra empresa, e não a suspensa", async (_rota, montar) => {
    render(await montar());
    expect(screen.getByTestId("sair-do-onboarding")).toHaveTextContent("Voltar para Clínica Vida");
  });
});

describe("assistente inicial sem plano ativo", () => {
  const layout = async (children: ReactNode = <p>passo</p>) =>
    (await import("@/app/onboarding/layout")).default({ children });

  it("Pix gerado e não pago: vai para a tela da fatura, não para um passo que recusa", async () => {
    estado.billing = { is_active: false, status: "pending", plan_name: "Essencial", billing_cycle: "monthly" };
    await expect(layout()).rejects.toThrow("REDIRECT /assinatura");
  });

  it("com o plano ativo o assistente abre, e tem Sair", async () => {
    estado.billing = { is_active: true, status: "trialing", plan_name: "Essencial", billing_cycle: "monthly" };
    render(await layout());
    expect(screen.getByText("passo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sair" })).toBeInTheDocument();
  });

  it("'Ver cobrança' abre antes de o assistente terminar; o resto de /app não", async () => {
    const { default: AppLayout } = await import("@/app/app/layout");
    estado.pathname = "/app/settings/billing";
    await expect(AppLayout({ children: null })).resolves.toBeTruthy();
    estado.pathname = "/app/inbox";
    await expect(AppLayout({ children: null })).rejects.toThrow("REDIRECT /onboarding");
  });
});
