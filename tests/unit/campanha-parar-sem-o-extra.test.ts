// @vitest-environment node
/**
 * PARAR uma campanha nunca depende do extra (auditoria de segurança de
 * 09/12/2026).
 *
 * A rota de ações conferia o extra da prospecção ANTES de olhar a ação. A
 * empresa que perdeu o extra — ou que caiu numa leitura indisponível do plano,
 * em que o worker segue enviando — não conseguia pausar nem cancelar a própria
 * campanha. Pausar e cancelar passam; o que ENVIA continua barrado.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const chamadas = { pausar: 0, cancelar: 0, iniciar: 0 };
let extra: Response | null = null;

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/instalacao/disparo-em-massa", () => ({ seDisparoEmMassaDesligado: async () => null }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: "u1", idioma: "pt-BR" },
    org: { orgId: "11111111-1111-4111-8111-111111111111", role: "manager" },
  }),
}));
vi.mock("@/lib/billing/extras", () => ({ exigirExtra: async () => extra }));
vi.mock("@/lib/billing/acesso", () => ({ exigirRecursoDoPlano: async () => null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/automation/janela-do-canal", () => ({ knobsDoCanal: async () => ({ timezone: "UTC" }) }));
vi.mock("@/lib/campanhas/acoes", () => ({
  carregarCampanha: async () => ({ ok: true, campanha: { id: "c1", channel_session_id: "s1" } }),
  pausarAcao: async () => ((chamadas.pausar += 1), { ok: true }),
  cancelarAcao: async () => ((chamadas.cancelar += 1), { ok: true }),
  iniciarAcao: async () => ((chamadas.iniciar += 1), { ok: true, retomada: false }),
  prepararAcao: async () => ({ ok: true }),
  agendarAcao: async () => ({ ok: true }),
  duplicarAcao: async () => ({ ok: true }),
  testarAcao: async () => ({ ok: true }),
}));

const { POST } = await import("@/app/api/v1/campaigns/[id]/[acao]/route");

const pedir = (acao: string) =>
  POST(new Request("http://localhost/x", { method: "POST" }) as never, {
    params: Promise.resolve({ id: "22222222-2222-4222-8222-222222222222", acao }),
  });

beforeEach(() => {
  chamadas.pausar = chamadas.cancelar = chamadas.iniciar = 0;
  extra = new Response(JSON.stringify({ error: { code: "billing_extra" } }), { status: 403 });
});

describe("parar uma campanha não depende do extra", () => {
  it("sem o extra, pausar e cancelar passam", async () => {
    expect((await pedir("pausar")).status).toBe(200);
    expect((await pedir("cancelar")).status).toBe(200);
    expect(chamadas).toMatchObject({ pausar: 1, cancelar: 1 });
  });

  it("sem o extra, o que envia continua barrado", async () => {
    expect((await pedir("iniciar")).status).toBe(403);
    expect(chamadas.iniciar).toBe(0);
  });

  it("controle: com o extra, iniciar passa", async () => {
    extra = null;
    expect((await pedir("iniciar")).status).toBe(200);
    expect(chamadas.iniciar).toBe(1);
  });
});
