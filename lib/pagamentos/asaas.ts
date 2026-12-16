/**
 * Adaptador do ASAAS para a cobrança pelo agente — com a chave DO CLIENTE.
 *
 * Diferente de `lib/asaas.ts`, que fala com a conta da PLATAFORMA (a chave do
 * `.env`, para cobrar a assinatura do CRM), este fala com a conta de cada
 * organização, com a chave que ela colou em Configurações › Pagamentos. As duas
 * nunca se misturam: aqui nada lê `env.ASAAS_API_KEY`.
 *
 * A cobrança é um CHECKOUT do Asaas (`POST /v3/checkouts`): Pix e cartão, e o
 * pagador preenche os próprios dados na página do Asaas — então o agente não
 * precisa pedir CPF na conversa (o cadastro de cliente do Asaas exige CPF/CNPJ).
 * O checkout vale no máximo 24 h (`minutesToExpire` de 10 a 1440); vencido, o
 * agente gera outro quando o cliente voltar.
 *
 * Fontes (docs.asaas.com, lidas em 15/12/2026): "Criar novo checkout",
 * "Checkout para Pix" (o link é montado do id), "Eventos para Checkout",
 * "Payment events", "Listar cobranças" (filtro `checkoutSession`) e "Create new
 * webhook" (`authToken` de 32 a 255 caracteres, enviado de volta no cabeçalho
 * `asaas-access-token`).
 */
import type {
  AvisoDePagamento,
  CobrancaCriada,
  Conferencia,
  CredencialDoBanco,
  EstadoDaCobranca,
  PedidoDeCobranca,
} from "./tipos";
import { ErroDoBanco, type CodigoDoErroDoBanco } from "./erro";

const BASE: Record<CredencialDoBanco["ambiente"], string> = {
  production: "https://api.asaas.com",
  sandbox: "https://api-sandbox.asaas.com",
};

/** Onde o pagador abre o checkout, por ambiente. */
const PAGINA: Record<CredencialDoBanco["ambiente"], string> = {
  production: "https://asaas.com",
  sandbox: "https://sandbox.asaas.com",
};

/** O erro comum a todo banco, com o nome antigo que os chamadores do Asaas usam. */
export class ErroDoAsaas extends ErroDoBanco {
  constructor(codigo: CodigoDoErroDoBanco, detalhe: string | null = null) {
    super(codigo, detalhe);
    this.name = "ErroDoAsaas";
  }
}

type Resposta = { ok: boolean; status: number; dados: Record<string, unknown> | null };

/** `fetch` injetável para os testes. */
export type Buscar = typeof fetch;

async function chamar(
  cred: CredencialDoBanco,
  metodo: "GET" | "POST" | "DELETE",
  caminho: string,
  corpo?: Record<string, unknown>,
  buscar: Buscar = fetch,
): Promise<Resposta> {
  let res: Response;
  try {
    res = await buscar(`${BASE[cred.ambiente]}${caminho}`, {
      method: metodo,
      headers: { access_token: cred.chave, "Content-Type": "application/json" },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ErroDoAsaas("indisponivel");
  }
  let dados: Record<string, unknown> | null = null;
  try {
    const lido = (await res.json()) as unknown;
    dados = lido && typeof lido === "object" ? (lido as Record<string, unknown>) : null;
  } catch {
    dados = null;
  }
  return { ok: res.ok, status: res.status, dados };
}

/** A primeira descrição de erro que o Asaas devolveu, para a tela explicar. */
function descricaoDoErro(dados: Record<string, unknown> | null): string | null {
  const erros = dados?.errors;
  if (!Array.isArray(erros)) return null;
  const d = (erros[0] as Record<string, unknown> | undefined)?.description;
  return typeof d === "string" ? d.slice(0, 300) : null;
}

function falha(r: Resposta): ErroDoAsaas {
  if (r.status === 401) return new ErroDoAsaas("chave_recusada");
  if (r.status === 403) return new ErroDoAsaas("sem_permissao", descricaoDoErro(r.dados));
  if (r.status >= 500 || r.status === 429) return new ErroDoAsaas("indisponivel");
  return new ErroDoAsaas("recusado", descricaoDoErro(r.dados));
}

const ID_DO_CHECKOUT = /^[A-Za-z0-9_-]{6,80}$/;
const ID_DE_PAGAMENTO = /^pay_[A-Za-z0-9_]+$/;
const ID_DE_WEBHOOK = /^[A-Za-z0-9_-]{4,80}$/;

/** Os eventos que esta funcionalidade escuta. */
export const EVENTOS_ESCUTADOS = [
  "CHECKOUT_PAID",
  "CHECKOUT_EXPIRED",
  "CHECKOUT_CANCELED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "PAYMENT_REFUNDED",
] as const;

/**
 * Confere se a chave funciona, lendo a lista de webhooks da conta — é a mesma
 * permissão de que a conexão precisa para cadastrar o aviso.
 */
export async function conferirChave(cred: CredencialDoBanco, buscar?: Buscar): Promise<void> {
  const r = await chamar(cred, "GET", "/v3/webhooks?limit=1", undefined, buscar);
  if (!r.ok) throw falha(r);
}

/**
 * Cadastra na conta do cliente o aviso que o Asaas manda para o CRM. O
 * `tokenDoAviso` volta no cabeçalho `asaas-access-token` de todo aviso.
 */
export async function cadastrarAviso(
  cred: CredencialDoBanco,
  p: { url: string; tokenDoAviso: string; email: string; nome: string },
  buscar?: Buscar,
): Promise<string> {
  if (p.tokenDoAviso.length < 32 || p.tokenDoAviso.length > 255) throw new ErroDoAsaas("recusado");
  const r = await chamar(
    cred,
    "POST",
    "/v3/webhooks",
    {
      name: p.nome.slice(0, 60),
      url: p.url,
      email: p.email,
      enabled: true,
      interrupted: false,
      apiVersion: 3,
      authToken: p.tokenDoAviso,
      sendType: "NON_SEQUENTIALLY",
      events: [...EVENTOS_ESCUTADOS],
    },
    buscar,
  );
  const id = r.dados?.id;
  if (!r.ok) throw falha(r);
  if (typeof id !== "string" || !ID_DE_WEBHOOK.test(id)) throw new ErroDoAsaas("resposta_invalida");
  return id;
}

/** Tira o aviso da conta do cliente ao desconectar. Falha não impede desconectar. */
export async function removerAviso(
  cred: CredencialDoBanco,
  id: string,
  buscar?: Buscar,
): Promise<boolean> {
  if (!ID_DE_WEBHOOK.test(id)) return false;
  try {
    const r = await chamar(cred, "DELETE", `/v3/webhooks/${id}`, undefined, buscar);
    return r.ok;
  } catch {
    return false;
  }
}

/** O link só é aceito se for do Asaas, em https. */
export function linkDoAsaas(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return null;
    return u.hostname === "asaas.com" || u.hostname.endsWith(".asaas.com") ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Cria o checkout. `retorno` é a página para onde o pagador volta (pago,
 * cancelado ou vencido) — o Asaas exige as três.
 */
export async function criarCobranca(
  cred: CredencialDoBanco,
  pedido: PedidoDeCobranca,
  retorno: string,
  buscar?: Buscar,
): Promise<CobrancaCriada> {
  if (!Number.isInteger(pedido.valorCents) || pedido.valorCents <= 0)
    throw new ErroDoAsaas("recusado", "valor inválido");
  const minutos = Math.min(1440, Math.max(10, Math.round(pedido.validadeMinutos)));
  const descricao = pedido.descricao.trim().slice(0, 200) || "Pagamento";
  const r = await chamar(
    cred,
    "POST",
    "/v3/checkouts",
    {
      billingTypes: ["PIX", "CREDIT_CARD"],
      chargeTypes: ["DETACHED"],
      minutesToExpire: minutos,
      externalReference: pedido.referencia,
      callback: { successUrl: retorno, cancelUrl: retorno, expiredUrl: retorno },
      items: [
        {
          name: descricao.slice(0, 100),
          description: descricao,
          quantity: 1,
          value: pedido.valorCents / 100,
        },
      ],
    },
    buscar,
  );
  if (!r.ok) throw falha(r);
  const id = r.dados?.id;
  if (typeof id !== "string" || !ID_DO_CHECKOUT.test(id)) throw new ErroDoAsaas("resposta_invalida");
  const link =
    linkDoAsaas(r.dados?.link) ??
    `${PAGINA[cred.ambiente]}/checkoutSession/show?id=${encodeURIComponent(id)}`;
  return { idNoBanco: id, link };
}

const PAGO = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);
const ESTORNADO = new Set(["REFUNDED", "REFUND_IN_PROGRESS", "CHARGEBACK_REQUESTED"]);

/**
 * Confere pela API se o checkout já gerou pagamento pago. Sem pagamento ainda =
 * `pending` (quem decide se venceu é a data guardada, não esta leitura).
 * Resposta que não fecha = `estado: null`: não muda nada, a próxima rodada tenta.
 */
export async function conferirCobranca(
  cred: CredencialDoBanco,
  idNoBanco: string,
  buscar?: Buscar,
  referencia?: string,
): Promise<Conferencia> {
  if (!ID_DO_CHECKOUT.test(idNoBanco)) return { estado: null, idDoPagamento: null };
  let r: Resposta;
  try {
    r = await chamar(
      cred,
      "GET",
      `/v3/payments?checkoutSession=${encodeURIComponent(idNoBanco)}&limit=20`,
      undefined,
      buscar,
    );
  } catch {
    return { estado: null, idDoPagamento: null };
  }
  const lista = r.dados?.data;
  if (!r.ok || !Array.isArray(lista)) return { estado: null, idDoPagamento: null };
  // Só conta pagamento que é DESTE checkout (auditoria de 15/12/2026). O filtro
  // `checkoutSession` é do lado do Asaas: se um dia ele o ignorar e devolver a
  // conta inteira, qualquer pagamento pago da conta do cliente marcaria esta
  // cobrança como paga — e o negócio iria para "Pago" sem dinheiro nenhum dela.
  const pagamentos = lista
    .map((x) => x as Record<string, unknown>)
    .filter(
      (p) => p.checkoutSession === idNoBanco || (referencia !== undefined && p.externalReference === referencia),
    );
  const pago = pagamentos.find((p) => typeof p.status === "string" && PAGO.has(p.status));
  if (pago) return { estado: "paid", idDoPagamento: idDePagamento(pago.id) };
  const estornado = pagamentos.find((p) => typeof p.status === "string" && ESTORNADO.has(p.status));
  if (estornado) return { estado: "refunded", idDoPagamento: idDePagamento(estornado.id) };
  return { estado: "pending", idDoPagamento: null };
}

function idDePagamento(v: unknown): string | null {
  return typeof v === "string" && ID_DE_PAGAMENTO.test(v) ? v : null;
}

function texto(v: unknown, max = 200): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

/** O estado que cada evento escutado leva a cobrança. */
const ESTADO_DO_EVENTO: Record<string, EstadoDaCobranca> = {
  CHECKOUT_PAID: "paid",
  PAYMENT_CONFIRMED: "paid",
  PAYMENT_RECEIVED: "paid",
  CHECKOUT_EXPIRED: "expired",
  CHECKOUT_CANCELED: "canceled",
  PAYMENT_REFUNDED: "refunded",
};

/**
 * Traduz o aviso do Asaas. PURO. O aviso de checkout traz o objeto `checkout`
 * (o id é o nosso `provider_checkout_id`); o de pagamento traz `payment`, com o
 * checkout em `checkoutSession` quando a cobrança nasceu de um, e a nossa
 * referência em `externalReference` quando o Asaas a repassa. Nenhum dos dois é
 * garantido em todo evento — quem casa o aviso com a cobrança usa o que veio.
 */
export function lerAviso(payload: Record<string, unknown>): AvisoDePagamento {
  const evento = typeof payload.event === "string" ? payload.event : "";
  const checkout =
    payload.checkout && typeof payload.checkout === "object"
      ? (payload.checkout as Record<string, unknown>)
      : null;
  const pagamento =
    payload.payment && typeof payload.payment === "object"
      ? (payload.payment as Record<string, unknown>)
      : null;
  const idNoBanco = texto(checkout?.id, 80) ?? texto(pagamento?.checkoutSession, 80);
  return {
    idDoEvento: texto(payload.id, 120),
    novoEstado: ESTADO_DO_EVENTO[evento] ?? null,
    idNoBanco: idNoBanco && ID_DO_CHECKOUT.test(idNoBanco) ? idNoBanco : null,
    referencia: texto(checkout?.externalReference, 200) ?? texto(pagamento?.externalReference, 200),
    idDoPagamento: idDePagamento(pagamento?.id),
  };
}
