import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as PainelDoDono from "./painel-do-dono";

const auditados: Array<Record<string, unknown>> = [];
let permitido = true;

vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async (e: Record<string, unknown>) => {
    auditados.push(e);
  }),
}));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: permitido, count: 1, limit: 60, window_sec: 60 })),
}));
vi.mock("@/lib/admin/painel-do-dono", async (original) => {
  const real = await original<typeof PainelDoDono>();
  return {
    ...real,
    buscarPessoas: vi.fn(async () => ({
      ok: true,
      dados: {
        total: 1,
        resultados: [
          {
            organization_id: "11111111-1111-4111-8111-111111111111",
            empresa: "Sorriso",
            razao_social: "Sorriso LTDA",
            documento: "123.456.789-09",
            entrou_em: "2026-12-01T00:00:00Z",
            plano: "impulso",
            situacao: "pagando",
            nome: "Ana",
            email: "ana@x.com",
            telefone: "62988771234",
            onde: ["documento"],
          },
        ],
      },
    })),
  };
});

import { chaveDoCabecalho } from "./chave-de-leitura";
import { criarMcpDoDono, FERRAMENTAS_DO_DONO } from "./mcp-do-dono";

async function conectar() {
  const server = criarMcpDoDono({ id: "chave-1", criadaPor: "dono-1" }, "req-1");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "teste", version: "1" });
  await client.connect(b);
  return client;
}

beforeEach(() => {
  auditados.length = 0;
  permitido = true;
});

describe("MCP do assistente do dono", () => {
  it("expõe exatamente a lista fechada de leitura — nenhuma ferramenta que escreve", async () => {
    const client = await conectar();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...FERRAMENTAS_DO_DONO].sort());
    for (const t of tools) {
      expect(t.name).not.toMatch(/enviar|send|reembols|refund|cancel|apagar|delete|criar|create|update|alterar|pagar/i);
      expect(t.description).toMatch(/Só leitura/);
    }
  });

  it("busca: CPF mascarado na resposta e o termo fora da auditoria", async () => {
    const client = await conectar();
    const r = await client.callTool({ name: "buscar_pessoa", arguments: { termo: "123.456.789-09" } });
    const texto = (r.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(texto).toContain("***.456.789-**");
    expect(texto).not.toContain("123.456.789-09");
    expect(auditados).toHaveLength(1);
    expect(auditados[0]).toMatchObject({
      action: "platform_admin.leitura_pelo_assistente",
      actorUserId: "dono-1",
      metadata: { ferramenta: "buscar_pessoa", chave_id: "chave-1", tipo_do_termo: "documento", resultados: 1 },
    });
    expect(JSON.stringify(auditados[0])).not.toContain("456.789");
  });

  it("termo curto é recusado sem consultar", async () => {
    const client = await conectar();
    const r = await client.callTool({ name: "buscar_pessoa", arguments: { termo: "ab" } });
    expect(r.isError).toBe(true);
  });

  it("acima do teto, recusa e registra a recusa", async () => {
    permitido = false;
    const client = await conectar();
    const r = await client.callTool({ name: "buscar_pessoa", arguments: { termo: "Sorriso" } });
    expect(r.isError).toBe(true);
    expect(auditados[0]).toMatchObject({ metadata: { recusa: "teto_por_minuto" } });
  });
});

describe("chave no cabeçalho", () => {
  const chave = `dskp_${"a".repeat(43)}`;
  it("aceita só Bearer dskp_ com o tamanho certo", () => {
    expect(chaveDoCabecalho(`Bearer ${chave}`)).toBe(chave);
    expect(chaveDoCabecalho(`bearer ${chave}`)).toBe(chave);
    expect(chaveDoCabecalho(null)).toBeNull();
    expect(chaveDoCabecalho(chave)).toBeNull();
    // chave de ORGANIZAÇÃO não abre a porta da plataforma
    expect(chaveDoCabecalho(`Bearer dsk_${"a".repeat(43)}`)).toBeNull();
    expect(chaveDoCabecalho(`Bearer ${chave}x`)).toBeNull();
  });
});
