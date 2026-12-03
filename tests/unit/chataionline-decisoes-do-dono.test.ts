/**
 * As decisões do dono do ChatAI Online que NÃO podem se desfazer sem ele pedir
 * (lista em `docs/chataionline/MAPA.md`, seção 3, e `DECISOES-DO-DONO.md`).
 *
 * Este teste existe porque sessões novas esquecem o que já foi decidido. Se ele
 * reprovar, o código contrariou uma decisão: reverta a mudança ou peça ao dono.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PLANOS_COMERCIAIS } from "@/lib/billing/catalogo";
import { NAV_CATALOG, type NavMetadata } from "@/lib/navigation/catalogo";
import { canSee } from "@/lib/navigation/interface";
import { configTecnicaDaPlataforma, podeEditarConfigTecnica } from "@/lib/ai/agents/config-tecnica";

const ler = (caminho: string) => readFileSync(caminho, "utf8");

describe("decisões do dono — modelo Umbler Talk", () => {
  it("são só três planos, com os números decididos em 27/10 e 19/11", () => {
    expect(Object.keys(PLANOS_COMERCIAIS)).toEqual(["essencial", "impulso", "escala"]);
    const quantidades = (p: (typeof PLANOS_COMERCIAIS)[keyof typeof PLANOS_COMERCIAIS]) => [
      p.whatsapp,
      p.agentes_ia,
      p.chatbots,
      p.pipelines,
      p.usuarios,
    ];
    expect(quantidades(PLANOS_COMERCIAIS.essencial)).toEqual([2, 1, 1, 2, 2]);
    expect(quantidades(PLANOS_COMERCIAIS.impulso)).toEqual([4, 2, 2, 4, 4]);
    expect(quantidades(PLANOS_COMERCIAIS.escala)).toEqual([6, 3, 3, 6, 6]);
  });

  it("o plano não tem limite de uso de IA (decisão de 27/10)", () => {
    for (const plano of Object.values(PLANOS_COMERCIAIS)) {
      expect(Object.keys(plano)).not.toContain("mensagens_ia");
      expect(Object.keys(plano)).not.toContain("tokens");
    }
  });

  it("a chave de IA é da plataforma: agente de cliente nasce sem credencial própria", () => {
    expect(configTecnicaDaPlataforma({}).credential_id).toBeNull();
  });

  it("só o dono da plataforma edita provedor, modelo, chave e limites do agente", () => {
    expect(podeEditarConfigTecnica({ is_platform_admin: false })).toBe(false);
    expect(podeEditarConfigTecnica({ is_platform_admin: true, support: {} })).toBe(false);
    expect(podeEditarConfigTecnica({ is_platform_admin: true })).toBe(true);
  });

  it.each(["/app/ai/credentials", "/app/ai/providers", "/app/ai/usage"])(
    "a tela %s some do menu e fecha para o cliente",
    (href) => {
      const porta = (NAV_CATALOG as readonly NavMetadata[]).find((d) => d.href === href);
      expect(porta?.soPlataforma).toBe(true);
      expect(canSee(porta!, false, "admin")).toBe(false);
      expect(canSee(porta!, true, null)).toBe(true);
      const pagina = ler(`app${href}/page.tsx`);
      expect(pagina).toContain("podeEditarConfigTecnica");
    },
  );

  it("conta da página de vendas só entra no CRM depois de confirmar o e-mail (03/12)", () => {
    const proxy = ler("proxy.ts");
    expect(proxy).toContain("precisaConfirmarEmail(user)");
    expect(ler("lib/auth/require-role.ts")).toContain("email_nao_confirmado");
  });

  it("um cartão, um teste grátis: a tabela das impressões chega pelo baseline (03/12)", () => {
    const baseline = ler("supabase/baseline.sql");
    expect(baseline).toContain("create table if not exists public.cartoes_que_usaram_teste");
  });
});
