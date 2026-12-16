import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { comandoDoHermes } from "./comando-do-hermes";

/**
 * O comando de /admin/assistente RODA DE VERDADE aqui: bash + python3 num HOME
 * descartável, com a chave entrando pelo stdin — inclusive com o lixo que o
 * terminal do navegador põe ao colar (`ESC[200~ … ESC[201~`), medido com o dono.
 */

const ENDERECO = "https://crm.exemplo.com/api/plataforma/mcp";
const CHAVE = `dskp_${"A".repeat(20)}${"b".repeat(20)}_-9`;

function rodar(entrada: string, configAntes?: string) {
  const home = mkdtempSync(join(tmpdir(), "hermes-"));
  mkdirSync(join(home, ".hermes"));
  if (configAntes !== undefined) writeFileSync(join(home, ".hermes", "config.yaml"), configAntes);
  const saida = execFileSync("bash", ["-c", comandoDoHermes(ENDERECO)], {
    input: entrada,
    env: { ...process.env, HOME: home },
    encoding: "utf8",
  });
  const arquivo = join(home, ".hermes", "config.yaml");
  return { saida, home, config: existsSync(arquivo) ? readFileSync(arquivo, "utf8") : null };
}

describe("comando que liga o Hermes à porta de leitura", () => {
  it("a chave de exemplo tem o tamanho real (dskp_ + 43)", () => {
    expect(CHAVE).toHaveLength(48);
  });

  it("cria o bloco num config sem mcp_servers, mantendo o resto", () => {
    const r = rodar(`${CHAVE}\n`, "model:\n  provider: openrouter\n");
    expect(r.saida).toContain("ligado");
    expect(r.config).toBe(
      "model:\n  provider: openrouter\n" +
        "mcp_servers:\n" +
        "  chataionline:\n" +
        `    url: "${ENDERECO}"\n` +
        "    headers:\n" +
        `      Authorization: "Bearer ${CHAVE}"\n`,
    );
  });

  it("tira o lixo de colar do terminal do navegador", () => {
    const r = rodar(`\x1b[200~${CHAVE}\x1b[201~\n`, "");
    expect(r.saida).toContain("ligado");
    expect(r.config).toContain(`Authorization: "Bearer ${CHAVE}"`);
  });

  it("troca `mcp_servers: {}` em vez de criar uma segunda chave", () => {
    const r = rodar(`${CHAVE}\n`, "mcp_servers: {}\nagent:\n  x: 1\n");
    expect(r.config?.match(/^mcp_servers:/gm)).toHaveLength(1);
    expect(r.config).toContain("mcp_servers:\n  chataionline:\n");
    expect(r.config).toContain("agent:\n  x: 1\n");
  });

  it("convive com outro servidor e, rodado duas vezes, deixa um bloco só (com a chave nova)", () => {
    const antes = 'mcp_servers:\n  outro:\n    url: "https://x"\n';
    const primeira = rodar(`${CHAVE}\n`, antes);
    const novaChave = CHAVE.replace("AAAA", "ZZZZ");
    const home = primeira.home;
    const saida = execFileSync("bash", ["-c", comandoDoHermes(ENDERECO)], {
      input: `${novaChave}\n`,
      env: { ...process.env, HOME: home },
      encoding: "utf8",
    });
    const config = readFileSync(join(home, ".hermes", "config.yaml"), "utf8");
    expect(saida).toContain("ligado");
    expect(config.match(/^  chataionline:/gm)).toHaveLength(1);
    expect(config).toContain(`Bearer ${novaChave}`);
    expect(config).not.toContain(`Bearer ${CHAVE}`);
    expect(config).toContain('  outro:\n    url: "https://x"\n');
  });

  it("chave com formato errado não grava nada", () => {
    const r = rodar("dsk_chave_de_organizacao_errada\n", "model: x\n");
    expect(r.saida).toContain("formato errado");
    expect(r.config).toBe("model: x\n");
  });

  it("a chave nunca é ecoada na saída", () => {
    const r = rodar(`${CHAVE}\n`, "");
    expect(r.saida).not.toContain(CHAVE);
  });
});
