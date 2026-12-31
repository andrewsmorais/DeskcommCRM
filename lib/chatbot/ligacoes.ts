/**
 * As ligações que saem de um passo com lista (opções, regras, caminhos) — PURO.
 *
 * A saída de cada item é a POSIÇÃO dele (`opcao-0`, `regra-1`, `saida-2`): é o
 * formato gravado em todos os fluxos, e o motor segue por ele. Então, quando um
 * item sai do meio da lista, os de baixo sobem uma posição — e as ligações
 * precisam subir junto. Sem isto, apagar "Vendas" de Vendas/Suporte/Financeiro
 * deixava quem escolhe "Suporte" cair em Vendas (auditoria run-11, CB-4).
 */
type Ligacao = { source: string; sourceHandle?: string | null };

/** O começo do nome das saídas de cada passo com lista. */
export const PREFIXO_DAS_SAIDAS: Record<string, string> = {
  pedir_escolher: "opcao-",
  pedir_digitar: "opcao-",
  multi_condicional: "regra-",
  distribuir_fluxo: "saida-",
};

/** Tira a ligação do item `indice` e sobe as dos itens seguintes. As outras ficam como estão. */
export function semASaida<T extends Ligacao>(
  ligacoes: T[],
  passo: { id: string; tipo: string },
  indice: number,
): T[] {
  const prefixo = PREFIXO_DAS_SAIDAS[passo.tipo];
  if (!prefixo) return ligacoes;
  return ligacoes.flatMap((l) => {
    if (l.source !== passo.id || !l.sourceHandle?.startsWith(prefixo)) return [l];
    const i = Number(l.sourceHandle.slice(prefixo.length));
    if (i === indice) return [];
    return [i > indice ? { ...l, sourceHandle: `${prefixo}${i - 1}` } : l];
  });
}
