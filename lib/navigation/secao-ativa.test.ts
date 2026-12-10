import { describe, expect, it } from "vitest";
import { sidebarGroups } from "./registry";
import { entradaDaSecao, secaoDaRota } from "./secao-ativa";

const admin = sidebarGroups(false, "admin");

describe("secaoDaRota — qual pílula acende na coluna de ícones", () => {
  it("tela do menu acende a própria seção", () => {
    expect(secaoDaRota("/app/inbox", admin)).toBe("atendimento");
    expect(secaoDaRota("/app/inicio", admin)).toBe("atendimento");
    expect(secaoDaRota("/app/contacts", admin)).toBe("crm");
    expect(secaoDaRota("/app/ai/agents", admin)).toBe("ia");
  });

  it("rota filha acende a seção do pai", () => {
    expect(secaoDaRota("/app/ai/agents/123", admin)).toBe("ia");
  });

  it("hub acende o seu grupo, e Configurações é a seção de rodapé", () => {
    expect(secaoDaRota("/app/crm", admin)).toBe("crm");
    expect(secaoDaRota("/app/settings/profile", admin)).toBe("organizacao");
  });

  it("prefixo parecido não engana", () => {
    expect(secaoDaRota("/app/inboxx", admin)).toBeNull();
  });

  it("rota fora do menu não acende nada", () => {
    expect(secaoDaRota("/app/onboarding", admin)).toBeNull();
  });

  it("seção escondida pelo papel não acende", () => {
    const viewer = sidebarGroups(false, "viewer");
    const ids = new Set(viewer.map((g) => g.group.id));
    const r = secaoDaRota("/app/settings/profile", viewer);
    expect(r === null || ids.has(r)).toBe(true);
  });
});

describe("entradaDaSecao", () => {
  it("o ícone leva à primeira tela da seção", () => {
    const atendimento = admin.find((g) => g.group.id === "atendimento")!;
    expect(entradaDaSecao(atendimento)).toBe("/app/inicio");
  });
  it("seção só de hub leva ao hub", () => {
    const org = admin.find((g) => g.group.id === "organizacao")!;
    expect(entradaDaSecao(org)).toBe(org.items[0]?.href ?? "/app/settings");
  });
});
