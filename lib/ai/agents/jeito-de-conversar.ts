/**
 * "Jeito de conversar" e "Quando mandar o link" — os dois quadros didáticos do
 * editor do agente (pedido do dono em 09/12/2026, inspirado na Umbler Talk).
 *
 * Não há coluna nova nem regra escondida: o quadro ESCREVE um trecho nas
 * instruções do agente, entre duas marcas, e a pessoa vê exatamente o que a IA
 * vai ler. Reaplicar o quadro troca só esse trecho; o resto das instruções fica
 * como está. Por isso tudo aqui é função pura e testada:
 *
 *   - `montarTrecho(escolhas)` → o texto que entra nas instruções;
 *   - `lerTrecho(instrucoes)` → as escolhas que estão lá (para o quadro abrir
 *     mostrando o que já foi aplicado);
 *   - `aplicarNasInstrucoes(instrucoes, escolhas)` → as instruções com o trecho
 *     novo no lugar do antigo (ou no fim, se ainda não havia).
 *
 * A linha de resumo dentro do trecho (`Escolhas: tom=…`) é o que permite ler de
 * volta. Se a pessoa editar o trecho à mão, o quadro ainda abre: o que não for
 * reconhecido volta ao padrão.
 */

export const TONS = [
  {
    id: "amigavel",
    rotulo: "Amigável",
    descricao: "Próximo e acolhedor, como alguém da equipe que gosta de atender.",
    exemplo: "Oi, Maria! Que bom falar com você 😊 Me conta, o que você está procurando?",
    regra:
      "Fale de um jeito próximo e acolhedor, como uma pessoa simpática da equipe. Trate a pessoa pelo nome quando souber. Seja gentil sem exagerar nos elogios.",
  },
  {
    id: "direto",
    rotulo: "Direto",
    descricao: "Objetivo e rápido: responde o que foi perguntado, sem rodeios.",
    exemplo: "Oi, Maria. O plano mensal custa R$ 99. Quer que eu envie o link?",
    regra:
      "Seja direto e objetivo. Responda primeiro o que foi perguntado, em poucas palavras, sem rodeios nem frases de enchimento.",
  },
  {
    id: "persuasivo",
    rotulo: "Persuasivo (vendas)",
    descricao: "Mostra o valor do produto e conduz para a compra, sem pressionar.",
    exemplo:
      "Esse plano resolve justamente isso que você contou, Maria, e hoje sai por R$ 99. Posso te mandar o link para garantir?",
    regra:
      "Venda com confiança: ligue o produto ao que a pessoa contou que precisa, mostre o benefício antes do preço e termine sempre com um próximo passo claro. Nunca pressione, nunca invente urgência ou desconto que não existe nos materiais.",
  },
  {
    id: "formal",
    rotulo: "Formal",
    descricao: "Educado e profissional, para escritórios, clínicas e serviços sérios.",
    exemplo: "Olá, Sra. Maria. Agradecemos o contato. Em que posso ajudá-la hoje?",
    regra:
      "Use um tom educado e profissional. Trate a pessoa por senhor ou senhora até ela pedir outra forma. Evite gírias e brincadeiras.",
  },
] as const;

export const EMOJIS = [
  { id: "nenhum", rotulo: "Nenhum", regra: "Não use emojis." },
  { id: "poucos", rotulo: "Poucos", regra: "Use no máximo um emoji por mensagem, e só quando combinar." },
  { id: "avontade", rotulo: "À vontade", regra: "Pode usar emojis para deixar a conversa leve, sem exagero." },
] as const;

export const TAMANHOS = [
  { id: "curtas", rotulo: "Curtas", regra: "Escreva mensagens curtas, de 1 a 3 frases, como numa conversa de WhatsApp." },
  { id: "medias", rotulo: "Médias", regra: "Escreva mensagens de tamanho médio: completas, mas sem textão." },
  {
    id: "detalhadas",
    rotulo: "Detalhadas",
    regra: "Quando o assunto pedir, explique com detalhes, em parágrafos curtos e fáceis de ler.",
  },
] as const;

export const MOMENTOS_DO_LINK = [
  {
    id: "quando_pedir",
    rotulo: "Só quando o cliente pedir",
    regra: "Envie o link somente quando a pessoa pedir o link ou perguntar como comprar ou contratar.",
  },
  {
    id: "interesse",
    rotulo: "Quando o cliente mostrar interesse",
    regra:
      "Envie o link quando a pessoa mostrar interesse claro (perguntar como comprar, dizer que quer, pedir para fechar). Antes disso, tire as dúvidas e entenda o que ela precisa.",
  },
  {
    id: "preco",
    rotulo: "Junto com o preço",
    regra: "Quando a pessoa perguntar o preço, informe o valor e envie o link na mesma resposta.",
  },
  {
    id: "duvidas",
    rotulo: "Depois de tirar as dúvidas",
    regra:
      "Envie o link só depois de responder as dúvidas da pessoa e confirmar que ela não tem mais nenhuma pergunta.",
  },
] as const;

export type Tom = (typeof TONS)[number]["id"];
export type Emoji = (typeof EMOJIS)[number]["id"];
export type Tamanho = (typeof TAMANHOS)[number]["id"];
export type MomentoDoLink = (typeof MOMENTOS_DO_LINK)[number]["id"];

export interface EscolhasDeConversa {
  tom: Tom;
  emoji: Emoji;
  tamanho: Tamanho;
  /** Vazio = o agente não manda link. */
  link: string;
  /** O que o link é ("pagamento", "agenda", "catálogo"…), em palavras da pessoa. */
  oQueELink: string;
  momento: MomentoDoLink;
}

export const ESCOLHAS_PADRAO: EscolhasDeConversa = {
  tom: "amigavel",
  emoji: "poucos",
  tamanho: "curtas",
  link: "",
  oQueELink: "",
  momento: "interesse",
};

export const MARCA_DE_INICIO = "### Jeito de conversar (preenchido pelo painel)";
export const MARCA_DE_FIM = "### Fim do jeito de conversar";

const LIMITE_DO_LINK = 500;
const LIMITE_DO_NOME_DO_LINK = 80;

/** Aceita só endereço web (http/https) — nada de `javascript:` ou texto solto. */
export function linkValido(link: string): boolean {
  const l = link.trim();
  if (!l || l.length > LIMITE_DO_LINK) return false;
  try {
    const u = new URL(l);
    return (u.protocol === "https:" || u.protocol === "http:") && !!u.hostname && !/\s/.test(l);
  } catch {
    return false;
  }
}

function achar<T extends { id: string }>(lista: readonly T[], id: string | undefined, padrao: T["id"]): T {
  return lista.find((x) => x.id === id) ?? lista.find((x) => x.id === padrao)!;
}

/** O texto que o quadro põe nas instruções. Uma linha de resumo + as regras. */
export function montarTrecho(e: EscolhasDeConversa, t: (texto: string) => string = (x) => x): string {
  const tom = achar(TONS, e.tom, "amigavel");
  const emoji = achar(EMOJIS, e.emoji, "poucos");
  const tamanho = achar(TAMANHOS, e.tamanho, "curtas");
  const momento = achar(MOMENTOS_DO_LINK, e.momento, "interesse");
  const link = e.link.trim();
  const temLink = linkValido(link);
  const nome = e.oQueELink.replace(/\s+/g, " ").trim().slice(0, LIMITE_DO_NOME_DO_LINK);

  const linhas = [
    MARCA_DE_INICIO,
    `Escolhas: tom=${tom.id}; emojis=${emoji.id}; tamanho=${tamanho.id}; link=${temLink ? momento.id : "nenhum"}`,
    `- ${t(tom.regra)}`,
    `- ${t(emoji.regra)}`,
    `- ${t(tamanho.regra)}`,
  ];
  if (temLink) {
    linhas.push(
      `- Link${nome ? ` (${nome})` : ""}: ${link}`,
      `- ${t(momento.regra)}`,
      `- ${t("Mande o link exatamente como está acima, sem mudar nenhum caractere, e no máximo uma vez por conversa, a não ser que a pessoa peça de novo.")}`,
    );
  } else {
    linhas.push(`- ${t("Não invente links. Se a pessoa pedir um link que você não tem, diga que a equipe vai enviar.")}`);
  }
  linhas.push(MARCA_DE_FIM);
  return linhas.join("\n");
}

function posicaoDoTrecho(instrucoes: string): { inicio: number; fim: number } | null {
  const inicio = instrucoes.indexOf(MARCA_DE_INICIO);
  if (inicio < 0) return null;
  const marcaFim = instrucoes.indexOf(MARCA_DE_FIM, inicio);
  if (marcaFim < 0) return null;
  return { inicio, fim: marcaFim + MARCA_DE_FIM.length };
}

/** As escolhas que estão nas instruções, ou `null` se o quadro nunca foi aplicado. */
export function lerTrecho(instrucoes: string): EscolhasDeConversa | null {
  const pos = posicaoDoTrecho(instrucoes);
  if (!pos) return null;
  const trecho = instrucoes.slice(pos.inicio, pos.fim);
  const resumo = /Escolhas:\s*([^\n]*)/.exec(trecho)?.[1] ?? "";
  const campos = Object.fromEntries(
    resumo
      .split(";")
      .map((p) => p.split("=").map((x) => x.trim()))
      .filter((p) => p.length === 2) as Array<[string, string]>,
  );
  const linhaDoLink = /^- Link(?: \(([^)]*)\))?: (\S+)$/m.exec(trecho);
  const link = linhaDoLink?.[2] && linkValido(linhaDoLink[2]) ? linhaDoLink[2] : "";
  return {
    tom: achar(TONS, campos.tom, "amigavel").id,
    emoji: achar(EMOJIS, campos.emojis, "poucos").id,
    tamanho: achar(TAMANHOS, campos.tamanho, "curtas").id,
    link,
    oQueELink: link ? (linhaDoLink?.[1] ?? "") : "",
    momento: achar(MOMENTOS_DO_LINK, campos.link, "interesse").id,
  };
}

/** As instruções com o trecho do quadro trocado (ou acrescentado no fim). */
export function aplicarNasInstrucoes(
  instrucoes: string,
  e: EscolhasDeConversa,
  t: (texto: string) => string = (x) => x,
): string {
  const trecho = montarTrecho(e, t);
  const pos = posicaoDoTrecho(instrucoes);
  if (pos) return instrucoes.slice(0, pos.inicio) + trecho + instrucoes.slice(pos.fim);
  const base = instrucoes.replace(/\s+$/, "");
  return base ? `${base}\n\n${trecho}` : trecho;
}
