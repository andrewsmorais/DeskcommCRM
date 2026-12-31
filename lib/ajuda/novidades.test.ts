import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { arquivoDeNovidades, novidadesDoChangelog } from "./novidades";

const raiz = path.resolve(__dirname, "../..");
const changelog = fs.readFileSync(path.join(raiz, "CHANGELOG.md"), "utf8");

describe("novidades para o assistente de ajuda", () => {
  it("o arquivo gerado acompanha o CHANGELOG", () => {
    // Se reprovar: npx tsx scripts/cortar-release.ts --novidades
    expect(fs.readFileSync(path.join(raiz, "lib/ajuda/novidades.gerado.ts"), "utf8")).toBe(arquivoDeNovidades(changelog));
  });

  it("traz recurso do cliente e deixa de fora correção, versão antiga e o que é só do dono", () => {
    const t = novidadesDoChangelog(
      "## [Não lançado]\n\n## [2.1.0] — x\n### Adicionado\n- **Menu** novo\n  em duas linhas\n- **Métricas** No painel do dono\n### Corrigido\n- **Falha** de segurança\n## [1.9.0] — x\n### Adicionado\n- **Velho** a\n",
    );
    expect(t).toBe("Versão 2.1.0:\n- Menu novo em duas linhas");
    expect(novidadesDoChangelog(changelog)).toContain("InfinitePay");
  });
});
