/** Qual fluxo LIGADO atende este acontecimento da rede (passo "Iniciar pelas redes sociais"). */
import type { SupabaseClient } from "@supabase/supabase-js";

import { grafoSchema, lerConfigOuNada, type Grafo } from "@/lib/chatbot/passos";
import { normalizar } from "@/lib/chatbot/regras";

import type { GatilhoDaRede } from "./leitura";

export interface Acontecimento {
  tipo: GatilhoDaRede;
  texto: string;
  publicacaoId?: string;
  codigo?: string;
}
export interface FluxoEscolhido {
  flowId: string;
  noId: string;
  respostasPublicas: string[];
}

/**
 * PURO. O início mais ESPECÍFICO vence: publicação escolhida antes de "todas", e
 * palavra antes de "qualquer comentário". Assim um fluxo geral convive com o de uma
 * promoção, sem depender da ordem.
 */
export function inicioDaRede(
  grafo: Grafo,
  sessionId: string,
  a: Acontecimento,
  /** Para "só na próxima": `proxima_desde` → o id da primeira publicação postada depois. */
  proximas: ReadonlyMap<string, string> = new Map(),
): { noId: string; peso: number; respostasPublicas: string[] } | null {
  let melhor: { noId: string; peso: number; respostasPublicas: string[] } | null = null;
  const escrito = ` ${normalizar(a.texto).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  for (const no of grafo.nodes) {
    if (no.type !== "inicio_rede") continue;
    const c = lerConfigOuNada("inicio_rede", no.data);
    if (!c || c.gatilho !== a.tipo) continue;
    if (c.channel_session_id && c.channel_session_id !== sessionId) continue;
    let peso = c.channel_session_id ? 1 : 0;
    if (a.tipo === "link") {
      if (!c.codigo || c.codigo.toLowerCase() !== (a.codigo ?? "").toLowerCase()) continue;
    } else {
      if (a.tipo === "comentario" && c.publicacoes === "escolhidas") {
        if (!a.publicacaoId || !c.publicacao_ids.includes(a.publicacaoId)) continue;
        peso += 4;
      }
      if (a.tipo === "comentario" && c.publicacoes === "proxima") {
        if (!a.publicacaoId || !c.proxima_desde || proximas.get(c.proxima_desde) !== a.publicacaoId) continue;
        peso += 4;
      }
      if (c.palavras.length > 0) {
        // Palavra INTEIRA: "eu" não pode disparar com "meu". Emoji não tem palavra: compara cru.
        const achou = c.palavras.some((p) => {
          const alvo = normalizar(p).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
          return alvo ? escrito.includes(` ${alvo} `) : a.texto.includes(p.trim());
        });
        if (!achou) continue;
        peso += 2;
      }
    }
    if (!melhor || peso > melhor.peso) melhor = { noId: no.id, peso, respostasPublicas: c.respostas_publicas };
  }
  return melhor;
}

export async function fluxoDaRede(
  admin: SupabaseClient,
  conta: { organizationId: string; sessionId: string },
  a: Acontecimento,
  /** As publicações desde uma data. Só é chamada se algum fluxo espera "a próxima". */
  publicacoesDesde?: (desde: string) => Promise<{ id: string; em: string | null }[]>,
): Promise<FluxoEscolhido | null> {
  const { data, error } = await admin
    .from("chatbot_flows")
    .select("id, grafo")
    .eq("organization_id", conta.organizationId)
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("rede_fluxos_lookup_failed");
  const fluxos = ((data ?? []) as { id: string; grafo: unknown }[]).flatMap((f) => {
    const g = grafoSchema.safeParse(f.grafo);
    return g.success ? [{ id: f.id, grafo: g.data }] : [];
  });
  const proximas = await acharProximas(fluxos.map((f) => f.grafo), a, publicacoesDesde);
  let melhor: (FluxoEscolhido & { peso: number }) | null = null;
  for (const f of fluxos) {
    const i = inicioDaRede(f.grafo, conta.sessionId, a, proximas);
    if (i && (!melhor || i.peso > melhor.peso))
      melhor = { flowId: f.id, noId: i.noId, respostasPublicas: i.respostasPublicas, peso: i.peso };
  }
  return melhor;
}

async function acharProximas(
  grafos: Grafo[],
  a: Acontecimento,
  publicacoesDesde?: (desde: string) => Promise<{ id: string; em: string | null }[]>,
): Promise<Map<string, string>> {
  const achadas = new Map<string, string>();
  if (a.tipo !== "comentario" || !a.publicacaoId || !publicacoesDesde) return achadas;
  const datas = new Set<string>();
  for (const no of grafos.flatMap((g) => g.nodes)) {
    if (no.type !== "inicio_rede") continue;
    const c = lerConfigOuNada("inicio_rede", no.data);
    if (c?.gatilho === "comentario" && c.publicacoes === "proxima" && c.proxima_desde) datas.add(c.proxima_desde);
  }
  for (const desde of datas) {
    const posts = (await publicacoesDesde(desde)).filter((p) => p.em && Date.parse(p.em) > Date.parse(desde));
    const primeira = posts.sort((x, y) => Date.parse(x.em!) - Date.parse(y.em!))[0];
    if (primeira) achadas.set(desde, primeira.id);
  }
  return achadas;
}

/** Uma das respostas, sorteada: a mesma frase em todo comentário parece robô para a Meta. */
export function respostaPublica(
  fluxo: Pick<FluxoEscolhido, "respostasPublicas">,
  /** Já pronto para escrever: "@ana" no Instagram, "Ana" no Facebook. */
  quem: string | null,
  sorteio: () => number = Math.random,
): string | null {
  const frases = fluxo.respostasPublicas.filter((r) => r.trim());
  if (frases.length === 0) return null;
  const f = frases[Math.min(frases.length - 1, Math.floor(sorteio() * frases.length))]!;
  return f.replace(/\{\{\s*usuario\s*\}\}/gi, quem ?? "").replace(/\s{2,}/g, " ").trim();
}
