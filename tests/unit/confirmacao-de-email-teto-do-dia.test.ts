/**
 * Reenvio do e-mail de confirmação com TETO POR DIA — auditoria run-7 (20/12/2026).
 *
 * Só havia a espera de 1 minuto entre envios. Uma conta criada no checkout com o
 * e-mail de OUTRA pessoa mandava até 1.440 e-mails por dia a ela pelo nosso
 * domínio. Agora: no máximo TETO_DE_ENVIOS_POR_DIA por conta, por dia (UTC).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ID = "11111111-2222-4333-8444-555555555555";
const AGORA = Date.parse("2026-12-20T15:00:00.000Z");

let usuario: Record<string, unknown>;
const enviados: unknown[] = [];
const gravados: Array<Record<string, unknown>> = [];

beforeEach(() => {
  enviados.length = 0;
  gravados.length = 0;
  vi.resetModules();
  vi.doMock("@/lib/supabase/admin", () => ({
    createAdminClient: () => ({
      auth: {
        admin: {
          getUserById: async () => ({ data: { user: usuario }, error: null }),
          updateUserById: async (_id: string, patch: { app_metadata: Record<string, unknown> }) => {
            gravados.push(patch.app_metadata);
            usuario = { ...usuario, app_metadata: patch.app_metadata };
            return { data: {}, error: null };
          },
        },
      },
      from: () => ({
        select: () => ({
          eq: () => ({ is: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
        }),
      }),
    }),
  }));
  vi.doMock("@/lib/email/roteador", () => ({
    sendEmail: async (m: unknown) => {
      enviados.push(m);
      return { ok: true };
    },
  }));
  usuario = {
    id: ID,
    email: "vitima@example.test",
    app_metadata: { email_a_confirmar: true },
    user_metadata: {},
  };
});
afterEach(() => {
  vi.doUnmock("@/lib/supabase/admin");
  vi.doUnmock("@/lib/email/roteador");
  vi.resetModules();
});

describe("teto de envios do e-mail de confirmação por dia", () => {
  it("com a espera de 1 minuto respeitada, para no teto do dia e não manda o e-mail", async () => {
    const { enviarLinkDeConfirmacao, TETO_DE_ENVIOS_POR_DIA } = await import("@/lib/auth/confirmacao-de-email");
    for (let i = 0; i < TETO_DE_ENVIOS_POR_DIA; i++) {
      const r = await enviarLinkDeConfirmacao(ID, AGORA + i * 61_000);
      expect(r).toEqual({ ok: true });
    }
    const passou = await enviarLinkDeConfirmacao(ID, AGORA + TETO_DE_ENVIOS_POR_DIA * 61_000);
    expect(passou).toEqual({ ok: false, motivo: "limite_do_dia" });
    expect(enviados).toHaveLength(TETO_DE_ENVIOS_POR_DIA);
  });

  it("no dia seguinte (UTC) o contador recomeça", async () => {
    const { enviarLinkDeConfirmacao, TETO_DE_ENVIOS_POR_DIA } = await import("@/lib/auth/confirmacao-de-email");
    usuario = {
      ...usuario,
      app_metadata: {
        email_a_confirmar: true,
        confirmacao_enviada_em: "2026-12-19T23:00:00.000Z",
        confirmacao_envios_no_dia: { dia: "2026-12-19", n: TETO_DE_ENVIOS_POR_DIA },
      },
    };
    const r = await enviarLinkDeConfirmacao(ID, AGORA);
    expect(r).toEqual({ ok: true });
    expect(gravados.at(-1)?.confirmacao_envios_no_dia).toEqual({ dia: "2026-12-20", n: 1 });
  });

  it("a espera de 1 minuto continua valendo", async () => {
    const { enviarLinkDeConfirmacao } = await import("@/lib/auth/confirmacao-de-email");
    expect(await enviarLinkDeConfirmacao(ID, AGORA)).toEqual({ ok: true });
    expect(await enviarLinkDeConfirmacao(ID, AGORA + 10_000)).toEqual({ ok: false, motivo: "aguarde" });
  });

  it("contador estranho no app_metadata conta como zero, nunca como passe livre acima do teto", async () => {
    const { enviosDeHoje } = await import("@/lib/auth/confirmacao-de-email");
    expect(enviosDeHoje({ confirmacao_envios_no_dia: "x" }, AGORA)).toBe(0);
    expect(enviosDeHoje({ confirmacao_envios_no_dia: { dia: "2026-12-20", n: -3 } }, AGORA)).toBe(0);
    expect(enviosDeHoje({ confirmacao_envios_no_dia: { dia: "2026-12-20", n: 4 } }, AGORA)).toBe(4);
  });
});
