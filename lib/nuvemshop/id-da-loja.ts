/**
 * O NÚMERO da loja Nuvemshop a partir do que o lojista sabe: o endereço dela.
 *
 * Toda chamada da API leva o número da loja, e o painel da Nuvemshop não o
 * mostra num lugar óbvio. A própria vitrine o publica em `LS.store.id`
 * (documentação de scripts da Nuvemshop), então o sistema abre a página inicial
 * e lê dali. Quem já sabe o número pode digitá-lo.
 *
 * O número achado não prova nada: quem prova é o código da loja, conferido
 * depois em `GET /{id}/store`. Endereço errado não conecta loja de ninguém.
 *
 * O endereço é digitado por uma pessoa, então a leitura usa a guarda contra rede
 * interna da casa (`recusarSSRF` + `fetchComIpFixo`) em CADA salto.
 */
import { fetchComIpFixo } from "@/lib/net/fetch-com-ip-fixo";
import { recusarSSRF } from "@/lib/prospecting/site-fetch";

const PRAZO_MS = 10_000;
const SALTOS = 4;
const MAX_BYTES = 2_000_000;

export function idNaPagina(html: string): string | null {
  const direto = /LS\.store\s*=\s*\{[^}]{0,200}?["']?\bid["']?\s*:\s*["']?(\d{1,12})\b/.exec(html);
  if (direto) return direto[1]!;
  // Os arquivos da loja ficam em `…/stores/001/234/567/…`: o número em três partes.
  const pasta = /mitiendanube\.com\/stores\/(\d{3})\/(\d{3})\/(\d{3})\//.exec(html);
  if (!pasta) return null;
  const id = Number(`${pasta[1]}${pasta[2]}${pasta[3]}`);
  return id > 0 ? String(id) : null;
}

async function lerAte(res: Response, teto: number): Promise<string> {
  const leitor = res.body?.getReader();
  if (!leitor) return "";
  const texto = new TextDecoder();
  let saida = "";
  let lidos = 0;
  while (lidos < teto) {
    const { done, value } = await leitor.read();
    if (done) break;
    lidos += value.byteLength;
    saida += texto.decode(value, { stream: true });
  }
  await leitor.cancel().catch(() => undefined);
  return saida;
}

/** Número digitado, ou o número publicado na vitrine daquele endereço. `null` = não achei. */
export async function acharIdDaLoja(
  digitado: string,
  buscar: typeof fetch = fetchComIpFixo,
): Promise<string | null> {
  const t = digitado.trim();
  if (/^\d{1,12}$/.test(t)) return t;
  let url = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  const sinal = AbortSignal.timeout(PRAZO_MS);
  try {
    for (let i = 0; i <= SALTOS; i++) {
      if (recusarSSRF(url)) return null;
      const res = await buscar(url, {
        redirect: "manual",
        signal: sinal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; conexao-da-loja)", Accept: "text/html" },
      });
      const destino = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (destino) {
        await res.body?.cancel().catch(() => undefined);
        url = new URL(destino, url).toString();
        continue;
      }
      if (!res.ok) return null;
      return idNaPagina(await lerAte(res, MAX_BYTES));
    }
  } catch {
    return null;
  }
  return null;
}
