import { env } from "@/lib/env";

const BASES_PERMITIDAS = ["https://api.asaas.com", "https://api-sandbox.asaas.com"];

/** A base do Asaas, só produção ou sandbox — a chave nunca vai para outro host. */
function baseDoAsaas(): string {
  if (!env.ASAAS_API_KEY) throw new Error("asaas_unavailable");
  const base =
    env.ASAAS_BASE_URL ||
    (env.NODE_ENV === "production" ? "https://api.asaas.com" : "https://api-sandbox.asaas.com");
  if (!BASES_PERMITIDAS.includes(base)) throw new Error("asaas_unavailable");
  return base;
}

async function chamar(
  metodo: "GET" | "POST" | "PUT" | "DELETE",
  caminho: string,
  corpo?: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; dados: Record<string, unknown> | null }> {
  const res = await fetch(`${baseDoAsaas()}${caminho}`, {
    method: metodo,
    headers: { access_token: env.ASAAS_API_KEY, "Content-Type": "application/json" },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
    // Leitura nunca do cache: o cliente da assinatura decide para quem vai a cobrança.
    ...(metodo === "GET" ? { cache: "no-store" as const } : {}),
    signal: AbortSignal.timeout(15000),
  });
  let dados: Record<string, unknown> | null = null;
  try {
    const lido = (await res.json()) as unknown;
    dados = lido && typeof lido === "object" ? (lido as Record<string, unknown>) : null;
  } catch {
    dados = null;
  }
  return { ok: res.ok, status: res.status, dados };
}

const ID_DE_ASSINATURA = /^sub_[a-zA-Z0-9_]+$/;
const ID_DE_COBRANCA = /^pay_[a-zA-Z0-9_]+$/;

export async function deleteSubscription(id: string) {
  if (!ID_DE_ASSINATURA.test(id)) throw new Error("asaas_unavailable");
  const r = await chamar("DELETE", `/v3/subscriptions/${id}`);
  // Um id do outro ambiente também retorna 404. Não tratar isso como prova
  // de cancelamento nem mudar a assinatura compartilhada com o CRM atual.
  if (!r.ok) throw new Error("asaas_cancel_failed");
  return { ok: true, deleted: true };
}

/** O cliente do Asaas dono da recorrência (a cobrança avulsa vai para ele). */
export async function clienteDaAssinatura(id: string): Promise<string> {
  if (!ID_DE_ASSINATURA.test(id)) throw new Error("asaas_unavailable");
  const r = await chamar("GET", `/v3/subscriptions/${id}`);
  const cliente = r.dados?.customer;
  if (!r.ok || typeof cliente !== "string" || !/^cus_[a-zA-Z0-9_]+$/.test(cliente))
    throw new Error("asaas_subscription_unreadable");
  return cliente;
}

/**
 * Muda o valor da recorrência. `updatePendingPayments` leva o valor novo também
 * para a cobrança do próximo período que o Asaas já gerou — é ela que deve sair
 * com o preço do plano novo (troca de plano, 0508).
 */
export async function atualizarValorDaAssinatura(id: string, valorCents: number) {
  if (!ID_DE_ASSINATURA.test(id) || !Number.isInteger(valorCents) || valorCents <= 0)
    throw new Error("asaas_unavailable");
  const r = await chamar("PUT", `/v3/subscriptions/${id}`, {
    value: valorCents / 100,
    updatePendingPayments: true,
  });
  if (!r.ok) throw new Error("asaas_update_failed");
}

/**
 * Cobrança avulsa, paga no link do Asaas. Sem boleto (decisão do dono,
 * 25/12/2026): sai no cartão quando a assinatura informada é no cartão, senão
 * no Pix. Devolve o id e o link; o link só é aceito se for do domínio do Asaas.
 */
export async function criarCobrancaAvulsa(p: {
  cliente: string;
  valorCents: number;
  vencimento: string;
  descricao: string;
  referencia: string;
  /** Assinatura de quem vai pagar: define se a cobrança sai no cartão ou no Pix. */
  assinatura?: string;
}): Promise<{ id: string; link: string }> {
  if (
    !/^cus_[a-zA-Z0-9_]+$/.test(p.cliente) ||
    !Number.isInteger(p.valorCents) ||
    p.valorCents <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(p.vencimento)
  )
    throw new Error("asaas_unavailable");
  let forma: "PIX" | "CREDIT_CARD" = "PIX";
  if (p.assinatura) {
    if (!ID_DE_ASSINATURA.test(p.assinatura)) throw new Error("asaas_unavailable");
    const atual = await chamar("GET", `/v3/subscriptions/${p.assinatura}`);
    if (!atual.ok) throw new Error("asaas_subscription_unreadable");
    if (atual.dados?.billingType === "CREDIT_CARD") forma = "CREDIT_CARD";
  }
  const r = await chamar("POST", "/v3/payments", {
    customer: p.cliente,
    billingType: forma,
    value: p.valorCents / 100,
    dueDate: p.vencimento,
    description: p.descricao.slice(0, 500),
    externalReference: p.referencia,
  });
  const id = r.dados?.id;
  const link = linkDoAsaas(r.dados?.invoiceUrl);
  if (!r.ok || typeof id !== "string" || !ID_DE_COBRANCA.test(id) || !link)
    throw new Error("asaas_payment_failed");
  return { id, link };
}

const PAGA = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);

/**
 * Alguma cobrança DA RECORRÊNCIA com vencimento a partir de `desde` (AAAA-MM-DD)
 * já foi paga? Usada para travar a desistência de uma descida de plano cuja
 * renovação, já com o preço menor, foi paga (auditoria de 21/11/2026). Falha
 * FECHADA: leitura que não fecha (erro, página que não termina) lança.
 */
export async function renovacaoPagaDesde(id: string, desde: string): Promise<boolean> {
  if (!ID_DE_ASSINATURA.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(desde))
    throw new Error("asaas_unavailable");
  const r = await chamar("GET", `/v3/subscriptions/${id}/payments?limit=100`);
  const lista = r.dados?.data;
  if (!r.ok || !Array.isArray(lista)) throw new Error("asaas_subscription_unreadable");
  const achou = lista.some((c) => {
    const cobranca = c as Record<string, unknown>;
    return (
      typeof cobranca.status === "string" &&
      PAGA.has(cobranca.status) &&
      typeof cobranca.dueDate === "string" &&
      cobranca.dueDate >= desde
    );
  });
  if (!achou && r.dados?.hasMore === true) throw new Error("asaas_subscription_unreadable");
  return achou;
}

/** Apaga uma cobrança ainda não paga. Cobrança já recebida o Asaas recusa. */
export async function apagarCobranca(id: string) {
  if (!ID_DE_COBRANCA.test(id)) throw new Error("asaas_unavailable");
  const r = await chamar("DELETE", `/v3/payments/${id}`);
  if (!r.ok) throw new Error("asaas_delete_failed");
}

const ID_DE_CLIENTE = /^cus_[a-zA-Z0-9_]+$/;

/**
 * O cliente do Asaas DESTA organização: procurado pela referência externa (o id
 * da organização) e criado se não existir. Nunca pelo CPF/CNPJ — duas empresas
 * do mesmo dono teriam a mesma pessoa no Asaas e a cobrança de uma cairia na
 * outra (o mesmo critério da página de vendas desde 03/12/2026).
 */
export async function clienteDaOrganizacao(p: {
  organizationId: string;
  nome: string;
  email: string | null;
  cpfCnpj: string | null;
  telefone: string | null;
}): Promise<string> {
  const ref = encodeURIComponent(p.organizationId);
  const achado = await chamar("GET", `/v3/customers?externalReference=${ref}&limit=1`);
  const lista = achado.dados?.data;
  if (!achado.ok || !Array.isArray(lista)) throw new Error("asaas_customer_unreadable");
  const existente = (lista[0] as Record<string, unknown> | undefined)?.id;
  if (typeof existente === "string" && ID_DE_CLIENTE.test(existente)) return existente;

  const documento = (p.cpfCnpj ?? "").replace(/\D/g, "");
  if (documento.length !== 11 && documento.length !== 14) throw new Error("asaas_cpf_cnpj_required");
  const criado = await chamar("POST", "/v3/customers", {
    name: p.nome.slice(0, 120),
    cpfCnpj: documento,
    ...(p.email ? { email: p.email } : {}),
    ...(p.telefone ? { mobilePhone: p.telefone.replace(/\D/g, "") } : {}),
    externalReference: p.organizationId,
  });
  const id = criado.dados?.id;
  if (!criado.ok || typeof id !== "string" || !ID_DE_CLIENTE.test(id))
    throw new Error("asaas_customer_failed");
  return id;
}

/**
 * Recorrência MENSAL com o valor combinado, no Pix (sem boleto, decisão do
 * dono, 25/12/2026). O Asaas manda a fatura por e-mail a cada mês. A referência externa é a organização — é por ela, e pelo
 * id da assinatura, que o aviso de pagamento acha a linha certa.
 */
export async function criarAssinaturaMensal(p: {
  cliente: string;
  valorCents: number;
  primeiroVencimento: string;
  descricao: string;
  organizationId: string;
}): Promise<string> {
  if (
    !ID_DE_CLIENTE.test(p.cliente) ||
    !Number.isInteger(p.valorCents) ||
    p.valorCents <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(p.primeiroVencimento)
  )
    throw new Error("asaas_unavailable");
  const r = await chamar("POST", "/v3/subscriptions", {
    customer: p.cliente,
    billingType: "PIX",
    value: p.valorCents / 100,
    nextDueDate: p.primeiroVencimento,
    cycle: "MONTHLY",
    description: p.descricao.slice(0, 500),
    externalReference: p.organizationId,
  });
  const id = r.dados?.id;
  if (!r.ok || typeof id !== "string" || !ID_DE_ASSINATURA.test(id))
    throw new Error("asaas_subscription_failed");
  return id;
}

/** Link da primeira fatura da recorrência (para o dono mandar ao cliente). Nulo se ainda não saiu. */
export async function linkDaPrimeiraFatura(id: string): Promise<string | null> {
  if (!ID_DE_ASSINATURA.test(id)) return null;
  const r = await chamar("GET", `/v3/subscriptions/${id}/payments?limit=1`);
  const lista = r.dados?.data;
  if (!r.ok || !Array.isArray(lista) || lista.length === 0) return null;
  return linkDoAsaas((lista[0] as Record<string, unknown>).invoiceUrl);
}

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
