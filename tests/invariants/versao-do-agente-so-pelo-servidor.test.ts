/**
 * 0593 (auditoria run-5, 16/12/2026): pela REST, o papel do navegador só LÊ o
 * agente e a versão do agente. Quem escolhe provedor, modelo e limites é a
 * plataforma (`travarConfigTecnica`, rotas do servidor com service role).
 *
 * Mede no banco com o baseline aplicado e o default ACL do Supabase reproduzido
 * pelo prelude de scripts/test-db.sh — o mesmo universo do cliente.
 */
import { describe, expect, it } from "vitest";

import { sql } from "./psql-transporte";

const TABELAS = ["ai_agent_versions", "ai_agents"] as const;

function pode(papel: string, tabela: string, privilegio: string): boolean {
  return (
    sql(`select has_table_privilege('${papel}', 'public.${tabela}', '${privilegio}');`).trim() === "t"
  );
}

describe("0593 — agente e versão só se escrevem pelo servidor", () => {
  for (const tabela of TABELAS) {
    for (const papel of ["anon", "authenticated"]) {
      it(`${papel} não grava em ${tabela} (INSERT, UPDATE, DELETE, TRUNCATE)`, () => {
        for (const privilegio of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"]) {
          expect(pode(papel, tabela, privilegio), `${papel} ${privilegio} ${tabela}`).toBe(false);
        }
      });
    }
    it(`authenticated continua LENDO ${tabela} (o editor de agentes depende disso)`, () => {
      expect(pode("authenticated", tabela, "SELECT")).toBe(true);
    });
    it(`service_role continua gravando ${tabela}`, () => {
      expect(pode("service_role", tabela, "INSERT")).toBe(true);
      expect(pode("service_role", tabela, "UPDATE")).toBe(true);
    });
  }
});
