import { describe, expect, it } from "vitest";

import {
  cabeNoFollowupPeloChatbot,
  GATILHO_DE_RECUPERACAO,
} from "@/lib/billing/followup-pelo-chatbot";
import { triggerConfigSchema } from "@/lib/followup/api-schemas";
import { preencherCamposDoNegocio } from "@/lib/followup/campos-no-texto";
import { flowGraphSchema } from "@/lib/followup/graph-schema";
import { validateFlowForPublish } from "@/lib/followup/validate-publish";

import { etapasDoPapel, FLUXOS_PRONTOS, gatilhoDoFluxo, grafoDoFluxo } from "./recuperacao-pronta";

const ID = "6b1c4f2e-9a3d-4c5b-8e7f-1a2b3c4d5e6f";

describe("os três fluxos prontos da loja", () => {
  it("são carrinho, Pix ou boleto e pagamento confirmado, com nomes únicos", () => {
    expect(FLUXOS_PRONTOS.map((f) => f.papel)).toEqual(["carrinho", "aguardando", "pago"]);
    expect(new Set(FLUXOS_PRONTOS.map((f) => f.nome)).size).toBe(3);
  });

  describe.each(FLUXOS_PRONTOS.map((f) => [f.nome, f] as const))("%s", (_nome, fluxo) => {
    const grafo = grafoDoFluxo(fluxo);

    it("passa no schema e é publicável mesmo em canal com janela de 24 h", () => {
      expect(flowGraphSchema.safeParse(grafo).success).toBe(true);
      const r = validateFlowForPublish(grafo);
      expect(r.ok ? [] : r.errors).toEqual([]);
    });

    it("cabe no Essencial pela etapa da venda (sem IA, espera fixa)", () => {
      expect(cabeNoFollowupPeloChatbot(grafo, GATILHO_DE_RECUPERACAO)).toBe(true);
    });

    it("o gatilho é de etapa e para quando o cliente responde", () => {
      const g = triggerConfigSchema.parse(gatilhoDoFluxo(ID));
      expect(g.kind).toBe("stage_change");
      expect(g.cancel_on_reply).toBe(true);
    });

    it("o texto fica inteiro com e sem os dados do pedido", () => {
      for (const toque of fluxo.toques) {
        const vazio = preencherCamposDoNegocio(toque.texto, {
          contact_name: "",
          custom_fields: {},
        });
        const cheio = preencherCamposDoNegocio(toque.texto, {
          contact_name: "Maria",
          custom_fields: {
            produto: "Tênis",
            link_checkout: "https://loja.exemplo/c/1",
            pix_copia_e_cola: "000201",
          },
        });
        for (const texto of [vazio, cheio]) {
          expect(texto).not.toMatch(/\{\{|\}\}/);
          expect(texto).not.toMatch(/link: *$|link: [A-Z]/);
        }
        if (toque.texto.includes("primeiro_nome")) expect(cheio).toContain("Maria");
      }
    });
  });

  it("o lembrete de carrinho leva o link; o de Pix leva o código", () => {
    const campos = {
      produto: "Tênis",
      link_checkout: "https://loja.exemplo/c/1",
      pix_copia_e_cola: "000201",
    };
    const [carrinho, aguardando] = FLUXOS_PRONTOS;
    expect(
      preencherCamposDoNegocio(carrinho!.toques[0]!.texto, { custom_fields: campos }),
    ).toContain("https://loja.exemplo/c/1");
    expect(
      preencherCamposDoNegocio(aguardando!.toques[0]!.texto, { custom_fields: campos }),
    ).toContain("000201");
  });
});

describe("qual etapa faz cada papel", () => {
  const etapa = (id: string, name: string, is_won = false) => ({
    id,
    name,
    is_won,
    is_lost: false,
  });

  it("acha pelo nome, sem diferença de acento e maiúscula", () => {
    const r = etapasDoPapel([
      etapa("c", "Carrinho Abandonado"),
      etapa("a", "Pix gerado"),
      etapa("p", "Pedido pago", true),
    ]);
    expect([r.carrinho?.id, r.aguardando?.id, r.pago?.id]).toEqual(["c", "a", "p"]);
  });

  it("sem etapa de pago, a de ganho confirma o pagamento; o que falta fica null", () => {
    const r = etapasDoPapel([etapa("n", "Novo contato"), etapa("g", "Fechou", true)]);
    expect(r.pago?.id).toBe("g");
    expect(r.carrinho).toBeNull();
    expect(r.aguardando).toBeNull();
  });
});
