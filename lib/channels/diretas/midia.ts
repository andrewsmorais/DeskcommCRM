/** Baixa um arquivo com teto de tamanho, contando enquanto lê. */
import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import { MAX_MEDIA_BYTES, MediaTooLargeError, type FetchedMedia } from "@/lib/messaging/media/types";

export async function baixar(endereco: string, hintMime?: string | null): Promise<FetchedMedia> {
  const url = new URL(endereco);
  assertSafeOutboundUrl(url.toString());
  await assertDestinoResolvidoSeguro(url.hostname);
  let res: Response;
  try {
    res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  } catch {
    // O erro do `fetch` pode levar a URL, e a do Telegram contém o token.
    throw new Error("Falha de rede ao baixar a mídia.");
  }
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
