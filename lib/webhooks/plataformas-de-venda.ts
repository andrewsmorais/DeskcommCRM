/**
 * Avisos das plataformas de venda (Kiwify, Cakto, Hotmart, Kirvano) na rota pública de captação
 * (`/api/v1/webhooks/in/[token]`) — PURO, sem I/O.
 *
 * As duas mandam o comprador ANINHADO (`Customer.mobile`, `data.customer.phone`
 * ou `data.customerCellphone`), que o mapeador genérico descarta por desenho
 * (ele só lê chave de topo). Este adaptador entra antes dele, no mesmo molde
 * de `respondi.ts` e `rdstation.ts`, e devolve:
 *   - o comprador (nome, telefone E.164, e-mail);
 *   - o EVENTO normalizado (`compra_aprovada`, `carrinho_abandonado`...), que
 *     escolhe a etapa do negócio por nome (`etapaDoEvento`);
 *   - a chave do PEDIDO (`kiwify:<order_id>`), que faz o mesmo pedido ser UM
 *     negócio que anda de etapa — decisão do dono do produto, 23/10/2026;
 *   - campos do negócio que viram variáveis do chatbot: `produto`,
 *     `link_checkout`, `valor`, `evento_da_venda`, `plataforma`, `id_do_pedido`.
 *
 * Os nomes de campo vêm da documentação pública de cada plataforma e das
 * variações que elas usam entre eventos; o que não for achado fica de fora,
 * nunca inventado.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { normalizePhoneBR, type MappedLead } from "./inbound";

/** Minúsculas, sem acento, espaços colapsados (nome de etapa e chave de carrinho). */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export type PlataformaDeVenda =
  | "kiwify"
  | "cakto"
  | "hotmart"
  | "kirvano"
  // Lojas (lib/webhooks/lojas.ts): o aviso de cada uma tem formato próprio.
  | "shopify"
  | "woocommerce"
  | "yampi"
  | "cartpanda"
  // Formato ChatAI: qualquer sistema que monte o aviso com os nossos nomes de
  // campo (Wix pelas Automações, Make, Zapier, n8n).
  | "loja";

export const EVENTOS_DA_VENDA = [
  "carrinho_abandonado",
  "aguardando_pagamento",
  "compra_aprovada",
  "compra_recusada",
  "reembolso",
  "chargeback",
  "assinatura_cancelada",
  "assinatura_atrasada",
  "assinatura_renovada",
  "pagamento_expirado",
] as const;
export type EventoDaVenda = (typeof EVENTOS_DA_VENDA)[number];

/** Como cada plataforma chama cada evento (nome do gatilho ou status do pedido). */
const SINONIMOS: Record<EventoDaVenda, string[]> = {
  carrinho_abandonado: [
    "carrinho_abandonado",
    "abandoned_cart",
    "abandoned",
    "checkout_abandonment",
    "abandonment",
    // Hotmart, "Abandono de carrinho".
    "purchase_out_of_shopping_cart",
  ],
  aguardando_pagamento: [
    "boleto_gerado",
    "pix_gerado",
    "picpay_gerado",
    "billet_created",
    "pix_created",
    "waiting_payment",
    "pending",
    // Hotmart: boleto ou Pix gerado e ainda não pago.
    "purchase_billet_printed",
  ],
  compra_aprovada: [
    "compra_aprovada",
    "order_approved",
    "purchase_approved",
    "paid",
    "approved",
    "purchase_complete",
  ],
  compra_recusada: [
    "compra_recusada",
    "order_rejected",
    "purchase_refused",
    "refused",
    "rejected",
    "purchase_canceled",
  ],
  reembolso: ["compra_reembolsada", "order_refunded", "refund", "refunded", "purchase_refunded"],
  chargeback: ["chargeback", "chargedback", "purchase_chargeback"],
  assinatura_cancelada: ["subscription_canceled", "subscription_cancelled"],
  assinatura_atrasada: ["subscription_late", "purchase_delayed"],
  assinatura_renovada: ["subscription_renewed"],
  // Pix ou boleto que venceu sem pagamento (Hotmart `PURCHASE_EXPIRED`).
  pagamento_expirado: ["purchase_expired", "expired"],
};

/**
 * Kirvano: o `event` da raiz do aviso, pela documentação pública
 * (help.kirvano.com, "Exemplos de requisições Webhook", lida em 30/12/2026).
 * Mapa próprio, e não os sinônimos acima: é ele que RECONHECE a Kirvano, e um
 * nome solto lá faria o aviso de outra plataforma cair aqui. `null` = evento
 * conhecido que não move o negócio (troca de plano da assinatura).
 */
const EVENTOS_DA_KIRVANO: Record<string, EventoDaVenda | null> = {
  ABANDONED_CART: "carrinho_abandonado",
  PIX_GENERATED: "aguardando_pagamento",
  BANK_SLIP_GENERATED: "aguardando_pagamento",
  PICPAY_GENERATED: "aguardando_pagamento",
  NUPAY_GENERATED: "aguardando_pagamento",
  PIX_EXPIRED: "pagamento_expirado",
  BANK_SLIP_EXPIRED: "pagamento_expirado",
  PICPAY_EXPIRED: "pagamento_expirado",
  NUPAY_EXPIRED: "pagamento_expirado",
  SALE_APPROVED: "compra_aprovada",
  SALE_REFUSED: "compra_recusada",
  SALE_REFUNDED: "reembolso",
  SALE_CHARGEBACK: "chargeback",
  // MED: a contestação do Pix no banco.
  SALE_MED: "chargeback",
  SUBSCRIPTION_RENEWED: "assinatura_renovada",
  // Vem com `status: PENDING`: a renovação venceu sem pagamento.
  SUBSCRIPTION_EXPIRED: "assinatura_atrasada",
  SUBSCRIPTION_CANCELED: "assinatura_cancelada",
  SUBSCRIPTION_PLAN_CHANGED: null,
};

export function eventoDaVenda(bruto: unknown): EventoDaVenda | null {
  if (typeof bruto !== "string") return null;
  const v = bruto.trim().toLowerCase();
  // O nome canônico vale por si: o formato ChatAI (Wix, Make, Zapier e a
  // Nuvemshop) manda exatamente `aguardando_pagamento`, `reembolso`… — e seis
  // dos dez não constavam dos próprios sinônimos, então o aviso era descartado
  // (medido: `lib/webhooks/lojas.test.ts`, "aceita todo nome canônico").
  for (const evento of EVENTOS_DA_VENDA)
    if (evento === v || SINONIMOS[evento].includes(v)) return evento;
  return null;
}

/**
 * Nomes de etapa (já normalizados: minúscula, sem acento) que recebem cada
 * evento. O dono do funil só precisa ter uma etapa com um destes nomes.
 */
export const ETAPAS_DO_EVENTO: Record<EventoDaVenda, string[]> = {
  carrinho_abandonado: [
    "carrinho abandonado",
    "abandonou o carrinho",
    "abandono de carrinho",
    "carrinho",
  ],
  aguardando_pagamento: [
    "aguardando pagamento",
    "pix gerado",
    "boleto gerado",
    "pagamento pendente",
    "aguardando",
  ],
  compra_aprovada: [
    "pago",
    "compra aprovada",
    "venda aprovada",
    "aprovado",
    "pagamento aprovado",
    "pedido pago",
    "cliente",
  ],
  compra_recusada: ["compra recusada", "pagamento recusado", "recusado"],
  reembolso: ["reembolsado", "reembolso", "estornado"],
  chargeback: ["chargeback", "contestado"],
  assinatura_cancelada: ["assinatura cancelada", "cancelado"],
  assinatura_atrasada: ["assinatura atrasada", "atrasado", "inadimplente"],
  assinatura_renovada: ["assinatura renovada", "renovado"],
  pagamento_expirado: ["pagamento expirado", "expirado", "pix expirado", "boleto vencido"],
};

/** A etapa do funil que recebe o evento, pelo nome; null = fica onde está (ou na etapa padrão). */
export function etapaDoEvento(
  evento: EventoDaVenda | null,
  etapas: { id: string; name: string; is_won?: boolean; is_archived?: boolean }[],
): string | null {
  if (!evento) return null;
  const ativas = etapas.filter((e) => !e.is_archived);
  const nomes = ETAPAS_DO_EVENTO[evento];
  for (const nome of nomes) {
    const achada = ativas.find((e) => normalizar(e.name) === nome);
    if (achada) return achada.id;
  }
  // Venda paga num funil cuja etapa de ganho tem outro nome ("Fechou",
  // "Vendido"): é a etapa de ganho, e deixar o negócio parado mantinha o
  // lembrete de pagamento falando com quem já pagou.
  if (evento === "compra_aprovada") return ativas.find((e) => e.is_won)?.id ?? null;
  return null;
}

type Objeto = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Objeto =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** O primeiro valor simples (texto ou número) entre os caminhos. */
function primeiro(raiz: unknown, caminhos: string[]): string | null {
  for (const caminho of caminhos) {
    let atual: unknown = raiz;
    for (const parte of caminho.split(".")) atual = ehObjeto(atual) ? atual[parte] : undefined;
    if (typeof atual === "string" && atual.trim()) return atual.trim();
    if (typeof atual === "number" && Number.isFinite(atual)) return String(atual);
  }
  return null;
}

export function detectarPlataforma(payload: Objeto): PlataformaDeVenda | null {
  // Kirvano: tudo na RAIZ, com `sale_id` (venda) ou `checkout_id` (carrinho).
  if (
    typeof payload.event === "string" &&
    Object.hasOwn(EVENTOS_DA_KIRVANO, payload.event) &&
    !ehObjeto(payload.data) &&
    (typeof payload.sale_id === "string" || typeof payload.checkout_id === "string")
  )
    return "kirvano";
  // Hotmart (webhook 2.0.0): { event: "PURCHASE_…", data: { buyer, product, purchase } }.
  // Vem ANTES da Cakto: "PURCHASE_APPROVED" também é sinônimo de compra aprovada
  // e o envelope é parecido — o que separa é o `data.buyer`.
  if (
    typeof payload.event === "string" &&
    /^PURCHASE_[A-Z_]+$/.test(payload.event) &&
    ehObjeto(payload.data) &&
    ehObjeto(payload.data.buyer)
  )
    return "hotmart";
  // Cakto: envelope { secret?, event, data: {...} }.
  if (typeof payload.event === "string" && ehObjeto(payload.data) && eventoDaVenda(payload.event))
    return "cakto";
  // Kiwify: pedido com status/gatilho e o comprador em `Customer`; ou o
  // carrinho abandonado, que vem plano, com o link do checkout.
  if (
    (typeof payload.webhook_event_type === "string" || typeof payload.order_status === "string") &&
    ehObjeto(payload.Customer)
  )
    return "kiwify";
  if (
    typeof payload.checkout_link === "string" &&
    (payload.status === "abandoned" || payload.product_name)
  )
    return "kiwify";
  return null;
}

export type AvisoDeVenda = MappedLead & {
  plataforma: PlataformaDeVenda;
  evento: EventoDaVenda | null;
  /** `plataforma:pedido` — o mesmo pedido é sempre o mesmo negócio. */
  externalId: string | null;
  /** O carrinho abandonado da mesma pessoa e produto, para a compra herdar o negócio dele. */
  chaveDoCarrinho: string | null;
  /** Valor em centavos, quando a plataforma manda o preço em reais. */
  valorEmCentavos: number | null;
};

/** "R$ 1.297,90" com espaço comum — o Intl põe um espaço inseparável que vira lixo em alguns WhatsApp. */
export function emReais(centavos: number): string {
  const [inteiro = "0", fracao = "00"] = (centavos / 100).toFixed(2).split(".");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${fracao}`;
}

/** "199.90", "R$ 199,90" ou "R$ 1.299,90" → centavos; null quando não é número. */
export function centavosDoTexto(bruto: string | null): number | null {
  if (bruto === null) return null;
  let t = bruto.replace(/[^\d.,-]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return t && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/**
 * Kirvano manda a lista de produtos. Vale o principal, sem os adicionais
 * (`is_order_bump`): o carrinho e a compra precisam dar o MESMO nome, que é a
 * chave que faz a compra herdar o negócio do carrinho.
 */
function produtoPrincipal(produtos: unknown): Objeto | null {
  if (!Array.isArray(produtos)) return null;
  const itens = produtos.filter(ehObjeto);
  return itens.find((p) => p.is_order_bump !== true) ?? itens[0] ?? null;
}

export function chave(...partes: (string | null)[]): string {
  return partes
    .map((p) => normalizar(p ?? "").replace(/\s+/g, "-"))
    .join(":")
    .slice(0, 255);
}

/**
 * Telefone do comprador da Hotmart: `buyer.checkout_phone`, com o DDD em
 * `buyer.checkout_phone_code` (só para comprador brasileiro) quando o número
 * vem sem ele. null quando não é Hotmart ou não há telefone.
 */
function telefoneDaHotmart(d: Objeto): string | null {
  const numero = primeiro(d, ["buyer.checkout_phone"]);
  if (!numero) return null;
  const ddd = primeiro(d, ["buyer.checkout_phone_code"]);
  const digitos = numero.replace(/\D/g, "");
  return ddd && digitos.length <= 9 ? `${ddd}${digitos}` : numero;
}

export function mapearAvisoDeVenda(payload: Objeto): AvisoDeVenda | null {
  const plataforma = detectarPlataforma(payload);
  if (!plataforma) return null;

  const d: Objeto =
    (plataforma === "cakto" || plataforma === "hotmart") && ehObjeto(payload.data)
      ? payload.data
      : payload;
  const evento =
    plataforma === "kirvano"
      ? EVENTOS_DA_KIRVANO[String(payload.event)] ?? null
      : plataforma === "cakto" || plataforma === "hotmart"
      ? eventoDaVenda(payload.event)
      : (eventoDaVenda(payload.webhook_event_type) ??
        eventoDaVenda(payload.order_status) ??
        (typeof payload.checkout_link === "string" && !payload.order_id
          ? "carrinho_abandonado"
          : null));

  const nome = primeiro(d, [
    "Customer.full_name",
    "Customer.first_name",
    "customer.name",
    "customerName",
    "buyer.name",
    "name",
  ]);
  const telefoneBruto =
    telefoneDaHotmart(d) ??
    primeiro(d, [
      "Customer.mobile",
      "Customer.phone",
      "customer.phone",
      "customer.cellphone",
      "customer.phone_number",
      "customerCellphone",
      "buyer.phone",
      "phone",
      "mobile",
    ]);
  const email = primeiro(d, [
    "Customer.email",
    "customer.email",
    "customerEmail",
    "buyer.email",
    "email",
  ]);
  const produto = primeiro(plataforma === "kirvano" ? { product: produtoPrincipal(d.products) } : d, [
    "Product.product_name",
    "product.name",
    "product_name",
    "offer.name",
  ]);
  const pedido = primeiro(d, ["order_id", "purchase.transaction", "sale_id", "id", "refId", "order.id"]);
  // Hotmart não manda link do checkout; manda o do boleto quando há boleto.
  const link = primeiro(d, [
    "checkout_link",
    "checkoutUrl",
    "checkout_url",
    "paymentUrl",
    "purchase.payment.billet_url",
  ]);
  // O Pix copia e cola da compra pendente (Hotmart): é o que a recuperação manda.
  const pix =
    plataforma === "hotmart"
      ? primeiro(d, ["purchase.payment.pix_code"])
      : plataforma === "kirvano" && payload.event === "PIX_GENERATED"
        ? primeiro(d, ["payment.qrcode"])
        : null;
  // Cakto manda o preço em reais (`offer.price: 97.9`, `amount`). Kiwify manda
  // valores em centavos em campos que mudam entre eventos — não adivinhamos.
  const reais =
    plataforma === "cakto" ? primeiro(d, ["amount", "offer.price", "baseAmount"]) : null;
  const valor =
    plataforma === "kirvano"
      ? centavosDoTexto(primeiro(d, ["total_price"]))
      : reais !== null && Number.isFinite(Number(reais))
        ? Math.round(Number(reais) * 100)
        : null;
  const telefone = normalizePhoneBR(telefoneBruto);

  const custom_fields: Record<string, string> = { plataforma };
  if (evento) custom_fields.evento_da_venda = evento;
  if (produto) custom_fields.produto = produto.slice(0, 200);
  if (link) custom_fields.link_checkout = link.slice(0, 500);
  if (pix) custom_fields.pix_copia_e_cola = pix.slice(0, 600);
  if (pedido && evento !== "carrinho_abandonado") custom_fields.id_do_pedido = pedido.slice(0, 120);
  if (valor !== null) custom_fields.valor = emReais(valor);

  const chaveDoCarrinho =
    telefone || email ? `${plataforma}:carrinho:${chave(telefone ?? email, produto)}` : null;
  const externalId =
    evento === "carrinho_abandonado"
      ? chaveDoCarrinho
      : pedido
        ? `${plataforma}:${pedido}`.slice(0, 255)
        : null;

  return {
    name: nome,
    phone: telefone,
    email: email ? email.toLowerCase() : null,
    custom_fields,
    source_metadata: {},
    plataforma,
    evento,
    externalId,
    chaveDoCarrinho: evento === "carrinho_abandonado" ? null : chaveDoCarrinho,
    valorEmCentavos: valor,
  };
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * A plataforma não manda o `X-ChatAI-Signature` da rota, então cada uma se
 * prova do jeito dela, com o segredo da fonte de captação:
 *   - Cakto: o campo `secret` do corpo é o segredo do webhook;
 *   - Kiwify: o parâmetro `?signature=` da URL é o HMAC-SHA1 do corpo cru com
 *     o token do webhook;
 *   - Hotmart: o cabeçalho `X-HOTMART-HOTTOK` é o token da conta, que vai
 *     cadastrado como segredo da fonte;
 *   - Kirvano: o cabeçalho `Security-Token` é o token digitado no webhook dela.
 */
export function avisoDaPlataformaAutentico(
  rawBody: string,
  payload: Record<string, unknown>,
  assinaturaNaUrl: string | null,
  segredo: string,
  hottok: string | null = null,
  tokenDaKirvano: string | null = null,
): boolean {
  const plataforma = detectarPlataforma(payload);
  if (plataforma === "hotmart") return !!hottok && iguais(hottok.trim(), segredo);
  if (plataforma === "kirvano") return !!tokenDaKirvano && iguais(tokenDaKirvano.trim(), segredo);
  if (plataforma === "cakto")
    return typeof payload.secret === "string" && iguais(payload.secret, segredo);
  if (plataforma === "kiwify" && assinaturaNaUrl) {
    const esperado = createHmac("sha1", segredo).update(rawBody).digest("hex");
    return iguais(esperado, assinaturaNaUrl.trim().toLowerCase());
  }
  return false;
}
