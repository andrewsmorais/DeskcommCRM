/**
 * As redes ligadas DIRETO na API oficial de cada uma (migration 0612), sem
 * intermediário pago. PURO: a tela importa daqui.
 *
 * O app da Meta (Instagram e Messenger) e o do TikTok são da INSTALAÇÃO (o dono da plataforma cadastra
 * uma vez em Admin › Redes sociais) e a empresa só autoriza a conta dela. No
 * Telegram não existe app: cada empresa cria o próprio robô no @BotFather.
 */
export const REDES_DIRETAS = ["instagram", "facebook", "tiktok", "telegram"] as const;
export type RedeDireta = (typeof REDES_DIRETAS)[number];

export interface DadosDaRede {
  id: RedeDireta;
  nome: string;
  /** O maior texto que cabe numa mensagem. No Instagram a conta é em BYTES. */
  limiteDoTexto: number;
  /** A conta é autorizada numa janela da própria rede (senão, por token colado). */
  porAutorizacao: boolean;
}

export const DADOS_DA_REDE: Record<RedeDireta, DadosDaRede> = {
  instagram: { id: "instagram", nome: "Instagram", limiteDoTexto: 1000, porAutorizacao: true },
  // A rede é o Facebook; o nome que a pessoa conhece para a conversa é Messenger.
  facebook: { id: "facebook", nome: "Messenger", limiteDoTexto: 2000, porAutorizacao: true },
  tiktok: { id: "tiktok", nome: "TikTok", limiteDoTexto: 6000, porAutorizacao: true },
  telegram: { id: "telegram", nome: "Telegram", limiteDoTexto: 4096, porAutorizacao: false },
};

export function ehRedeDireta(valor: string | null | undefined): valor is RedeDireta {
  return typeof valor === "string" && (REDES_DIRETAS as readonly string[]).includes(valor);
}

/** O perfil público da pessoa, para o link do card. `null` = sem endereço conhecido. */
export function linkDoPerfil(rede: RedeDireta, usuario: string | null | undefined): string | null {
  const u = (usuario ?? "").trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9._]{1,64}$/.test(u)) return null;
  if (rede === "instagram") return `https://instagram.com/${u}`;
  if (rede === "facebook") return `https://facebook.com/${u}`;
  if (rede === "tiktok") return `https://tiktok.com/@${u}`;
  return `https://t.me/${u}`;
}

/**
 * O "botão de link" do chatbot chega como última linha do texto ("Rótulo: https://…",
 * depois de uma linha em branco). Estas redes têm botão de verdade: separa os dois.
 */
export function separarBotao(texto: string): { texto: string; rotulo: string; url: string } | null {
  const m = /^([\s\S]*\S)\n\n([^\n:]{1,20}): (https:\/\/\S+)$/.exec(texto.trim());
  return m ? { texto: m[1]!, rotulo: m[2]!.trim(), url: m[3]! } : null;
}

/** O prefixo do `external_id` de um comentário (não é mensagem direta: não abre janela). */
export const PREFIXO_DO_COMENTARIO = "comentario:";

export function idDaMensagem(rede: RedeDireta, conta: string, id: string): string {
  return `${rede}:${conta}:${id}`;
}

/**
 * Parte o texto no limite da rede, de preferência em parágrafo, linha ou espaço.
 * `medir` conta bytes no Instagram (acento vale 2) e letras nas outras.
 */
export function partirTexto(rede: RedeDireta, texto: string): string[] {
  const max = DADOS_DA_REDE[rede].limiteDoTexto;
  const medir = (s: string) =>
    rede === "instagram" ? new TextEncoder().encode(s).length : s.length;
  const partes: string[] = [];
  let resto = texto.trim();
  while (resto && medir(resto) > max) {
    // O maior pedaço que cabe, por busca binária sobre caracteres inteiros.
    const letras = Array.from(resto);
    let menor = 1;
    let maior = letras.length;
    while (menor < maior) {
      const meio = Math.ceil((menor + maior) / 2);
      if (medir(letras.slice(0, meio).join("")) <= max) menor = meio;
      else maior = meio - 1;
    }
    const cabe = letras.slice(0, menor).join("");
    const corte = ["\n\n", "\n", " "]
      .map((s) => cabe.lastIndexOf(s))
      .find((i) => i > cabe.length / 2);
    const pedaco = corte === undefined ? cabe : cabe.slice(0, corte);
    partes.push(pedaco.trim());
    resto = resto.slice(pedaco.length).trim();
  }
  if (resto) partes.push(resto);
  return partes;
}
