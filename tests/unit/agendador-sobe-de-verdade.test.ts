/**
 * O AGENDADOR SOBE DE VERDADE — o `entrypoint.sh` é EXECUTADO, não só lido.
 *
 * Em 19/11/2026 um comentário dentro da lista `CRONS="…"` ganhou aspas duplas
 * (`o e-mail de "plano reduzido"`). A lista é uma string do shell entre aspas
 * duplas, então a aspa do comentário FECHOU a string no meio: o resto virou
 * comando, o `set -eu` derrubou o script e o contêiner do agendador morreu no
 * boot — em toda VPS atualizada, nenhum cron rodaria (follow-up, campanha,
 * avisos, retenção). Os testes que liam o arquivo como TEXTO continuaram verdes;
 * quem pegou foi o CI de imagens, em 01/12/2026 ("o scheduler MORREU durante o
 * boot").
 *
 * Aqui o script roda com o `crond` trocado por um `echo` e o crontab num
 * arquivo temporário: ele tem de sair 0 e gravar uma linha por rota da lista.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ENTRYPOINT = join(process.cwd(), "docker", "scheduler", "entrypoint.sh");

function blocoCrons(texto: string): string {
  const m = /^CRONS="\n([\s\S]*?)^"$/m.exec(texto);
  return m?.[1] ?? "";
}

function rodar(texto: string): { codigo: number; crontab: string } {
  const pasta = mkdtempSync(join(tmpdir(), "agendador-"));
  const script = join(pasta, "entrypoint.sh");
  const crontab = join(pasta, "crontab");
  writeFileSync(script, texto.replace(/^exec crond.*$/m, 'echo "crond subiria"'));
  try {
    execFileSync("sh", [script], {
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        INTERNAL_SECRET: "segredo-de-teste",
        CRONTAB_PATH: crontab,
        NODE_ENV: "test",
      },
      stdio: "pipe",
    });
    return { codigo: 0, crontab: readFileSync(crontab, "utf8") };
  } catch (e) {
    return { codigo: (e as { status?: number }).status ?? -1, crontab: "" };
  }
}

describe("docker/scheduler/entrypoint.sh sobe e grava o crontab inteiro", () => {
  const texto = readFileSync(ENTRYPOINT, "utf8");
  const rotas = blocoCrons(texto)
    .split("\n")
    .filter((l) => l.trim() && !l.trimStart().startsWith("#") && l.includes("|"));

  it("o instrumento acha a lista (guarda de vacuidade)", () => {
    expect(rotas.length).toBeGreaterThan(30);
  });

  it("o script termina bem e grava uma linha de curl por rota da lista", () => {
    const { codigo, crontab } = rodar(texto);
    expect(codigo).toBe(0);
    expect(crontab.split("\n").filter((l) => l.includes(" curl ")).length).toBe(rotas.length);
  });

  it("nenhum caractere especial do shell dentro da lista (nem em comentário)", () => {
    const perigosas = blocoCrons(texto)
      .split("\n")
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => /["`$\\]/.test(l))
      .map(({ l, i }) => `linha ${i + 1} da lista: ${l.trim()}`);
    expect(perigosas, "aspas duplas, crase, $ ou \\ fecham ou expandem a string CRONS do shell").toEqual([]);
  });

  it("controle negativo: a aspa de 19/11 derruba o script", () => {
    const sabotado = texto.replace(
      /^(CRONS="\n)/m,
      '$1# o e-mail de "plano reduzido" sai\n',
    );
    expect(rodar(sabotado).codigo).not.toBe(0);
  });
});
