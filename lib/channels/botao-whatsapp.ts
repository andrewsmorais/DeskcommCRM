/**
 * O botão flutuante "Precisa de ajuda?" que o cliente cola na loja dele. É só um
 * link para o WhatsApp: sem script, sem servidor nosso no meio, e por isso
 * funciona em qualquer plataforma que aceite HTML.
 */
function escapar(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Só os dígitos, com o 55 na frente quando vier apenas DDD + número. null = não dá um telefone. */
export function numeroParaLink(numero: string): string | null {
  const digitos = numero.replace(/\D/g, "");
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos.length >= 12 && digitos.length <= 15 ? digitos : null;
}

export function codigoDoBotao(dados: {
  numero: string;
  texto: string;
  mensagem: string;
}): string | null {
  const numero = numeroParaLink(dados.numero);
  if (!numero) return null;
  const texto = escapar(dados.texto.trim() || "Precisa de ajuda? Fale com a gente");
  const mensagem = dados.mensagem.trim();
  const link = `https://wa.me/${numero}${mensagem ? `?text=${encodeURIComponent(mensagem)}` : ""}`;
  return `<a href="${link}" target="_blank" rel="noopener" style="position:fixed;right:16px;bottom:16px;z-index:2147483000;display:inline-flex;align-items:center;gap:8px;padding:14px 20px;border-radius:999px;background:#25D366;color:#0b2e17;font:600 15px/1.2 system-ui,sans-serif;text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.25)">&#128172; ${texto}</a>`;
}
