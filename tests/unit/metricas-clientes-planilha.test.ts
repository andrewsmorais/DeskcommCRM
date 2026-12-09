// @vitest-environment node
/**
 * Planilha de clientes das Métricas do painel do dono (pedido de 09/12/2026).
 *
 * Leva nome, e-mail e telefone — dado pessoal. O que este arquivo guarda:
 *   1. quem não é super-admin leva 403 e a função do banco nem é chamada;
 *   2. os filtros da tela chegam ao banco (período, plano, situação);
 *   3. o CSV abre no Excel em português (BOM + ";") e um nome de empresa que
 *      começa com "=" não vira fórmula;
 *   4. todo download fica na auditoria com os filtros e a contagem — nunca os
 *      contatos.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const chamadas: Array<{ nome: string; args: Record<string, unknown> }> = [];
const auditorias: Array<Record<string, unknown>> = [];
let ehAdmin = true;

vi.mock("@/lib/auth/requirePlatformAdmin", () => ({
  requirePlatformAdmin: async () => {
    if (!ehAdmin) throw new Error("forbidden");
    return { user: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" } };
  },
}));
vi.mock("@/lib/audit", () => ({
  audit: async (e: Record<string, unknown>) => {
    auditorias.push(e);
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (nome: string, args: Record<string, unknown>) => {
      chamadas.push({ nome, args });
      return {
        data: {
          resumo_atual: {},
          no_periodo: {},
          por_plano: [],
          clientes_total: 1,
          clientes: [
            {
              organization_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
              empresa: '=HYPERLINK("http://x")',
              nome: "Maria",
              email: "maria@exemplo.com",
              telefone: "11999990000",
              plano: "impulso",
              situacao: "cancelado",
              mensal_cents: 14990,
              entrou_em: "2026-11-01T10:00:00Z",
              cancelou_em: "2026-12-01T10:00:00Z",
              reembolsado_em: null,
              ia_usd_cents: 250,
            },
          ],
        },
        error: null,
      };
    },
  }),
}));

const { GET } = await import("@/app/api/v1/admin/metricas/clientes/route");

const pedir = (q: string) =>
  GET(
    Object.assign(new Request(`http://localhost/api/v1/admin/metricas/clientes?${q}`), {
      nextUrl: new URL(`http://localhost/api/v1/admin/metricas/clientes?${q}`),
    }) as never,
  );

beforeEach(() => {
  chamadas.length = 0;
  auditorias.length = 0;
  ehAdmin = true;
});

describe("GET /api/v1/admin/metricas/clientes", () => {
  it("recusa quem não é super-admin, sem consultar o banco", async () => {
    ehAdmin = false;
    const res = await pedir("situacao=cancelado");
    expect(res.status).toBe(403);
    expect(chamadas).toHaveLength(0);
    expect(auditorias).toHaveLength(0);
  });

  it("leva os filtros da tela ao banco", async () => {
    await pedir("dias=90&plano=impulso&situacao=cancelado");
    expect(chamadas[0]?.nome).toBe("fn_admin_metricas_clientes");
    expect(chamadas[0]?.args).toMatchObject({
      p_plano: "impulso",
      p_situacao: "cancelado",
      p_incluir_teste: false,
      p_limite: 5000,
    });
    const desde = Date.parse(chamadas[0]!.args.p_desde as string);
    expect(Math.round((Date.now() - desde) / 86_400_000)).toBe(90);
  });

  it("ignora situação inventada em vez de repassá-la ao banco", async () => {
    await pedir("situacao=drop table");
    expect(chamadas[0]?.args.p_situacao).toBeNull();
  });

  it("devolve CSV para o Excel em português, sem fórmula no nome da empresa", async () => {
    const res = await pedir("situacao=cancelado");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="clientes-cancelado-/);
    // `res.text()` engole o BOM ao decodificar; os bytes mostram que ele está lá.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const texto = new TextDecoder("utf-8", { ignoreBOM: false }).decode(bytes);
    const [cabecalho, linha] = texto.split("\r\n");
    expect(cabecalho).toContain('"E-mail";"Telefone"');
    expect(linha).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(linha).toContain('"maria@exemplo.com";"11999990000";"Impulso";"Cancelado";"149,90"');
  });

  it("audita o download com os filtros e a contagem, sem os contatos", async () => {
    await pedir("dias=30&situacao=cancelado");
    expect(auditorias).toHaveLength(1);
    expect(auditorias[0]).toMatchObject({
      action: "platform_admin.clientes_exportados",
      metadata: { dias: 30, plano: null, situacao: "cancelado", linhas: 1 },
    });
    expect(JSON.stringify(auditorias[0])).not.toContain("maria@exemplo.com");
  });
});
