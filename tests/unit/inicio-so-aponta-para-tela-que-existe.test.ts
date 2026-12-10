import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Todo link da tela Início leva a uma tela que EXISTE.
 *
 * Nasceu de um defeito real: o botão "Ver o funil" apontava para
 * `/app/pipelines`, que não tem página — só `/app/pipelines/[id]`. O dono
 * clicaria e cairia num 404; o CI só viu porque a pré-carga do link sujou o
 * console de outra tela. Funis é `/app/kanban` (o "Funis" do menu).
 */
const PASTA = join(process.cwd(), "app/app/inicio");

function arquivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? arquivos(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

describe("os links da tela Início", () => {
  const hrefs = arquivos(PASTA).flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/href="(\/app\/[^"?#]*)"/g)].map((m) => m[1]!),
  );

  it("existem (controle: a varredura achou os botões)", () => {
    expect(hrefs.length).toBeGreaterThanOrEqual(3);
  });

  it.each([...new Set(hrefs)])("%s tem página", (href) => {
    expect(existsSync(join(process.cwd(), "app", href, "page.tsx")), `${href} não tem page.tsx`).toBe(true);
  });
});
