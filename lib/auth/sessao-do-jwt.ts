/**
 * O `session_id` do JWT de acesso, para manter VIVA a sessão de quem acabou de
 * provar o e-mail quando a reivindicação da conta derruba as outras.
 * Devolve `null` para qualquer token que não tenha um UUID ali.
 */
export function sessaoDoJwt(token: string | undefined): string | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
      session_id?: unknown;
    };
    return typeof payload.session_id === "string" && /^[0-9a-f-]{36}$/i.test(payload.session_id)
      ? payload.session_id
      : null;
  } catch {
    return null;
  }
}
