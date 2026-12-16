/**
 * O erro que todo adaptador de banco lança (Asaas, Mercado Pago, InfinitePay).
 * Os códigos são os mesmos para todos — é o que deixa `cobrancas.ts` e a tela
 * de Pagamentos tratarem qualquer banco igual.
 */
export type CodigoDoErroDoBanco =
  | "chave_recusada"
  | "sem_permissao"
  | "recusado"
  | "indisponivel"
  | "resposta_invalida";

export class ErroDoBanco extends Error {
  constructor(
    readonly codigo: CodigoDoErroDoBanco,
    readonly detalhe: string | null = null,
  ) {
    super(codigo);
    this.name = "ErroDoBanco";
  }
}
