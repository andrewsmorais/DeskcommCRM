/**
 * Baixa um arquivo com teto de tamanho, contando enquanto lê. O endereço vem de fora (no
 * webhook): cada salto é conferido e a conexão só abre em IP público.
 */
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import { fetchComIpFixo } from "@/lib/net/fetch-com-ip-fixo";
import { MAX_MEDIA_BYTES, MediaTooLargeError, type FetchedMedia } from "@/lib/messaging/media/types";

/** A CDN da Meta pode mandar para outro endereço: segue até 3, conferindo cada um. */
async function abrir(endereco: string): Promise<Response> {
  let url = new URL(endereco);
  const prazo = AbortSignal.timeout(20_000);
  for (let salto = 0; salto <= 3; salto++) {
    assertSafeOutboundUrl(url.toString());
    let res: Response;
    try {
      res = await fetchComIpFixo(url, { signal: prazo });
    } catch {
      // O erro do `fetch` pode levar a URL, e a do Telegram contém o token.
      throw new Error("Falha de rede ao baixar a mídia.");
    }
    const destino = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!destino) return res;
    await res.body?.cancel().catch(() => {});
    url = new URL(destino, url);
  }
  throw new Error("A mídia redirecionou vezes demais.");
}

export async function baixar(endereco: string, hintMime?: string | null): Promise<FetchedMedia> {
  const res = await abrir(endereco);
  if (!res.ok) throw new Error(`Falha ao baixar mídia (HTTP ${res.status}).`);
  const leitor = res.body?.getReader();
  if (!leitor) throw new Error("A mídia retornou um corpo vazio.");
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_MEDIA_BYTES) {
      await leitor.cancel().catch(() => {});
      throw new MediaTooLargeError();
    }
    partes.push(value);
  }
  const declarado = res.headers.get("content-type")?.split(";")[0];
  return {
    buffer: Buffer.concat(partes),
    // O Telegram serve tudo como `octet-stream`: aí vale o tipo que a mensagem disse.
    mime:
      (declarado && declarado !== "application/octet-stream" ? declarado : null) ??
      hintMime ??
      declarado ??
      "application/octet-stream",
  };
}
