import { describe, expect, it } from "vitest";

import { PREFIXO_DAS_SAIDAS, semASaida } from "./ligacoes";
import { saidasDoPasso, type TipoDePasso } from "./passos";

const l = (sourceHandle: string, target: string, source = "m") => ({ source, sourceHandle, target });

describe("tirar um item da lista de saídas", () => {
  const ligacoes = [
    l("opcao-0", "vendas"),
    l("opcao-1", "suporte"),
    l("opcao-2", "financeiro"),
    l("invalida", "equipe"),
    l("opcao-1", "outro", "outro-menu"),
  ];

  it("as ligações dos itens de baixo sobem; as outras saídas e os outros passos ficam", () => {
    expect(semASaida(ligacoes, { id: "m", tipo: "pedir_escolher" }, 0)).toEqual([
      l("opcao-0", "suporte"),
      l("opcao-1", "financeiro"),
      l("invalida", "equipe"),
      l("opcao-1", "outro", "outro-menu"),
    ]);
  });

  it("tirar o último só apaga a ligação dele", () => {
    expect(semASaida(ligacoes, { id: "m", tipo: "pedir_escolher" }, 2).map((x) => x.target)).toEqual([
      "vendas",
      "suporte",
      "equipe",
      "outro",
    ]);
  });

  it("os prefixos são os que os passos usam de verdade", () => {
    const dados: Record<string, unknown> = { pedir_digitar: { opcoes: [{ nome: "CPF", formato: "cpf" }] } };
    for (const [tipo, prefixo] of Object.entries(PREFIXO_DAS_SAIDAS))
      expect(saidasDoPasso(tipo as TipoDePasso, dados[tipo] ?? {})[0]!.id, tipo).toBe(`${prefixo}0`);
  });
});
