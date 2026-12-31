/** Chamada às APIs das redes. O erro NUNCA leva a URL (no Telegram ela contém o token). */
export class FalhaDaRede extends Error {
  constructor(
    public rede: string,
    /** Código da PLATAFORMA quando há; senão, o HTTP. */
    public codigo: number | string,
    detalhe: string,
    public http: number,
  ) {
    super(`${rede}_error: ${codigo} ${detalhe}`.trim().slice(0, 300));
  }
  /** O acesso não vale mais (revogado, vencido, robô apagado): só reconectando. */
  get acessoPerdido(): boolean {
    if (this.rede === "instagram" || this.rede === "facebook") return this.codigo === 190;
    if (this.rede === "tiktok") return [40100, 40102, 40104, 40105].includes(Number(this.codigo));
    return this.http === 401 || this.http === 404;
  }
}

export async function pedir(
  rede: string,
  url: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new FalhaDaRede(rede, "rede", err instanceof Error ? err.name : "falha", 0);
  }
  const corpo = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!corpo || typeof corpo !== "object")
    throw new FalhaDaRede(rede, res.status, "resposta ilegível", res.status);
  if (!res.ok) {
    const e = (corpo.error ?? corpo) as Record<string, unknown>;
    const codigo = typeof e.code === "number" ? e.code : res.status;
    const texto = [e.message, corpo.error_message, corpo.description].find((t) => typeof t === "string");
    throw new FalhaDaRede(rede, codigo, String(texto ?? "recusado"), res.status);
  }
  return corpo;
}

export function json(token: string | null, corpo: unknown, cabecalho = "Authorization"): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { [cabecalho]: cabecalho === "Authorization" ? `Bearer ${token}` : token } : {}),
    },
    body: JSON.stringify(corpo),
  };
}

export const texto = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : null;
export const objeto = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
export const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
