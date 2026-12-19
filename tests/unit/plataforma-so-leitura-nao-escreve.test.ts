/**
 * Auditoria run-6 (C5, C6, C7): uma linha `support_readonly` em
 * `platform_admins` é SÓ LEITURA por definição (`fn_start_support`,
 * `escritaDeAdminOuRecusa`, `fn_support_write_allowed`). Os portões de escrita
 * do app não podem tratá-la como dono da plataforma.
 *
 * Cerca estrutural, de propósito: a flag `is_platform_admin` é lida por dezenas
 * de portões (ações de configuração da organização, `requireRole` com
 * `allowPlatformAdmin`, `podeEditarConfigTecnica`), e a correção mora num ponto
 * só — onde ela nasce. Se alguém voltar a derivá-la só da existência da linha,
 * todos reabrem juntos.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const raiz = path.resolve(__dirname, "../..");
const ler = (p: string) => readFileSync(path.join(raiz, p), "utf8");

describe("plataforma só leitura não escreve", () => {
  it("loadAuthUser só liga is_platform_admin para escopo full", () => {
    const fonte = ler("lib/auth/server.ts");
    expect(fonte).toMatch(/from\("platform_admins"\)\s*\.select\("user_id, scope, revoked_at"\)/);
    expect(fonte).toMatch(/is_platform_admin:\s*!!paRow\s*&&\s*\(paRow as \{ scope\?: string \| null \}\)\.scope === "full"/);
    expect(fonte).not.toMatch(/is_platform_admin:\s*!!paRow,/);
  });

  it("toda escrita de configuração da instalação usa o portão de escrita", () => {
    const escritas = [
      "app/actions/settings/updateGoogleOAuth.ts",
      "app/actions/settings/updateMetaApp.ts",
      "app/actions/settings/updateBranding.ts",
      "app/actions/settings/updateSignupMode.ts",
      "app/actions/settings/updateComportamento.ts",
      "app/actions/settings/updateDestinosInternos.ts",
      "app/actions/settings/updateModuloDaInstalacao.ts",
      "app/actions/admin/salvarConfiguracaoDaInstalacao.ts",
      "app/actions/admin/salvarCustoDaPlataforma.ts",
      "app/actions/registration/decide.ts",
      "app/api/v1/admin/tenants/[id]/suspend/route.ts",
      "app/api/v1/admin/tenants/[id]/reactivate/route.ts",
      "app/api/v1/admin/incidents/[id]/resolve/route.ts",
    ];
    for (const arquivo of escritas) {
      const fonte = ler(arquivo);
      expect(fonte, arquivo).toContain("requirePlatformAdminParaEscrita()");
      expect(fonte.match(/await requirePlatformAdmin\(\)/g) ?? [], arquivo).toHaveLength(0);
    }
    // Arquivos com leitura E escrita: só a leitura fica no portão de leitura.
    const smtp = ler("app/actions/settings/smtp.ts");
    expect(smtp.match(/await requirePlatformAdmin\(\)/g) ?? []).toHaveLength(1); // checkSmtp
    expect(smtp).toContain("requirePlatformAdminParaEscrita()");
    const plano = ler("app/api/v1/admin/tenants/[id]/plano/route.ts");
    expect(plano.match(/await requirePlatformAdmin\(\)/g) ?? []).toHaveLength(1); // GET
    expect(plano.match(/requirePlatformAdminParaEscrita\(\)/g) ?? []).toHaveLength(2); // POST + PATCH
  });
});
