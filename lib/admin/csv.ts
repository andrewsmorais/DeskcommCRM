/**
 * Campo de CSV para planilha que alguém vai abrir no Excel: aspas dobradas, e
 * um apóstrofo na frente do que começa com = + - @ (o Excel executaria como
 * fórmula — "injeção de CSV"). Um nome de empresa "=HYPERLINK(...)" vindo do
 * cadastro não vira link clicável na máquina do dono.
 */
export function campoCsv(valor: unknown): string {
  let texto = valor == null ? "" : String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return `"${texto.replace(/"/g, '""')}"`;
}
