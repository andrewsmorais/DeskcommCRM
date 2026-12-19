/**
 * LINKS DE PRODUTO (0592) — para quem vende na Kiwify, Cakto, Hotmart ou Kirvano,
 * ou cobra pelo link de pagamento da Stone ou da Ton (0594).
 *
 * Essas plataformas não criam link com valor livre pela API: cada produto tem o
 * link de checkout dele, com preço fixo. Então a empresa cola os links em
 * Configurações › Pagamentos, e o agente manda o link do produto que o cliente
 * escolheu (ferramenta `enviar_link_do_produto`). O preço é o da empresa — o
 * modelo não escolhe valor nenhum.
 *
 * A confirmação do pagamento NÃO mora aqui: ela vem pelo aviso de venda que a
 * plataforma manda para o CRM (Conexões › webhook de entrada,
 * `lib/webhooks/plataformas-de-venda.ts`), que leva o negócio a "Pago". A
 * Kirvano ainda não tem esse aviso lido pelo CRM (o formato dela não é público);
 * a tela diz isso. Stone e Ton também não: o link delas é criado à mão no app da
 * conta, sem aviso de venda para o CRM, então a confirmação é manual.
 *
 * Tudo pelo service role, sempre com `organization_id` no filtro.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const PLATAFORMAS_DE_PRODUTO = ["kiwify", "cakto", "hotmart", "kirvano", "stone", "ton"] as const;
export type PlataformaDeProduto = (typeof PLATAFORMAS_DE_PRODUTO)[number];

export const NOME_DA_PLATAFORMA: Record<PlataformaDeProduto, string> = {
  kiwify: "Kiwify",
  cakto: "Cakto",
  hotmart: "Hotmart",
  kirvano: "Kirvano",
  stone: "Stone",
  ton: "Ton",
};

/** Plataformas cujo aviso de venda o CRM já lê (o negócio vai a "Pago" sozinho). */
export const CONFIRMA_SOZINHO: Record<PlataformaDeProduto, boolean> = {
  kiwify: true,
  cakto: true,
  hotmart: true,
  kirvano: false,
  stone: false,
  ton: false,
};

/**
 * Os domínios do checkout de cada plataforma. Link de outro domínio é recusado.
 *
 * Stone e Ton (o mesmo grupo, com o Pagar.me) não publicam o endereço exato do
 * link que o app gera; por isso as duas aceitam os três domínios do grupo, e só
 * eles. Um link fora disso é recusado com a mensagem da tela.
 */
const GRUPO_STONE = ["stone.com.br", "ton.com.br", "pagar.me"] as const;

const DOMINIOS: Record<PlataformaDeProduto, readonly string[]> = {
  kiwify: ["kiwify.com.br", "kiwify.app", "kiwify.com"],
  cakto: ["cakto.com.br"],
  hotmart: ["hotmart.com"],
  kirvano: ["kirvano.com"],
  stone: GRUPO_STONE,
  ton: GRUPO_STONE,
};

/** Máximo de produtos por empresa (é o que cabe na descrição da ferramenta). */
export const MAXIMO_DE_PRODUTOS = 30;

export interface LinkDeProduto {
  id: string;
  plataforma: PlataformaDeProduto;
  nome: string;
  precoCents: number;
  link: string;
}

/** O link é https e do domínio da plataforma? Devolve o link limpo, ou null. PURO. */
export function linkDaPlataforma(plataforma: PlataformaDeProduto, bruto: string): string | null {
  try {
    const u = new URL(bruto.trim());
    if (u.protocol !== "https:" || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    const ok = DOMINIOS[plataforma].some((d) => host === d || host.endsWith(`.${d}`));
    return ok ? u.toString() : null;
  } catch {
    return null;
  }
}

type Linha = {
  id: string;
  platform: PlataformaDeProduto;
  name: string;
  price_cents: number | string;
  checkout_url: string;
};

const COLUNAS = "id, platform, name, price_cents, checkout_url";

function paraLink(l: Linha): LinkDeProduto {
  return {
    id: l.id,
    plataforma: l.platform,
    nome: l.name,
    precoCents: Number(l.price_cents),
    link: l.checkout_url,
  };
}

/** Os links da organização, em ordem de nome. Erro de leitura → lista vazia. */
export async function linksDaOrganizacao(admin: SupabaseClient, organizationId: string): Promise<LinkDeProduto[]> {
  const { data, error } = await admin
    .from("payment_product_links")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .order("name", { ascending: true })
    .limit(MAXIMO_DE_PRODUTOS);
  if (error || !data) return [];
  return (data as Linha[]).map(paraLink);
}

/** Um link da organização pelo id — o id vem do modelo, então é conferido aqui. */
export async function linkDaOrganizacao(
  admin: SupabaseClient,
  organizationId: string,
  id: string,
): Promise<LinkDeProduto | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { data, error } = await admin
    .from("payment_product_links")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return paraLink(data as Linha);
}
