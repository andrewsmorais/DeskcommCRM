import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let linha: Record<string, unknown> | null = null;
let segredo: string | null = "segredo-do-app-0123456789";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: linha, error: null }) }),
      }),
    }),
  }),
}));
vi.mock("./app", () => ({
  appDaMeta: async () => ({ appSecret: segredo, verifyToken: "vt" }),
}));

import {
  configuracaoDoCadastroFacil,
  registrarNumeroNaNuvem,
  trocarCodigoPorToken,
} from "./cadastro-facil";

const fetchMock = vi.fn();

beforeEach(() => {
  linha = null;
  segredo = "segredo-do-app-0123456789";
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("configuração do cadastro fácil", () => {
  it("sem os dois IDs, o botão não aparece", async () => {
    expect(await configuracaoDoCadastroFacil({})).toBeNull();
    expect(await configuracaoDoCadastroFacil({ META_APP_ID: "123456789" })).toBeNull();
  });

  it("com os dois IDs no .env e a chave secreta, aparece", async () => {
    const c = await configuracaoDoCadastroFacil({
      META_APP_ID: "123456789",
      META_EMBEDDED_SIGNUP_CONFIG_ID: "987654321",
    });
    expect(c).toMatchObject({ appId: "123456789", configId: "987654321" });
  });

  it("o banco vence o .env", async () => {
    linha = { app_id: "111111111", embedded_signup_config_id: "222222222" };
    const c = await configuracaoDoCadastroFacil({
      META_APP_ID: "123456789",
      META_EMBEDDED_SIGNUP_CONFIG_ID: "987654321",
    });
    expect(c).toMatchObject({ appId: "111111111", configId: "222222222" });
  });

  it("sem a chave secreta não aparece: a troca do código não fecharia", async () => {
    segredo = null;
    linha = { app_id: "111111111", embedded_signup_config_id: "222222222" };
    expect(await configuracaoDoCadastroFacil({})).toBeNull();
  });

  it("ID que não é número é recusado", async () => {
    linha = { app_id: "abc<script>", embedded_signup_config_id: "222222222" };
    expect(await configuracaoDoCadastroFacil({})).toBeNull();
  });
});

describe("troca do código por token", () => {
  const config = { appId: "111111111", configId: "222222222", versao: "v22.0" };

  it("manda a chave secreta no CORPO, nunca na URL", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ access_token: "EAAtoken" }), { status: 200 }),
    );
    const r = await trocarCodigoPorToken(config, "codigo-de-uso-unico");
    expect(r).toEqual({ ok: true, token: "EAAtoken" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/oauth\/access_token$/);
    expect(url).not.toContain("segredo");
    expect(init.method).toBe("POST");
    expect(String(init.body)).toContain("client_secret=segredo-do-app-0123456789");
    expect(String(init.body)).toContain("code=codigo-de-uso-unico");
  });

  it("recusa da Meta vira motivo, sem token", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "code expired" } }), { status: 400 }),
    );
    expect(await trocarCodigoPorToken(config, "codigo-velho-123")).toEqual({
      ok: false,
      motivo: "code expired",
    });
  });
});

describe("registro do número", () => {
  it("número que já está na nuvem não é registrado de novo (o PIN dele fica)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ platform_type: "CLOUD_API" }), { status: 200 }),
    );
    expect(
      await registrarNumeroNaNuvem({
        phoneNumberId: "1234567",
        token: "t",
        versao: "v22.0",
        requestId: "r",
      }),
    ).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("recusa do registro não derruba nada", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ platform_type: "NOT_APPLICABLE" }), { status: 200 }),
    );
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "already registered" } }), { status: 400 }),
    );
    expect(
      await registrarNumeroNaNuvem({
        phoneNumberId: "1234567",
        token: "t",
        versao: "v22.0",
        requestId: "r",
      }),
    ).toBe(false);
  });

  it("número novo é registrado, com um PIN de seis dígitos", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ platform_type: "NOT_APPLICABLE" }), { status: 200 }),
    );
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
    expect(
      await registrarNumeroNaNuvem({
        phoneNumberId: "1234567",
        token: "t",
        versao: "v22.0",
        requestId: "r",
      }),
    ).toBe(true);
    const corpo = JSON.parse(
      String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body),
    ) as {
      pin: string;
    };
    expect(corpo.pin).toMatch(/^\d{6}$/);
  });
});
