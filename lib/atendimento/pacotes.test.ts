import { describe, expect, it } from "vitest";
import { MODELOS_POR_NEGOCIO } from "@/lib/chatbot/ideias";
import { agentMcpCreateSchema } from "@/lib/ai/agents/validation";
import { preencherConfigTecnica } from "@/lib/ai/agents/config-tecnica";
import { PACOTES_POR_NEGOCIO, modeloDoPacote } from "./pacotes";

describe("pacotes por negócio", () => {
  it("há um pacote para cada modelo de chatbot, e só um", () => {
    expect(PACOTES_POR_NEGOCIO.map((p) => p.id).sort()).toEqual(
      MODELOS_POR_NEGOCIO.map((m) => m.id).sort(),
    );
  });

  it.each(PACOTES_POR_NEGOCIO)(
    "$id: tem modelo, texto completo e passa na validação do agente",
    (p) => {
      expect(modeloDoPacote(p)).toBeDefined();
      expect(p.instrucoes).toContain("NUNCA");
      expect(p.instrucoes).toContain("Passe a conversa para uma pessoa");
      const r = agentMcpCreateSchema.safeParse({
        name: p.nomeDoAgente,
        // Igual à rota: o cliente manda só o texto; a parte técnica é da plataforma.
        version: preencherConfigTecnica(
          {
            system_prompt: p.instrucoes,
            handoff_keywords: p.passarParaEquipe,
            // Rascunho: o número de WhatsApp é escolhido depois, ao publicar.
            channel_session_id: null,
          },
          { pode: false },
        ),
      });
      expect(r.success, JSON.stringify(r.success ? "" : r.error.flatten())).toBe(true);
    },
  );

  it("os ramos de saúde nunca dão orientação clínica", () => {
    for (const id of ["clinica", "dentista", "estetica", "farmacia"]) {
      const p = PACOTES_POR_NEGOCIO.find((x) => x.id === id)!;
      expect(p.instrucoes).toContain("NÃO dá orientação de saúde");
    }
    const barbearia = PACOTES_POR_NEGOCIO.find((x) => x.id === "barbearia")!;
    expect(barbearia.instrucoes).not.toContain("NÃO dá orientação de saúde");
  });
});
