/**
 * A mensagem que chegou ainda é para a sessão que estava esperando? — PURO.
 *
 * O executor lê os fatos no banco e pergunta aqui, num lugar só, quando a sessão
 * parada continua valendo (auditoria run-11, CB-1, CB-2, CB-6 e CB-9). Sem isto
 * uma pergunta ficava aberta para sempre: o "Oi, bom dia!" de semanas depois
 * virava a resposta dela, e o chatbot dizia "Não entendi" por cima do dono que
 * já estava conversando com o cliente pelo celular.
 */

/**
 * Validade de uma pergunta SEM prazo no passo. Um dia: cobre quem responde só na
 * manhã seguinte, e é a mesma janela de 24 h do WhatsApp. Passou disso, a
 * mensagem nova é conversa nova — a não ser que ela RESPONDA à pergunta (a opção
 * do menu, um e-mail quando se pediu e-mail). Pergunta com prazo segue o prazo.
 */
export const VALIDADE_DA_PERGUNTA_HORAS = 24;
/**
 * Pesquisa de satisfação, fluxo que um atendente iniciou e resposta certa que
 * atrasou valem mais: quem avalia costuma responder dias depois, com a conversa
 * já fechada.
 */
export const VALIDADE_ESTENDIDA_HORAS = 7 * 24;
/** Depois da última fala de uma pessoa, o relógio do chatbot espera este tempo (o da pausa da IA). */
export const PAUSA_DEPOIS_DA_PESSOA_MS = 60 * 60 * 1000;

const PASSOS_DE_PESQUISA = new Set(["pedir_avaliacao", "pedir_feedback"]);

export type FatosDaEspera = {
  status: "waiting_input" | "waiting_timer";
  /** O tipo do passo em que a sessão parou; null = o passo foi apagado do desenho. */
  passo: string | null;
  /** Começada por um atendente: ele quis o chatbot na conversa dele. */
  manual: boolean;
  /** A conversa foi encerrada (e reaberta) depois da pergunta. */
  atendimentoNovo: boolean;
  /** Horas desde a pergunta. */
  horas: number;
  /** A pergunta tem prazo ("Não respondeu a tempo"): quem decide é o relógio. */
  temPrazo: boolean;
  /** A mensagem é uma resposta certa à pergunta (`respondeAPergunta`). */
  responde: boolean;
  /** Última fala de uma PESSOA da equipe depois da pergunta (tela ou celular). */
  pessoaFalouEm: Date | null;
  /** A mensagem chegou antes de a pergunta sair (o cliente mandou várias seguidas). */
  antesDaPergunta: boolean;
  agora: Date;
};

export type DestinoDaMensagem =
  /** A sessão vale: a mensagem é dela. */
  | "seguir"
  /** A sessão não vale mais; a mensagem é tratada como começo de conversa. */
  | "recomecar"
  /** O chatbot sai desta conversa, e a mensagem segue o caminho da IA ou da equipe. */
  | "sair"
  /** Uma pessoa está atendendo: nada agora, mas o "Aguardar" continua marcado. */
  | "dar_a_vez"
  /** Não é resposta: fica na conversa para a equipe ver, sem "não entendi". */
  | "ignorar";

export function destinoDaMensagem(f: FatosDaEspera): DestinoDaMensagem {
  // O passo sumiu do desenho publicado: não há pergunta a responder.
  if (f.passo === null) return "sair";
  const pessoaAtendendo =
    !f.manual &&
    f.pessoaFalouEm !== null &&
    f.agora.getTime() - f.pessoaFalouEm.getTime() < PAUSA_DEPOIS_DA_PESSOA_MS;
  // "Aguardar" é espera de propósito, de até um ano: não vence nem cai.
  if (f.status === "waiting_timer") return pessoaAtendendo ? "dar_a_vez" : "seguir";

  const durar = f.manual || PASSOS_DE_PESQUISA.has(f.passo) || f.responde;
  const venceu =
    !f.temPrazo && f.horas > (durar ? VALIDADE_ESTENDIDA_HORAS : VALIDADE_DA_PERGUNTA_HORAS);
  if (venceu || (f.atendimentoNovo && !durar)) return "recomecar";
  if (f.pessoaFalouEm !== null && !f.manual) return f.atendimentoNovo ? "recomecar" : "sair";
  return f.antesDaPergunta ? "ignorar" : "seguir";
}
