/**
 * O provedor de IA caiu, demorou ou pediu para ir mais devagar?
 *
 * A marca é posta por quem FEZ a chamada (`run-model-call.ts`), no próprio erro. Quem
 * decide a fila (`queue/espera-de-saldo.ts`) só lê a marca: adivinhar pela mensagem
 * confundiria uma queda da IA com um tempo esgotado do banco ou do WhatsApp, que têm
 * a retentativa curta de sempre.
 */
const marcados = new WeakSet<object>();

const DE_REDE =
  /\b(?:ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR)\w*|fetch failed|socket hang up|timed? ?out|overloaded|server had an error|cannot connect to api/i;

function passageira(err: unknown, nivel = 0): boolean {
  if (typeof err !== 'object' || err === null || nivel > 3) return false;
  const e = err as {
    name?: unknown; message?: unknown; statusCode?: unknown; lastError?: unknown; cause?: unknown;
  };
  if (e.name === 'AbortError') return false;
  if (typeof e.statusCode === 'number') {
    return e.statusCode >= 500 || e.statusCode === 429 || e.statusCode === 408;
  }
  return (
    passageira(e.lastError, nivel + 1) ||
    passageira(e.cause, nivel + 1) ||
    (typeof e.message === 'string' && DE_REDE.test(e.message))
  );
}

/** Chamar no `catch` da chamada ao provedor, com o erro que vai subir. */
export function marcarSeForPassageira(err: unknown): void {
  if (typeof err === 'object' && err !== null && passageira(err)) marcados.add(err);
}

export function foiFalhaPassageiraDoProvedor(err: unknown): boolean {
  return typeof err === 'object' && err !== null && marcados.has(err);
}
