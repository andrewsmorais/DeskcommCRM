/**
 * O RODAPÉ DA CAMPANHA — a frase que diz a quem recebe como deixar de receber.
 *
 * Decisão do dono do produto (09/12/2026): toda mensagem de campanha sai com
 * "Para não receber mais mensagens, responda SAIR" no fim, LIGADO por padrão;
 * cada organização pode trocar o texto ou desligar em Campanhas › Configuração.
 *
 * Por que existe: quem recebe propaganda e não vê como sair aperta "denunciar",
 * e denúncia derruba o número. O bloqueio já funcionava — quem responde só a
 * palavra (`ehPedidoDeOptOut`, em `lib/opt-out/deteccao.ts`) é bloqueado na
 * ingestão e nunca mais entra em campanha —, mas ninguém era avisado disso.
 *
 * ═══ A promessa do rodapé tem de ser verdadeira ═══
 *
 * Um rodapé que manda responder uma palavra que o sistema NÃO reconhece é pior
 * que nenhum: a pessoa obedece, continua recebendo, e aí denuncia com razão.
 * Por isso o texto só é aceito se contém uma das palavras que bloqueiam
 * sozinhas (`PALAVRAS_DE_OPT_OUT`) — a mesma lista que a ingestão usa, sem
 * cópia. É uma grade contra o erro grosseiro (trocar SAIR por uma palavra
 * inventada), não leitura da frase: "para sair da lista, responda TCHAU" passa,
 * porque "sair" está no texto. A tela mostra as palavras que funcionam.
 *
 * Só campanha. A conversa normal, o agente de IA e o follow-up não levam
 * rodapé: neles a pessoa já está conversando.
 */
import { normalizarTexto, PALAVRAS_DE_OPT_OUT } from "@/lib/opt-out/deteccao";

export const RODAPE_PADRAO = "Para não receber mais mensagens, responda SAIR";

/** Teto do texto: o rodapé é uma linha, não um segundo parágrafo. */
export const RODAPE_MAXIMO = 200;

/** As palavras que o operador pode mandar responder, para a tela listar. */
export const PALAVRAS_SUGERIDAS = ["SAIR", "PARE", "PARAR", "STOP"] as const;

/**
 * O texto pede para responder uma palavra que REALMENTE bloqueia? Compara
 * palavra a palavra, sem acento e sem caixa: "responda Sair." conta; "responda
 * SAIRR" e "sairam" não.
 */
export function rodapeTemPalavraDeSaida(texto: string): boolean {
  return normalizarTexto(texto)
    .split(/[^a-z]+/u)
    .some((palavra) => palavra !== "" && PALAVRAS_DE_OPT_OUT.has(palavra));
}

export interface ConfiguracaoDoRodape {
  rodape_ligado: boolean;
  rodape_texto: string;
}

/**
 * O corpo que sai, com o rodapé no fim — uma linha em branco antes, para não
 * grudar na última frase do texto.
 *
 * Não duplica: se quem escreveu a campanha já pôs a mesma frase no texto, ela
 * não sai duas vezes. Corpo vazio (campanha só de arquivo) leva só o rodapé,
 * que vira a legenda da foto ou do vídeo.
 */
export function comRodape(corpo: string, config: ConfiguracaoDoRodape): string {
  const rodape = config.rodape_texto.trim();
  if (!config.rodape_ligado || rodape === "") return corpo;
  const base = corpo.trimEnd();
  if (base === "") return rodape;
  if (normalizarTexto(base).includes(normalizarTexto(rodape))) return corpo;
  return `${base}\n\n${rodape}`;
}
