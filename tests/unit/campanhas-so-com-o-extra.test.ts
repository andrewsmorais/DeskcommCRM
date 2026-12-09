// @vitest-environment node
/**
 * Campanhas e prospecção só na empresa com o extra (pedido do dono, 09/12/2026).
 *
 * Ligar o módulo `disparo_em_massa` na instalação entregava as campanhas a
 * TODOS os clientes. A prospecção já exigia o extra "prospeccao"; agora as
 * campanhas exigem o mesmo, nas três portas:
 *
 *   1. o MENU — `modulosDoMenuDaOrganizacao` tira o disparo em massa de quem
 *      não tem o extra (só quando a instalação cobra assinatura);
 *   2. as ROTAS — toda rota de campanha que confere o módulo confere também o
 *      extra, logo depois de autenticar (cerca estrutural abaixo);
 *   3. o ENVIO — a rodada do worker pula a campanha de empresa sem o extra.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { BillingReadResult } from "@/lib/billing";
import { modulosDoMenuDaOrganizacao } from "@/lib/instalacao/disparo-em-massa";

const RAIZ = path.resolve(__dirname, "../..");
const COBRA = { EXIGIR_ASSINATURA: "true" };

const leitura = (extras: string[] | null): BillingReadResult =>
  ({ ok: true, billing: extras === null ? null : { extras } }) as unknown as BillingReadResult;

describe("menu: o disparo em massa só aparece para quem tem o extra", () => {
  const modulos = ["disparo_em_massa", "propostas"] as const;

  it("com o extra, mantém", () => {
    expect(modulosDoMenuDaOrganizacao(modulos, leitura(["prospeccao"]), COBRA)).toContain("disparo_em_massa");
  });

  it("sem o extra (ou sem plano), tira — e só ele", () => {
    expect(modulosDoMenuDaOrganizacao(modulos, leitura([]), COBRA)).toEqual(["propostas"]);
    expect(modulosDoMenuDaOrganizacao(modulos, leitura(null), COBRA)).toEqual(["propostas"]);
  });

  it("instalação que não cobra assinatura: o módulo basta, como antes", () => {
    expect(modulosDoMenuDaOrganizacao(modulos, leitura([]), {})).toContain("disparo_em_massa");
  });

  it("leitura do plano indisponível não esconde (as rotas e a tela continuam conferindo)", () => {
    const falhou = { ok: false } as unknown as BillingReadResult;
    expect(modulosDoMenuDaOrganizacao(modulos, falhou, COBRA)).toContain("disparo_em_massa");
  });
});

describe("rotas: toda rota de campanha confere o extra depois de autenticar", () => {
  const base = path.join(RAIZ, "app/api/v1");
  const todas = readdirSync(base, { recursive: true, encoding: "utf8" })
    .filter((f) => /^campaign[^/]*\//.test(f) && f.endsWith("route.ts"))
    .map((f) => `app/api/v1/${f}`);
  const arquivos = todas.filter((f) =>
    readFileSync(path.join(RAIZ, f), "utf8").includes("seDisparoEmMassaDesligado"),
  );

  it("acha as rotas de campanha", () => {
    expect(arquivos.length).toBeGreaterThanOrEqual(10);
  });

  it.each(arquivos)("%s", (arquivo) => {
    const texto = readFileSync(path.join(RAIZ, arquivo), "utf8");
    const autenticacoes = texto.match(/if \(!authz\.ok\) return authz\.response;/g)?.length ?? 0;
    const guardas =
      texto.match(/if \(!authz\.ok\) return authz\.response;\n(?:\s*\/\/.*\n)*\s*const semOExtra = await exigirExtra\(authz\.org\.orgId, "prospeccao"/g)
        ?.length ?? 0;
    expect(autenticacoes).toBeGreaterThan(0);
    expect(guardas).toBe(autenticacoes);
  });
});

describe("envio: a rodada do worker pula empresa sem o extra", () => {
  it("lib/campanhas/rodada.ts confere o extra antes do laço de envio", () => {
    const texto = readFileSync(path.join(RAIZ, "lib/campanhas/rodada.ts"), "utf8");
    const confere = texto.indexOf('extraForaDaOrganizacao(org, "prospeccao")');
    const laco = texto.indexOf("for (const campanha of emExecucao)");
    expect(confere).toBeGreaterThan(0);
    expect(laco).toBeGreaterThan(confere);
    expect(texto).toMatch(/if \(semOExtra\.has\(campanha\.organization_id\)\)/);
  });
});
