/**
 * A VOLTA DO GOOGLE REIVINDICA A CONTA CRIADA PELO CHECKOUT — e antes do TOTP.
 *
 * Auditoria de 14/12/2026 (run-4): o checkout é anônimo e escolhe a senha.
 * Quem fez o checkout com o e-mail de outra pessoa podia deixar de pé a
 * senha, sessões, tokens de API e um TOTP. O revisor independente mostrou
 * que conferir só no link de confirmação não basta: o link pode ser aberto
 * ANTES de o Google ser ligado (até por um leitor automático de e-mail). Por
 * isso a reivindicação roda na volta do Google, e roda ANTES da checagem de
 * segundo fator — senão um TOTP cadastrado por quem fez o checkout trancaria
 * o dono do e-mail do lado de fora.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const FONTE = readFileSync("app/auth/callback/route.ts", "utf8");

describe("/auth/callback reivindica a conta do checkout", () => {
  it("pergunta e reivindica logo depois da troca do code, antes do segundo fator", () => {
    const troca = FONTE.indexOf("exchangeCodeForSession(code)");
    const pergunta = FONTE.indexOf("contaDoCheckoutAReivindicar(usuario)");
    const reivindica = FONTE.indexOf("reivindicarContaDoCheckout(usuario.id");
    const fatores = FONTE.indexOf("mfa.listFactors()");
    expect(troca).toBeGreaterThan(0);
    expect(pergunta).toBeGreaterThan(troca);
    expect(reivindica).toBeGreaterThan(pergunta);
    expect(fatores, "a checagem de TOTP veio antes da reivindicação").toBeGreaterThan(reivindica);
  });

  it("preserva a sessão que acabou de nascer e falha fechada", () => {
    const bloco = FONTE.slice(
      FONTE.indexOf("contaDoCheckoutAReivindicar(usuario)"),
      FONTE.indexOf("mfa.listFactors()"),
    );
    expect(bloco).toMatch(/manterSessao:\s*sessaoDoJwt\(data\.session\?\.access_token\)/);
    expect(bloco).toMatch(/if \(!reivindicada\)[\s\S]*signOut\(\)[\s\S]*redirectTo\("\/login\?error=entrada_com_google"\)/);
    expect(bloco).toMatch(/auth\.conta_do_checkout_reivindicada/);
  });
});
