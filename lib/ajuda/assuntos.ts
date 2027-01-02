/**
 * As portas de entrada do chat de ajuda (pedido do dono, 01/01/2027): a pessoa escolhe o que
 * precisa e o assistente já começa do jeito certo. Quem só escreve, sem escolher, também é
 * atendido.
 *
 * Client-safe: só texto de tela. O que muda no comportamento do assistente mora em
 * `INSTRUCAO_DO_ASSUNTO` (`prompt.ts`) e o modelo de cada um em `assistente.ts`.
 */
export const IDS_DE_ASSUNTO = ["agente", "negocio", "marketing", "duvida", "erro", "elogio"] as const;
export type Assunto = (typeof IDS_DE_ASSUNTO)[number];

export const RAMOS = [
  "Salão ou cabeleireira",
  "Barbearia",
  "Loja virtual",
  "Curso ou produto digital",
  "Clínica",
  "Restaurante ou delivery",
  "Prestador de serviço",
  "Imobiliária",
  "Academia ou escola",
  "Pet shop",
] as const;
export type Ramo = (typeof RAMOS)[number];

export type DadosDoAssunto = {
  rotulo: string;
  descricao: string;
  /** A primeira fala do assistente, escrita aqui para não gastar uma pergunta. */
  abertura: string;
  /** Atalhos: o que aparece no botão. */
  sugestoes: readonly string[];
  /** Como o atalho vira mensagem; `{}` é o texto do botão. */
  modelo?: string;
};

export const ASSUNTOS: Record<Assunto, DadosDoAssunto> = {
  negocio: {
    rotulo: "Plano para o meu negócio",
    descricao: "Um plano do seu ramo, do atendimento à venda",
    abertura: "Vamos montar um plano para o seu negócio. Qual é o seu ramo? Escolha abaixo ou escreva com as suas palavras.",
    sugestoes: RAMOS,
    modelo: "Meu negócio é: {}. Quero uma estratégia para atender melhor e vender mais usando o sistema.",
  },
  agente: {
    rotulo: "Montar meu atendimento",
    descricao: "Passo a passo: agente, serviços, horários e teste",
    abertura: "Vamos montar juntos, uma coisa por vez. Qual é o seu ramo? Escolha abaixo ou escreva com as suas palavras.",
    sugestoes: RAMOS,
    modelo: "Meu negócio é: {}. Quero montar o atendimento dos meus clientes, passo a passo.",
  },
  marketing: {
    rotulo: "Divulgar um produto ou serviço",
    descricao: "Post, oferta, mensagem e anúncio prontos",
    abertura: "Me diga o que você quer divulgar e o preço. Eu escrevo o post, a oferta e a mensagem.",
    sugestoes: [
      "Quero divulgar um produto",
      "Quero divulgar um serviço",
      "Quero atrair clientes novos",
      "Quero trazer de volta clientes antigos",
      "Quero ideias de posts para o mês",
      "Quero uma oferta para dia parado",
      "Quero mensagens para quem sumiu",
    ],
  },
  duvida: {
    rotulo: "Tirar uma dúvida",
    descricao: "Passo a passo de qualquer tela",
    abertura: "O que você quer fazer no sistema? Se quiser, mande um print da tela.",
    sugestoes: [
      "Como conecto o meu WhatsApp?",
      "Como monto o meu funil?",
      "Como ensino os preços para a IA?",
      "Como convido a minha equipe?",
      "Como ligo a minha loja?",
    ],
  },
  erro: {
    rotulo: "Algo não está funcionando",
    descricao: "Encontro a causa e aviso a equipe se precisar",
    abertura: "Me conte o que você tentou fazer e o que apareceu na tela. Um print ajuda bastante.",
    sugestoes: [
      "A IA não está respondendo",
      "As mensagens não estão saindo",
      "O WhatsApp desconectou",
      "A minha loja não manda os pedidos",
      "O chatbot não começa",
    ],
  },
  elogio: {
    rotulo: "Elogio ou sugestão",
    descricao: "Vai direto para quem faz o sistema",
    abertura: "Que bom! Escreva o seu elogio ou a sua sugestão. A equipe recebe e lê.",
    sugestoes: [],
  },
};
