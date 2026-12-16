/**
 * A chave `dskp_` do assistente do dono vale só enquanto quem a criou continua
 * dono da plataforma COM escopo `full` (auditoria de 15/12/2026).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

let escopoDoDono: "full" | "support_readonly" | null = "full";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(tabela: string) {
      const filtros: Record<string, unknown> = {};
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.is = () => b;
      b.update = () => b;
      b.eq = (coluna: string, valor: unknown) => {
        filtros[coluna] = valor;
        return b;
      };
      b.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve({ data: null, error: null }).then(ok, falha);
      b.maybeSingle = async () => {
        if (tabela === "platform_read_tokens") return { data: { id: "chave-1", created_by: "dono-1" }, error: null };
        // platform_admins: a linha existe com o escopo do teste; o filtro decide.
        if (escopoDoDono === null) return { data: null, error: null };
        if (filtros.scope !== undefined && filtros.scope !== escopoDoDono) return { data: null, error: null };
        return { data: { user_id: "dono-1" }, error: null };
      };
      return b;
    },
  }),
}));

import { gerarChave, validarChaveDeLeitura } from "./chave-de-leitura";

const cabecalho = () => `Bearer ${gerarChave().texto}`;

beforeEach(() => {
  escopoDoDono = "full";
});

describe("validarChaveDeLeitura", () => {
  it("vale com dono de escopo full", async () => {
    expect(await validarChaveDeLeitura(cabecalho())).toEqual({
      ok: true,
      chave: { id: "chave-1", criadaPor: "dono-1" },
    });
  });

  it("para na hora quando o dono é rebaixado para support_readonly", async () => {
    escopoDoDono = "support_readonly";
    expect(await validarChaveDeLeitura(cabecalho())).toEqual({ ok: false, motivo: "dono_removido" });
  });

  it("para quando o dono sai da plataforma", async () => {
    escopoDoDono = null;
    expect(await validarChaveDeLeitura(cabecalho())).toEqual({ ok: false, motivo: "dono_removido" });
  });

  it("chave de organização (dsk_) não abre esta porta", async () => {
    expect(await validarChaveDeLeitura(`Bearer dsk_${"a".repeat(43)}`)).toEqual({
      ok: false,
      motivo: "chave_invalida",
    });
  });
});
