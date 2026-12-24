import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  chave: "sk-teste" as string | null,
  reserva: { usadas: 1 } as { usadas: number } | null | Error,
  texto: "- Nome: Barbearia do Zé\n- Atende de terça a sábado",
  suporteNega: false,
  gerar: vi.fn(),
}));

vi.mock("@/lib/impersonate/support", () => ({
  requireSupportWrite: async () => (h.suporteNega ? new Response("{}", { status: 403 }) : null),
}));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: "u1", idioma: "pt-BR" },
    org: { orgId: "org1" },
  }),
}));
vi.mock("@/lib/ai/runtime/agent", () => ({
  chaveDePlataforma: () => h.chave,
  buildModel: () => "modelo",
}));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: async () => ({ allowed: true, limit: 3, count: 1 }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("ai", () => ({ generateText: (...a: unknown[]) => h.gerar(...a) }));
vi.mock("@/lib/atendimento/texto-com-ia", async (orig) => {
  const real = await orig<typeof import("@/lib/atendimento/texto-com-ia")>();
  return {
    ...real,
    criarRegistroDoTexto: () => ({
      usadasNasUltimas24h: async () => 2,
      reservar: async () => {
        if (h.reserva instanceof Error) throw h.reserva;
        return h.reserva;
      },
    }),
  };
});

import { GET, POST } from "./route";

const pedir = (corpo: unknown) =>
  POST(
    new Request("http://x/api/v1/atendimento/texto-com-ia", {
      method: "POST",
      body: JSON.stringify(corpo),
    }),
  );
const valido = { pacote_id: "barbearia", descricao: "Barbearia do Zé, Centro, terça a sábado." };

beforeEach(() => {
  h.chave = "sk-teste";
  h.reserva = { usadas: 1 };
  h.suporteNega = false;
  h.gerar.mockReset();
  h.gerar.mockImplementation(async () => ({ text: h.texto }));
});

describe("POST /api/v1/atendimento/texto-com-ia", () => {
  it("devolve as instruções do ramo + a seção gerada, e quantas restam", async () => {
    const res = await pedir(valido);
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.restantes).toBe(4);
    expect(data.instrucoes).toContain("Você NUNCA:");
    expect(data.instrucoes).toContain("Sobre a empresa");
    expect(data.instrucoes).toContain("- Nome: Barbearia do Zé");
    const opcoes = h.gerar.mock.calls[0]![0] as { maxOutputTokens: number; prompt: string };
    expect(opcoes.maxOutputTokens).toBeLessThanOrEqual(600);
    expect(opcoes.prompt).toContain(valido.descricao);
  });

  it("sem chave da plataforma: 503 sem nomear provedor, e nenhuma chamada paga", async () => {
    h.chave = null;
    const res = await pedir(valido);
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(/openai|anthropic|gpt|chave/i);
    expect(h.gerar).not.toHaveBeenCalled();
  });

  it("limite do dia: 429 e nenhuma chamada paga", async () => {
    h.reserva = null;
    const res = await pedir(valido);
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe("limite_diario");
    expect(h.gerar).not.toHaveBeenCalled();
  });

  it("vaga não registrada: 503 e nenhuma chamada paga", async () => {
    h.reserva = new Error("banco fora");
    const res = await pedir(valido);
    expect(res.status).toBe(503);
    expect(h.gerar).not.toHaveBeenCalled();
  });

  it("IA devolve nada aproveitável: 502 com quantas restam", async () => {
    h.gerar.mockImplementation(async () => ({ text: "# nada" }));
    const res = await pedir(valido);
    expect(res.status).toBe(502);
    expect((await res.json()).error.details.restantes).toBe(4);
  });

  it("corpo inválido ou campo a mais: 400 sem chamar nada", async () => {
    expect((await pedir({ pacote_id: "barbearia", descricao: "curto" })).status).toBe(400);
    expect((await pedir({ ...valido, organization_id: "outra" })).status).toBe(400);
    expect(h.gerar).not.toHaveBeenCalled();
  });

  it("sessão de suporte só leitura: recusa antes de tudo", async () => {
    h.suporteNega = true;
    expect((await pedir(valido)).status).toBe(403);
    expect(h.gerar).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/atendimento/texto-com-ia", () => {
  it("diz se está disponível e quantas restam", async () => {
    const { data } = await (await GET()).json();
    expect(data).toEqual({ disponivel: true, restantes: 3, limite: 5 });
  });
});
