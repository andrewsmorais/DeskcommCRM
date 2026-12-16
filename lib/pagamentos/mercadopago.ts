/**
 * Adaptador do MERCADO PAGO para a cobrança pelo agente — com o Access Token DO
 * CLIENTE (Configurações › Pagamentos). Nada aqui lê chave do `.env`.
 *
 * A cobrança é uma PREFERÊNCIA do Checkout Pro (`POST /checkout/preferences`): o
 * pagador abre o `init_point` e paga com Pix ou cartão na página do Mercado Pago,
 * preenchendo os próprios dados. A nossa referência vai em `external_reference`,
 * e o aviso de pagamento vai em `notification_url` — em cada link, porque o
 * Mercado Pago não deixa cadastrar o aviso na conta pela API.
 *
 * O aviso do Mercado Pago chega com o id do pagamento. Ele NUNCA é confiado como
 * está: perguntamos ao Mercado Pago (`GET /v1/payments/{id}`), com o token da
 * própria organização, o estado, o valor e a referência. Um aviso forjado para
 * o nosso endereço só faz o servidor perguntar — e a resposta é a verdade.
 *
 * Fontes (mercadopago.com.br/developers, lidas em 15/12/2026): "Criar
 * preferência" (items, external_reference ≤ 64, notification_url https ≤ 248,
 * back_urls https, auto_return, expires, expiration_date_from/to, resposta com
 * id e init_point), "Obter pagamento" e "Pesquisar pagamentos".
 */
import { ErroDoBanco } from "./erro";
import type {
  AvisoConfirmado,
  CobrancaCriada,
  CobrancaParaConferir,
  Conferencia,
  CredencialDoBanco,
  EstadoDaCobranca,
  PedidoDeCobranca,
} from "./tipos";

const BASE = "https://api.mercadopago.com";

export type Buscar = typeof fetch;

type Resposta = { ok: boolean; status: number; dados: Record<string, unknown> | null };

async function chamar(
  cred: CredencialDoBanco,
  metodo: "GET" | "POST",
  caminho: string,
  corpo?: Record<string, unknown>,
  buscar: Buscar = fetch,
): Promise<Resposta> {
  let res: Response;
  try {
    res = await buscar(`${BASE}${caminho}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${cred.chave}`, "Content-Type": "application/json" },
      ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ErroDoBanco("indisponivel");
  }
  let dados: Record<string, unknown> | null = null;
  try {
    const lido = (await res.json()) as unknown;
    dados = lido && typeof lido === "object" && !Array.isArray(lido) ? (lido as Record<string, unknown>) : null;
  } catch {
    dados = null;
  }
  return { ok: res.ok, status: res.status, dados };
}

function falha(r: Resposta): ErroDoBanco {
  const msg = typeof r.dados?.message === "string" ? r.dados.message.slice(0, 300) : null;
  if (r.status === 401) return new ErroDoBanco("chave_recusada");
  if (r.status === 403) return new ErroDoBanco("sem_permissao", msg);
  if (r.status >= 500 || r.status === 429) return new ErroDoBanco("indisponivel");
  return new ErroDoBanco("recusado", msg);
}

const ID_DA_PREFERENCIA = /^[A-Za-z0-9_-]{6,120}$/;
const ID_DE_PAGAMENTO = /^[0-9]{1,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A chave funciona? Lê a conta dona do token. */
export async function conferirChave(cred: CredencialDoBanco, buscar?: Buscar): Promise<void> {
  const r = await chamar(cred, "GET", "/users/me", undefined, buscar);
  if (!r.ok) throw falha(r);
}

/** O link só é aceito se for do Mercado Pago, em https. */
export function linkDoMercadoPago(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return null;
    return /(^|\.)mercadopago\.com(\.[a-z]{2})?$/.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

const ehHttps = (url: string) => {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

/** Data no formato que o Mercado Pago pede (`yyyy-MM-dd'T'HH:mm:ss.SSS±hh:mm`). */
export function dataDoMercadoPago(d: Date): string {
  return d.toISOString().replace("Z", "+00:00");
}

/**
 * Cria a preferência. `retorno` é a página para onde o pagador volta; `aviso` é o
 * nosso endereço de aviso. Fora de https (instalação local) os dois ficam de
 * fora — o Mercado Pago os recusaria —, e a conferência a cada 15 min cobre.
 */
export async function criarCobranca(
  cred: CredencialDoBanco,
  pedido: PedidoDeCobranca,
  retorno: string,
  aviso: string | null,
  buscar?: Buscar,
  agora: Date = new Date(),
): Promise<CobrancaCriada> {
  if (!Number.isInteger(pedido.valorCents) || pedido.valorCents <= 0)
    throw new ErroDoBanco("recusado", "valor inválido");
  const descricao = pedido.descricao.trim().slice(0, 200) || "Pagamento";
  const ate = new Date(agora.getTime() + Math.max(10, Math.round(pedido.validadeMinutos)) * 60_000);
  const r = await chamar(
    cred,
    "POST",
    "/checkout/preferences",
    {
      items: [
        {
          id: pedido.referencia.slice(0, 64),
          title: descricao.slice(0, 100),
          description: descricao,
          quantity: 1,
          unit_price: pedido.valorCents / 100,
          currency_id: "BRL",
        },
      ],
      external_reference: pedido.referencia.slice(0, 64),
      ...(aviso && ehHttps(aviso) && aviso.length <= 248 ? { notification_url: aviso } : {}),
      ...(ehHttps(retorno)
        ? { back_urls: { success: retorno, pending: retorno, failure: retorno }, auto_return: "approved" }
        : {}),
      expires: true,
      expiration_date_from: dataDoMercadoPago(agora),
      expiration_date_to: dataDoMercadoPago(ate),
    },
    buscar,
  );
  if (!r.ok) throw falha(r);
  const id = r.dados?.id;
  if (typeof id !== "string" || !ID_DA_PREFERENCIA.test(id)) throw new ErroDoBanco("resposta_invalida");
  const link = linkDoMercadoPago(r.dados?.init_point);
  if (!link) throw new ErroDoBanco("resposta_invalida");
  return { idNoBanco: id, link };
}

/** O estado de UM pagamento do Mercado Pago, em relação à cobrança. PURO. */
export function estadoDoPagamento(
  p: Record<string, unknown>,
  valorCents: number | null,
): EstadoDaCobranca | null {
  const status = typeof p.status === "string" ? p.status : "";
  if (status === "refunded" || status === "charged_back") return "refunded";
  if (status !== "approved") return null;
  // Pago a menor não quita a cobrança.
  const pago = typeof p.transaction_amount === "number" ? Math.round(p.transaction_amount * 100) : null;
  if (valorCents !== null && (pago === null || pago < valorCents)) return null;
  return "paid";
}

/**
 * Confere pela API se algum pagamento da nossa referência foi aprovado. Só conta
 * pagamento cujo `external_reference` é EXATAMENTE a nossa referência — a busca é
 * do lado do Mercado Pago, e um filtro ignorado não pode marcar cobrança alheia.
 */
export async function conferirCobranca(
  cred: CredencialDoBanco,
  cobranca: CobrancaParaConferir,
  buscar?: Buscar,
): Promise<Conferencia> {
  let r: Resposta;
  try {
    r = await chamar(
      cred,
      "GET",
      `/v1/payments/search?external_reference=${encodeURIComponent(cobranca.referencia)}&sort=date_created&criteria=desc&limit=30`,
      undefined,
      buscar,
    );
  } catch {
    return { estado: null, idDoPagamento: null };
  }
  const lista = r.dados?.results;
  if (!r.ok || !Array.isArray(lista)) return { estado: null, idDoPagamento: null };
  const nossos = lista
    .map((x) => x as Record<string, unknown>)
    .filter((p) => p.external_reference === cobranca.referencia);
  const pago = nossos.find((p) => estadoDoPagamento(p, cobranca.valorCents) === "paid");
  if (pago) return { estado: "paid", idDoPagamento: idDePagamento(pago.id) };
  const estornado = nossos.find((p) => estadoDoPagamento(p, null) === "refunded");
  if (estornado) return { estado: "refunded", idDoPagamento: idDePagamento(estornado.id) };
  return { estado: "pending", idDoPagamento: null };
}

function idDePagamento(v: unknown): string | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v : "";
  return ID_DE_PAGAMENTO.test(s) ? s : null;
}

/** O id do pagamento que o aviso diz — no corpo (`data.id`) ou na query (`data.id`/`id`). PURO. */
export function idDoAviso(payload: Record<string, unknown>, query: URLSearchParams): string | null {
  const tipo =
    (typeof payload.type === "string" ? payload.type : null) ?? query.get("type") ?? query.get("topic");
  if (tipo !== "payment") return null;
  const data = payload.data && typeof payload.data === "object" ? (payload.data as Record<string, unknown>) : null;
  return idDePagamento(data?.id) ?? idDePagamento(query.get("data.id")) ?? idDePagamento(query.get("id"));
}

/**
 * Confere no Mercado Pago o pagamento que o aviso cita. Aviso que não é de
 * pagamento → nada a fazer. Mercado Pago fora do ar → LANÇA (o endereço responde
 * 503 e o Mercado Pago manda de novo).
 */
export async function confirmarAviso(
  cred: CredencialDoBanco,
  payload: Record<string, unknown>,
  query: URLSearchParams,
  buscar?: Buscar,
): Promise<AvisoConfirmado> {
  const nada: AvisoConfirmado = { novoEstado: null, referencia: null, idDoPagamento: null, valorPagoCents: null };
  const id = idDoAviso(payload, query);
  if (!id) return nada;
  const r = await chamar(cred, "GET", `/v1/payments/${id}`, undefined, buscar);
  if (r.status === 404) return nada;
  if (!r.ok || !r.dados) throw new ErroDoBanco("indisponivel");
  const p = r.dados;
  const referencia = typeof p.external_reference === "string" && UUID.test(p.external_reference)
    ? p.external_reference
    : null;
  return {
    novoEstado: estadoDoPagamento(p, null),
    referencia,
    idDoPagamento: idDePagamento(p.id),
    valorPagoCents: typeof p.transaction_amount === "number" ? Math.round(p.transaction_amount * 100) : null,
  };
}
