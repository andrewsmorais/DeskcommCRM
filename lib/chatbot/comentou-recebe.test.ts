import { describe, expect, it } from "vitest";

import {
  COMENTOU_RECEBE_PADRAO,
  montarComentouRecebe,
  type ComentouRecebe,
} from "./comentou-recebe";
import { montarIdeia } from "./ideias";
import { continuarFluxo, fatosVazios, iniciarFluxo } from "./motor";
import { grafoSchema } from "./passos";
import { contatoVazio } from "./regras";
import { problemasDoGrafo } from "./validar";

const montar = (parcial: Partial<ComentouRecebe>) => {
  let n = 0;
  return grafoSchema.parse(
    montarIdeia(
      montarComentouRecebe({ ...COMENTOU_RECEBE_PADRAO, link: "https://loja.com/x", ...parcial }),
      () => `n${++n}`,
    ),
  );
};
const ctx = (mensagem: string, segue: boolean | null = null) => ({
  mensagem,
  agora: new Date("2026-12-31T15:00:00Z"),
  fuso: "America/Sao_Paulo",
  contato: contatoVazio(),
  conversa: { ...fatosVazios(), segue_perfil: segue },
});
type Turno = ReturnType<typeof iniciarFluxo>;
const textos = (r: Turno) => r.efeitos.flatMap((e) => ("texto" in e && e.texto ? [e.texto] : []));

describe("comentou, recebe no direct", () => {
  it("toda combinação do formulário sai pronta para ligar", () => {
    for (const pedirEmail of [false, true])
      for (const pedirParaSeguir of [false, true])
        for (const lembreteEmHoras of [0, 3])
          for (const link of ["", "https://loja.com/x"])
            expect(
              problemasDoGrafo(montar({ pedirEmail, pedirParaSeguir, lembreteEmHoras, link })),
            ).toEqual([]);
  });

  it("quem não segue não recebe o link até seguir; quem já segue recebe direto", () => {
    const g = montar({ pedirParaSeguir: true, usuario: "minhaloja" });
    const abriu = iniciarFluxo(g, g.nodes.find((n) => n.type === "inicio_rede")!.id, ctx("quero"));
    expect(textos(abriu)).toHaveLength(1);
    const direto = continuarFluxo(g, abriu.sessao, ctx("Quero receber", true));
    expect(textos(direto).join()).toContain("https://loja.com/x");

    const pediu = continuarFluxo(g, abriu.sessao, ctx("Quero receber", false));
    expect(textos(pediu).join()).toContain("https://instagram.com/minhaloja");
    expect(textos(pediu).join()).not.toContain("loja.com");
    const mentiu = continuarFluxo(g, pediu.sessao, ctx("Já estou seguindo", false));
    expect(textos(mentiu).join()).toContain("Ainda não apareceu");
    expect(textos(mentiu).join()).not.toContain("loja.com");
    const seguiu = continuarFluxo(g, mentiu.sessao, ctx("Já estou seguindo", true));
    expect(textos(seguiu).join()).toContain("https://loja.com/x");
    expect(seguiu.sessao.status).toBe("completed");
  });

  it("com lembrete, a entrega espera a resposta em vez de encerrar", () => {
    const g = montar({ lembreteEmHoras: 3 });
    const abriu = iniciarFluxo(g, g.nodes.find((n) => n.type === "inicio_rede")!.id, ctx("quero"));
    const entregou = continuarFluxo(g, abriu.sessao, ctx("Quero receber"));
    expect(textos(entregou).join()).toContain("Abrir: https://loja.com/x");
    expect(entregou.sessao.status).toBe("waiting_input");
  });
});
