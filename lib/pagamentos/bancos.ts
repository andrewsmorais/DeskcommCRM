/**
 * O DESPACHANTE dos bancos da cobrança pelo agente: cada chamada vai para o
 * adaptador do banco da conexão. Banco novo = adaptador novo + uma linha em cada
 * `switch` daqui + o valor nos CHECKs (`payment_*_provider_conhecido`).
 *
 * O `switch` exaustivo sobre `ProvedorDePagamento` é proposital: banco novo na
 * lista sem caso aqui não compila.
 */
import * as asaas from "./asaas";
import * as infinitepay from "./infinitepay";
import * as mercadopago from "./mercadopago";
import type {
  CobrancaCriada,
  CobrancaParaConferir,
  Conferencia,
  CredencialDoBanco,
  PedidoDeCobranca,
  ProvedorDePagamento,
} from "./tipos";

export type Buscar = typeof fetch;

/**
 * Limpa a credencial colada na tela. `null` = formato que não serve.
 *   · Asaas e Mercado Pago: a chave/token inteira (≥ 20 caracteres, sem espaço);
 *   · InfinitePay: a InfiniteTag (com ou sem `$`, ou o link dela).
 */
export function normalizarCredencial(provedor: ProvedorDePagamento, bruto: string): string | null {
  const s = bruto.trim();
  switch (provedor) {
    case "asaas":
    case "mercadopago":
      return s.length >= 20 && s.length <= 400 && !/\s/.test(s) ? s : null;
    case "infinitepay":
      return infinitepay.normalizarHandle(s);
  }
}

export async function conferirChaveNoBanco(
  provedor: ProvedorDePagamento,
  cred: CredencialDoBanco,
  buscar?: Buscar,
): Promise<void> {
  switch (provedor) {
    case "asaas":
      return asaas.conferirChave(cred, buscar);
    case "mercadopago":
      return mercadopago.conferirChave(cred, buscar);
    case "infinitepay":
      return infinitepay.conferirChave(cred);
  }
}

/** O banco tem cadastro de aviso NA CONTA (só o Asaas)? Os outros levam o aviso em cada link. */
export function avisoNaConta(provedor: ProvedorDePagamento): boolean {
  return provedor === "asaas";
}

export async function criarNoBanco(
  provedor: ProvedorDePagamento,
  cred: CredencialDoBanco,
  pedido: PedidoDeCobranca,
  retorno: string,
  aviso: string | null,
  buscar?: Buscar,
): Promise<CobrancaCriada> {
  switch (provedor) {
    case "asaas":
      return asaas.criarCobranca(cred, pedido, retorno, buscar);
    case "mercadopago":
      return mercadopago.criarCobranca(cred, pedido, retorno, aviso, buscar);
    case "infinitepay":
      return infinitepay.criarCobranca(cred, pedido, retorno, aviso, buscar);
  }
}

export async function conferirNoBanco(
  provedor: ProvedorDePagamento,
  cred: CredencialDoBanco,
  cobranca: CobrancaParaConferir,
  buscar?: Buscar,
): Promise<Conferencia> {
  switch (provedor) {
    case "asaas":
      return asaas.conferirCobranca(cred, cobranca.idNoBanco, buscar, cobranca.referencia);
    case "mercadopago":
      return mercadopago.conferirCobranca(cred, cobranca, buscar);
    case "infinitepay":
      return infinitepay.conferirCobranca();
  }
}
