/**
 * Adaptador da INFINITEPAY para a cobrança pelo agente — com a InfiniteTag
 * (`handle`) DO CLIENTE, colada em Configurações › Pagamentos.
 *
 * A cobrança é um link do Checkout Integrado (`POST /links`): Pix ou cartão, na
 * página da InfinitePay. A nossa referência vai em `order_nsu`, e o aviso vai no
 * próprio link (`webhook_url`), porque a InfinitePay não tem cadastro de aviso na
 * conta.
 *
 * ⚠️ O aviso da InfinitePay NÃO TEM ASSINATURA (a própria documentação manda
 * confirmar cada aviso em `/payment_check`). Então o corpo do aviso nunca vale
 * sozinho: com o `transaction_nsu` e o `invoice_slug` que ele traz, perguntamos à
 * InfinitePay, com a InfiniteTag da organização e o NOSSO `order_nsu`, se aquele
 * pagamento existe, foi pago e por quanto. Só a resposta dela muda a cobrança.
 *
 * Limites conhecidos (documentados na tela e no MAPA):
 *   · sem API Key, o link da InfinitePay não vence; o vencimento de 24 h é nosso
 *     (passado o prazo, a cobrança vira "vencida", e um pagamento atrasado ainda
 *     a leva a "paga" — a transição vencida → paga existe para isso);
 *   · a conferência só acontece pelo aviso: sem `transaction_nsu`/`slug` não há
 *     como perguntar. Se a InfinitePay não conseguir entregar o aviso, ela o
 *     reenvia (todo status fora de 2xx é reenviado);
 *   · estorno não é conferível por `payment_check`, então não é lido daqui.
 *
 * Fontes (infinitepay.io/checkout-documentacao e ajuda.infinitepay.io, lidas em
 * 15/12/2026): `POST https://api.checkout.infinitepay.io/links` (handle, items com
 * price em centavos e mínimo de 100, order_nsu, redirect_url, webhook_url) e
 * `POST /payment_check` (handle, order_nsu, transaction_nsu, slug → success,
 * paid, amount, paid_amount). A resposta do link traz `url`.
 */
import { ErroDoBanco } from "./erro";
import type {
  AvisoConfirmado,
  CobrancaCriada,
  CobrancaParaConferir,
  Conferencia,
  CredencialDoBanco,
  PedidoDeCobranca,
} from "./tipos";

const BASE = "https://api.checkout.infinitepay.io";

export type Buscar = typeof fetch;

/** A InfiniteTag: letras, números, ponto, hífen e sublinhado, sem o `$`. */
const HANDLE = /^[a-z0-9][a-z0-9_.-]{1,39}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODIGO = /^[A-Za-z0-9_-]{1,120}$/;

/** Limpa o que a pessoa colou: tira `$`, espaços e um link inteiro da InfiniteTag. */
export function normalizarHandle(bruto: string): string | null {
  let s = bruto.trim();
  const doLink = /infinitepay\.io\/([^/?#\s]+)/i.exec(s);
  if (doLink?.[1]) s = doLink[1];
  s = s.replace(/^\$/, "").trim();
  return HANDLE.test(s) ? s.toLowerCase() : null;
}

/** Não há rota de "quem sou eu" sem API Key: confere o formato da InfiniteTag. */
export async function conferirChave(cred: CredencialDoBanco): Promise<void> {
  if (!normalizarHandle(cred.chave)) throw new ErroDoBanco("chave_recusada");
}

async function postar(
  caminho: string,
  corpo: Record<string, unknown>,
  buscar: Buscar = fetch,
): Promise<{ ok: boolean; status: number; dados: Record<string, unknown> | null }> {
  let res: Response;
  try {
    res = await buscar(`${BASE}${caminho}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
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

/** O link só é aceito se for da InfinitePay, em https. */
export function linkDaInfinitePay(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return null;
    return u.hostname === "infinitepay.io" || u.hostname.endsWith(".infinitepay.io") ? u.toString() : null;
  } catch {
    return null;
  }
}

const ehHttps = (url: string | null) => {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

export async function criarCobranca(
  cred: CredencialDoBanco,
  pedido: PedidoDeCobranca,
  retorno: string,
  aviso: string | null,
  buscar?: Buscar,
): Promise<CobrancaCriada> {
  const handle = normalizarHandle(cred.chave);
  if (!handle) throw new ErroDoBanco("chave_recusada");
  if (!Number.isInteger(pedido.valorCents) || pedido.valorCents < 100)
    throw new ErroDoBanco("recusado", "valor inválido");
  if (!UUID.test(pedido.referencia)) throw new ErroDoBanco("recusado", "referência inválida");
  const descricao = pedido.descricao.trim().slice(0, 200) || "Pagamento";
  const r = await postar(
    "/links",
    {
      handle,
      order_nsu: pedido.referencia,
      items: [{ quantity: 1, price: pedido.valorCents, description: descricao }],
      ...(ehHttps(retorno) ? { redirect_url: retorno } : {}),
      ...(ehHttps(aviso) ? { webhook_url: aviso } : {}),
    },
    buscar,
  );
  if (!r.ok) {
    if (r.status === 401 || r.status === 403 || r.status === 404) throw new ErroDoBanco("chave_recusada");
    if (r.status >= 500 || r.status === 429) throw new ErroDoBanco("indisponivel");
    const msg = typeof r.dados?.message === "string" ? r.dados.message.slice(0, 300) : null;
    throw new ErroDoBanco("recusado", msg);
  }
  const link = linkDaInfinitePay(r.dados?.url) ?? linkDaInfinitePay(r.dados?.link);
  if (!link) throw new ErroDoBanco("resposta_invalida");
  // O id da cobrança NA InfinitePay é o nosso order_nsu (a resposta só traz o link).
  return { idNoBanco: pedido.referencia, link };
}

/**
 * Sem o `transaction_nsu` e o `slug`, que só chegam no aviso, a InfinitePay não
 * deixa perguntar. A conferência periódica devolve "pendente" — o que deixa o
 * vencimento local seguir —, e o aviso (reenviado pela InfinitePay até dar 2xx)
 * é quem traz o pagamento.
 */
export async function conferirCobranca(): Promise<Conferencia> {
  return { estado: "pending", idDoPagamento: null };
}

function texto(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return typeof v === "string" && CODIGO.test(v.trim()) ? v.trim() : null;
}

/**
 * Confere o aviso na InfinitePay. Aviso sem os três códigos → nada a fazer.
 * InfinitePay fora do ar → LANÇA (o endereço responde 503 e ela reenvia).
 */
export async function confirmarAviso(
  cred: CredencialDoBanco,
  payload: Record<string, unknown>,
  buscar?: Buscar,
): Promise<AvisoConfirmado> {
  const nada: AvisoConfirmado = { novoEstado: null, referencia: null, idDoPagamento: null, valorPagoCents: null };
  const handle = normalizarHandle(cred.chave);
  const pedido = typeof payload.order_nsu === "string" && UUID.test(payload.order_nsu) ? payload.order_nsu : null;
  const transacao = texto(payload.transaction_nsu);
  const slug = texto(payload.invoice_slug) ?? texto(payload.slug);
  if (!handle || !pedido || !transacao || !slug) return nada;

  const r = await postar(
    "/payment_check",
    { handle, order_nsu: pedido, transaction_nsu: transacao, slug },
    buscar,
  );
  if (!r.ok || !r.dados) {
    if (r.status >= 400 && r.status < 500) return { ...nada, referencia: pedido };
    throw new ErroDoBanco("indisponivel");
  }
  const d = r.dados;
  const pago = d.success === true && d.paid === true;
  // A InfinitePay fala em CENTAVOS (o `price` do link é em centavos). Número com
  // casas decimais só pode ser reais — converte em vez de comparar errado.
  const bruto = typeof d.paid_amount === "number" ? d.paid_amount : typeof d.amount === "number" ? d.amount : null;
  const valor = bruto === null ? null : Number.isInteger(bruto) ? bruto : Math.round(bruto * 100);
  return {
    novoEstado: pago ? "paid" : null,
    referencia: pedido,
    idDoPagamento: transacao.slice(0, 120),
    valorPagoCents: valor,
  };
}

export type { CobrancaParaConferir };
