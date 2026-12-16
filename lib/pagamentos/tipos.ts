/**
 * Cobrança pelo agente — os tipos comuns a todo banco (desenho em
 * docs/superpowers/specs/2026-12-15-cobranca-pelo-agente-design.md).
 *
 * Cada banco é um ADAPTADOR que sabe três coisas: criar a cobrança, ler o aviso
 * que o banco manda e conferir uma cobrança pela API. Todo o resto — ligar a
 * cobrança ao lead, mover o negócio, recuperar quem não pagou — é comum e mora
 * em `cobrancas.ts`. Banco novo = adaptador novo + o valor no CHECK da 0589.
 */

export const PROVEDORES_DE_PAGAMENTO = ["asaas"] as const;
export type ProvedorDePagamento = (typeof PROVEDORES_DE_PAGAMENTO)[number];

export const AMBIENTES_DE_PAGAMENTO = ["sandbox", "production"] as const;
export type AmbienteDePagamento = (typeof AMBIENTES_DE_PAGAMENTO)[number];

/** Espelha o CHECK `payment_charges_status_conhecido` da 0589. */
export const ESTADOS_DA_COBRANCA = ["pending", "paid", "expired", "canceled", "refunded"] as const;
export type EstadoDaCobranca = (typeof ESTADOS_DA_COBRANCA)[number];

/** O que o banco precisa para falar com a conta do cliente. */
export interface CredencialDoBanco {
  chave: string;
  ambiente: AmbienteDePagamento;
}

export interface PedidoDeCobranca {
  /** Id da linha em `payment_charges` — vai como referência externa. */
  referencia: string;
  valorCents: number;
  descricao: string;
  /** Quantos minutos o link vale. */
  validadeMinutos: number;
}

export interface CobrancaCriada {
  idNoBanco: string;
  link: string;
}

/** O que um aviso do banco diz, já traduzido para a nossa língua. */
export interface AvisoDePagamento {
  /** Id do evento no banco — o mesmo aviso pode chegar mais de uma vez. */
  idDoEvento: string | null;
  /** O que aconteceu com a cobrança. `null` = evento que não muda nada aqui. */
  novoEstado: EstadoDaCobranca | null;
  /** Como achar a nossa cobrança: o id no banco (checkout) e/ou a nossa referência. */
  idNoBanco: string | null;
  referencia: string | null;
  /** O pagamento gerado (quando o aviso é de pagamento). */
  idDoPagamento: string | null;
}

/** Resultado de conferir uma cobrança pela API do banco. */
export type Conferencia =
  | { estado: EstadoDaCobranca; idDoPagamento: string | null }
  /** O banco não respondeu de forma conclusiva — não muda nada. */
  | { estado: null; idDoPagamento: null };
