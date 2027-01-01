import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ enviar: vi.fn(), para: "suporte@exemplo.com" }));
vi.mock("@/lib/email/roteador", () => ({ sendEmail: h.enviar }));
vi.mock("@/lib/branding/saida", () => ({ emailDeSuporte: async () => h.para }));

import { avisarEquipe } from "./aviso-a-equipe";

const admin = {
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: "Salão\nBella" } }) }) }) }),
} as never;
const recado = { tipo: "erro" as const, organizationId: "o", deQuem: "bia@exemplo.com", mensagem: "<b>travou</b>", resposta: "ok" };

describe("recado do chat de ajuda para a equipe", () => {
  beforeEach(() => {
    h.enviar.mockReset().mockResolvedValue({ ok: true });
    h.para = "suporte@exemplo.com";
  });

  it("vai ao suporte, responde a quem escreveu e não injeta HTML nem quebra o assunto", async () => {
    await avisarEquipe(admin, recado);
    const e = h.enviar.mock.calls[0]![0];
    expect(e).toMatchObject({ to: "suporte@exemplo.com", replyTo: "bia@exemplo.com", subject: "Erro relatado: Salão Bella" });
    expect(e.html).toContain("&lt;b&gt;travou&lt;/b&gt;");
  });

  it("sem e-mail de suporte não envia, e falha no envio não derruba o chat", async () => {
    h.para = "";
    await avisarEquipe(admin, recado);
    expect(h.enviar).not.toHaveBeenCalled();
    h.para = "suporte@exemplo.com";
    h.enviar.mockRejectedValue(new Error("caiu"));
    await expect(avisarEquipe(admin, recado)).resolves.toBeUndefined();
  });
});
