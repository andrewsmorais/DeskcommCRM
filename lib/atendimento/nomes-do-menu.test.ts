import { describe, expect, it } from "vitest";
import { MODELOS_POR_NEGOCIO, montarIdeia } from "@/lib/chatbot/ideias";
import { CAMPOS_DO_MENU, lerLista, nomesParaOAgente, personalizarModelo } from "./nomes-do-menu";

const modelo = (id: string) => MODELOS_POR_NEGOCIO.find((m) => m.id === id)!;
const opcoes = (id: string, passo: string, textos: Record<string, string>) =>
  personalizarModelo(modelo(id), textos).nos.find((n) => n.chave === passo)!.dados!.opcoes;

describe("nomes do cliente no menu pronto", () => {
  it.each(Object.keys(CAMPOS_DO_MENU))(
    "%s: cada opção nova tem saída e o quadro é válido",
    (id) => {
      const textos = { quem: "A, B, C, D, E", servico: "X, Y" };
      const novo = personalizarModelo(modelo(id), textos);
      for (const campo of CAMPOS_DO_MENU[id]!) {
        const lista = novo.nos.find((n) => n.chave === campo.passo)!.dados!.opcoes as string[];
        const saidas = novo.ligacoes.filter(
          ([de, , s]) => de === campo.passo && s?.startsWith("opcao-"),
        );
        expect(saidas.map(([, , s]) => s)).toEqual(lista.map((_, i) => `opcao-${i}`));
        expect(new Set(saidas.map(([, para]) => para)).size).toBe(1);
        expect(novo.ligacoes).toContainEqual([campo.passo, "equipe", "invalida"]);
      }
      let n = 0;
      expect(() => montarIdeia(novo, () => `id-${n++}`)).not.toThrow();
    },
  );

  it("troca os nomes e mantém a saída fixa no fim", () => {
    expect(opcoes("barbearia", "quem", { quem: "João; Pedro\nTanto faz, joão" })).toEqual([
      "João",
      "Pedro",
      "Tanto faz",
    ]);
    expect(opcoes("dentista", "quem", { quem: "Clareamento" })).toEqual([
      "Clareamento",
      "Urgência (dor)",
    ]);
    expect(opcoes("petshop", "quem", { quem: "Banho" })).toEqual(["Banho"]);
  });

  it("campo vazio deixa o modelo como estava, e o original nunca é alterado", () => {
    const antes = JSON.stringify(modelo("barbearia"));
    expect(personalizarModelo(modelo("barbearia"), { quem: " , " })).toEqual(modelo("barbearia"));
    personalizarModelo(modelo("barbearia"), { quem: "João" });
    expect(JSON.stringify(modelo("barbearia"))).toBe(antes);
  });

  it("respeita 10 opções de até 60 letras", () => {
    const campo = CAMPOS_DO_MENU.barbearia![0]!;
    const muitos = Array.from({ length: 20 }, (_, i) => `N${i}`).join(",");
    expect(lerLista(muitos, campo)).toHaveLength(9);
    expect(lerLista("a".repeat(80), campo)[0]).toHaveLength(60);
  });

  it("farmácia e imobiliária não têm nomes a trocar", () => {
    expect(CAMPOS_DO_MENU.farmacia).toBeUndefined();
    expect(CAMPOS_DO_MENU.imobiliaria).toBeUndefined();
  });

  it("o agente recebe as mesmas listas, ou nada", () => {
    expect(nomesParaOAgente("barbearia", { quem: "João", servico: "Corte, Barba" })).toBe(
      "Informado pela empresa:\n- Profissionais: João.\n- Serviços: Corte, Barba.",
    );
    expect(nomesParaOAgente("barbearia", {})).toBe("");
  });
});
