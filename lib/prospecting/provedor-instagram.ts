/**
 * PROSPECÇÃO PELO INSTAGRAM — pela Apify, com a MESMA chave da Apify da
 * organização (pedido do dono, 15/12/2026; a prospecção é só da empresa do
 * dono, pelo extra `prospeccao`).
 *
 * ─── O QUE BUSCA ───────────────────────────────────────────────────────────
 *
 * O actor oficial `apify/instagram-scraper` no modo de busca de PERFIS: a
 * palavra do nicho + a cidade viram o termo ("dentista Goiânia"), e cada perfil
 * encontrado volta com os detalhes (`resultsType: "details"`). Nada é postado,
 * seguido nem curtido: é leitura pública.
 *
 * ─── DE ONDE SAI O TELEFONE ────────────────────────────────────────────────
 *
 * O Instagram nem sempre mostra telefone. Em ordem:
 *   1. o contato comercial, quando o actor o devolve (os nomes variam entre
 *      versões do actor: `businessPhoneNumber`, `publicPhoneNumber`,
 *      `contactPhoneNumber`, `public_phone_number`…);
 *   2. o link do WhatsApp no site do perfil ou na bio (`wa.me/…`,
 *      `api.whatsapp.com/send?phone=…`);
 *   3. um número de telefone escrito na bio.
 * Perfil sem número nenhum entra na lista SEM telefone — e a esteira já não
 * aborda quem não tem número (`normalizeProspect` devolve `phone: null`).
 *
 * ─── O FORMATO DE SAÍDA ────────────────────────────────────────────────────
 *
 * Os mesmos nomes que `normalizeProspect()` (`schema.ts`) já lê para o Google
 * Maps — `title`, `placeId`, `phone`, `website`, `categoryName`, `url` —, como
 * a Scavio faz. A chave do candidato é `ig:<usuário>`, que não colide com um
 * `placeId` do Google.
 *
 * ⚠️ NÃO MEDIDO contra a Apify real nesta máquina (a rede daqui não alcança
 * `api.apify.com`): o leitor é tolerante de propósito (aceita os nomes de campo
 * das versões conhecidas do actor) e a prova é por amostra em
 * `provedor-instagram.test.ts`. Conferir com a chave do dono na primeira busca.
 */
import { z } from "zod";

import { providerRequest, type OpcoesDaBusca } from "./provider";
import type { DadosDaExecucao, ProvedorDeBusca } from "./provedor";
import type { SearchInput } from "./schema";

export const ACTOR_DO_INSTAGRAM = "apify~instagram-scraper";

const runSchema = z.object({
  data: z.object({
    id: z.string(),
    status: z.string(),
    defaultDatasetId: z.string().optional(),
    usageTotalUsd: z.number().optional(),
  }),
});

/** O termo da busca: o nicho e a cidade juntos, do jeito que uma pessoa digitaria no Instagram. */
export function termoDoInstagram(input: Pick<SearchInput, "niche" | "location">): string {
  return `${input.niche} ${input.location}`.replace(/\s+/g, " ").trim().slice(0, 120);
}

const txt = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function primeiro(item: Record<string, unknown>, chaves: readonly string[]): string | null {
  for (const c of chaves) {
    const v = item[c];
    const s = txt(v) ?? (typeof v === "number" && Number.isFinite(v) ? String(v) : null);
    if (s) return s;
  }
  return null;
}

/** Os links do perfil: o site (`externalUrl`) e a lista nova (`externalUrls`, com `url` em cada item). */
function linksDoPerfil(item: Record<string, unknown>): string[] {
  const links: string[] = [];
  const unico = primeiro(item, ["externalUrl", "external_url", "website"]);
  if (unico) links.push(unico);
  const lista = item.externalUrls ?? item.bioLinks ?? item.bio_links;
  if (Array.isArray(lista)) {
    for (const l of lista.slice(0, 10)) {
      const u = txt(l) ?? (l && typeof l === "object" ? txt((l as Record<string, unknown>).url) : null);
      if (u) links.push(u);
    }
  }
  return links;
}

/** O número de um link do WhatsApp (`wa.me/5562…`, `api.whatsapp.com/send?phone=…`), ou `null`. */
export function telefoneDoLinkDoWhatsapp(link: string): string | null {
  const wa = /(?:^|\/\/|\s)(?:www\.)?wa\.me\/\+?(\d{10,15})/i.exec(link);
  if (wa?.[1]) return `+${wa[1]}`;
  const api = /whatsapp\.com\/send\/?\?(?:[^#\s]*&)?phone=\+?(\d{10,15})/i.exec(link);
  if (api?.[1]) return `+${api[1]}`;
  return null;
}

/**
 * Um telefone brasileiro escrito na bio: "(62) 98877-1234", "62 3333-4444",
 * "+55 62 98877-1234". Exige DDD — número solto de 8 dígitos não tem como
 * virar WhatsApp sem adivinhar a cidade, e adivinhar é proibido aqui.
 */
export function telefoneDaBio(bio: string): string | null {
  const m = /(?:\+?55[\s.-]?)?\(?\b([1-9]\d)\)?[\s.-]?(9?\d{4})[\s.-]?(\d{4})\b/.exec(bio);
  if (!m) return null;
  const [, ddd, meio, fim] = m;
  return `+55${ddd}${meio}${fim}`;
}

/** O telefone do perfil, pela ordem do cabeçalho: contato comercial › link do WhatsApp › bio. */
export function telefoneDoPerfil(item: Record<string, unknown>): string | null {
  const comercial = primeiro(item, [
    "businessPhoneNumber",
    "business_phone_number",
    "publicPhoneNumber",
    "public_phone_number",
    "contactPhoneNumber",
    "contact_phone_number",
    "phone",
  ]);
  if (comercial) {
    const codigo = primeiro(item, ["publicPhoneCountryCode", "public_phone_country_code", "businessPhoneCountryCode"]);
    const digitos = comercial.replace(/\D/g, "");
    if (comercial.trim().startsWith("+")) return `+${digitos}`;
    if (codigo && !digitos.startsWith(codigo.replace(/\D/g, ""))) return `+${codigo.replace(/\D/g, "")}${digitos}`;
    return comercial;
  }
  const bio = primeiro(item, ["biography", "bio"]) ?? "";
  for (const l of [...linksDoPerfil(item), bio]) {
    const n = telefoneDoLinkDoWhatsapp(l);
    if (n) return n;
  }
  return telefoneDaBio(bio);
}

/** Um perfil do Instagram nos nomes que `normalizeProspect()` lê. Sem usuário, sai sem chave e é descartado. */
export function itemDoInstagram(perfil: Record<string, unknown>): Record<string, unknown> {
  const usuario = primeiro(perfil, ["username", "userName", "user_name"])?.replace(/^@/, "") ?? null;
  const usuarioValido = usuario && /^[A-Za-z0-9._]{1,30}$/.test(usuario) ? usuario : null;
  const perfilUrl = usuarioValido ? `https://www.instagram.com/${usuarioValido}/` : undefined;
  const site = linksDoPerfil(perfil).find((l) => !/wa\.me|whatsapp\.com/i.test(l));
  const email = primeiro(perfil, ["businessEmail", "business_email", "publicEmail", "public_email", "email"]);
  return {
    title: primeiro(perfil, ["fullName", "full_name", "name"]) ?? usuarioValido,
    placeId: usuarioValido ? `ig:${usuarioValido.toLowerCase()}` : undefined,
    phone: telefoneDoPerfil(perfil) ?? undefined,
    categoryName: primeiro(perfil, ["businessCategoryName", "business_category_name", "categoryName", "category"]),
    website: site,
    url: perfilUrl,
    emails: email && email.includes("@") ? [email] : [],
    instagrams: perfilUrl ? [perfilUrl] : [],
  };
}

export const provedorInstagram: ProvedorDeBusca = {
  async startSearch(chave: string, input: SearchInput, _opcoes?: OpcoesDaBusca): Promise<DadosDaExecucao> {
    // Sem nova tentativa no POST: um timeout ambíguo nunca pode começar outra busca paga.
    return runSchema.parse(
      await providerRequest(
        chave,
        `acts/${ACTOR_DO_INSTAGRAM}/runs?maxItems=${input.limit}&maxTotalChargeUsd=${input.budget_usd}&timeout=300`,
        {
          search: termoDoInstagram(input),
          searchType: "user",
          searchLimit: input.limit,
          resultsType: "details",
          resultsLimit: 1,
          addParentData: false,
        },
      ),
    ).data;
  },
  async readSearch(chave: string, id: string): Promise<DadosDaExecucao> {
    return runSchema.parse(await providerRequest(chave, `actor-runs/${encodeURIComponent(id)}`)).data;
  },
  async readResults(chave: string, dataset: string, limit: number): Promise<Record<string, unknown>[]> {
    const itens = z
      .array(z.record(z.string(), z.unknown()))
      .max(250)
      .parse(
        await providerRequest(chave, `datasets/${encodeURIComponent(dataset)}/items?clean=true&limit=${limit}`),
      );
    const vistos = new Set<string>();
    const saida: Record<string, unknown>[] = [];
    for (const perfil of itens) {
      const item = itemDoInstagram(perfil);
      const chaveDoItem = typeof item.placeId === "string" ? item.placeId : null;
      if (chaveDoItem && vistos.has(chaveDoItem)) continue;
      if (chaveDoItem) vistos.add(chaveDoItem);
      saida.push(item);
      if (saida.length >= Math.min(limit, 100)) break;
    }
    return saida;
  },
};
