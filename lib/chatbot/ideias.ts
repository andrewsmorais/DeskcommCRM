/**
 * "Ver ideias de bot" do editor de chatbot: fluxos prontos para começar, como
 * na Umbler Talk. PURO — a tela chama `montarIdeia` com um gerador de id e
 * recebe nós e ligações já organizados (`organizarBlocos`).
 *
 * Toda ideia usa só passos do catálogo (`lib/chatbot/passos.ts`) com a
 * configuração validada pelo mesmo schema do editor; o teste
 * (`ideias.test.ts`) reprova ideia com passo inexistente, ligação para saída
 * que o passo não tem, ou fluxo sem início. O que depende da conta (número,
 * tipo de atendimento da Agenda) fica para quem usa escolher — a validação de
 * "Ligar" aponta o que falta.
 */
import { configDoPasso, type Grafo, type TipoDePasso } from "./passos";
import { organizarBlocos } from "./organizar";

type NoDaIdeia = { chave: string; tipo: TipoDePasso; dados?: Record<string, unknown> };
type LigacaoDaIdeia = [de: string, para: string, saida?: string];

export type Ideia = {
  id: string;
  nome: string;
  descricao: string;
  nos: NoDaIdeia[];
  ligacoes: LigacaoDaIdeia[];
};

/**
 * MODELOS POR TIPO DE NEGÓCIO (passo 3 do menu que o agente abre, 21/12/2026).
 *
 * Cada modelo tem OS DOIS INÍCIOS no mesmo desenho: "Iniciar por um canal" (o
 * cliente que chega recebe a boas-vindas e o menu) e "Iniciar pelo agente de IA"
 * (o agente abre o menu no meio da conversa, sem repetir a boas-vindas). Usam só
 * passos de todos os planos e terminam na equipe: nada aqui depende de a empresa
 * ter uma agenda ou outro sistema ligado — quem fecha o horário/pedido é uma
 * pessoa. Os nomes entre as opções ("Profissional 1") são para a empresa trocar.
 */
function modeloDeHorario(m: {
  id: string;
  nome: string;
  descricao: string;
  boasVindas: string;
  quemPergunta: string;
  quem: string[];
  servicoPergunta: string;
  servicos: string[];
  /** Pergunta de texto livre entre o serviço e o horário (nome do pet, ideia da arte). */
  extra?: { pergunta: string; variavel: string };
}): Ideia {
  return {
    id: m.id,
    nome: m.nome,
    descricao: m.descricao,
    nos: [
      { chave: "canal", tipo: "inicio_canal" },
      {
        chave: "agente",
        tipo: "inicio_agente",
        dados: { quando_usar: "quando o cliente quiser marcar um horário" },
      },
      { chave: "oi", tipo: "enviar_mensagem", dados: { texto: m.boasVindas } },
      {
        chave: "quem",
        tipo: "pedir_escolher",
        dados: { pergunta: m.quemPergunta, opcoes: m.quem, enquete: true },
      },
      {
        chave: "servico",
        tipo: "pedir_escolher",
        dados: { pergunta: m.servicoPergunta, opcoes: m.servicos },
      },
      ...(m.extra
        ? [
            {
              chave: "extra",
              tipo: "pedir_digitar" as const,
              dados: { pergunta: m.extra.pergunta, variavel: m.extra.variavel },
            },
          ]
        : []),
      {
        chave: "quando",
        tipo: "pedir_digitar",
        dados: { pergunta: "Qual dia e horário você prefere?", variavel: "dia_horario" },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Anotado! Já vou confirmar o seu horário com a equipe." },
      },
    ],
    ligacoes: [
      ["canal", "oi"],
      ["oi", "quem"],
      ["agente", "quem"],
      ...m.quem.map((_, i): [string, string, string] => ["quem", "servico", `opcao-${i}`]),
      ["quem", "equipe", "invalida"],
      ...m.servicos.map((_, i): [string, string, string] => [
        "servico",
        m.extra ? "extra" : "quando",
        `opcao-${i}`,
      ]),
      ["servico", "equipe", "invalida"],
      ...(m.extra ? [["extra", "quando"] as [string, string]] : []),
      ["quando", "equipe"],
    ],
  };
}

export const MODELOS_POR_NEGOCIO: Ideia[] = [
  modeloDeHorario({
    id: "barbearia",
    nome: "Barbearia: marcar horário",
    descricao:
      "Boas-vindas, escolha do profissional, do serviço e do horário; a equipe confirma. O agente também pode abrir o menu. Troque os nomes das opções.",
    boasVindas: "Oi! Bem-vindo à barbearia. Vamos marcar o seu horário?",
    quemPergunta: "Com quem você quer cortar?",
    quem: ["Profissional 1", "Profissional 2", "Tanto faz"],
    servicoPergunta: "Qual serviço você quer?",
    servicos: ["Corte", "Barba", "Corte e barba"],
  }),
  modeloDeHorario({
    id: "manicure",
    nome: "Manicure e salão: marcar horário",
    descricao:
      "Boas-vindas, escolha da profissional, do serviço e do horário; a equipe confirma. O agente também pode abrir o menu. Troque os nomes das opções.",
    boasVindas: "Oi! Que bom ter você por aqui 💅 Vamos marcar o seu horário?",
    quemPergunta: "Com quem você quer fazer?",
    quem: ["Profissional 1", "Profissional 2", "Tanto faz"],
    servicoPergunta: "Qual serviço você quer?",
    servicos: ["Mão", "Pé", "Mão e pé", "Outro serviço"],
  }),
  modeloDeHorario({
    id: "clinica",
    nome: "Clínica: marcar consulta",
    descricao:
      "Boas-vindas, escolha da especialidade, consulta nova ou retorno, e o horário; a equipe confirma. O agente também pode abrir o menu. Troque as especialidades.",
    boasVindas: "Olá! Você está falando com a clínica. Vamos marcar a sua consulta?",
    quemPergunta: "Com qual especialidade você quer marcar?",
    quem: ["Especialidade 1", "Especialidade 2", "Não sei qual"],
    servicoPergunta: "É a primeira consulta ou um retorno?",
    servicos: ["Primeira consulta", "Retorno"],
  }),
  modeloDeHorario({
    id: "cabeleireira",
    nome: "Cabeleireira: marcar horário",
    descricao:
      "Boas-vindas, escolha da profissional, do serviço (corte, escova, coloração) e do horário; a equipe confirma. O agente também pode abrir o menu. Troque os nomes das opções.",
    boasVindas: "Oi! Que bom ter você por aqui ✂️ Vamos marcar o seu horário?",
    quemPergunta: "Com quem você quer fazer?",
    quem: ["Profissional 1", "Profissional 2", "Tanto faz"],
    servicoPergunta: "Qual serviço você quer?",
    servicos: ["Corte", "Escova", "Coloração", "Outro serviço"],
  }),
  modeloDeHorario({
    id: "dentista",
    nome: "Dentista: marcar consulta",
    descricao:
      "Boas-vindas, o que o paciente precisa (avaliação, limpeza, aparelho, urgência), primeira consulta ou retorno, e o horário; a equipe confirma. Não dá orientação de saúde.",
    boasVindas: "Olá! Você está falando com o consultório. Vamos marcar a sua consulta?",
    quemPergunta: "O que você precisa?",
    quem: ["Avaliação", "Limpeza", "Aparelho", "Urgência (dor)"],
    servicoPergunta: "É a primeira consulta ou um retorno?",
    servicos: ["Primeira consulta", "Retorno"],
  }),
  modeloDeHorario({
    id: "petshop",
    nome: "Pet shop: banho, tosa e veterinário",
    descricao:
      "Boas-vindas, o que o pet precisa, o porte, o nome e a raça, e o horário; a equipe confirma. O agente também pode abrir o menu.",
    boasVindas: "Oi! Bem-vindo ao pet shop 🐾 Vamos marcar o horário do seu pet?",
    quemPergunta: "O que o seu pet precisa?",
    quem: ["Banho", "Tosa", "Banho e tosa", "Veterinário"],
    servicoPergunta: "Qual o porte do seu pet?",
    servicos: ["Pequeno", "Médio", "Grande"],
    extra: { pergunta: "Qual o nome e a raça do seu pet?", variavel: "pet" },
  }),
  modeloDeHorario({
    id: "estetica",
    nome: "Estética e depilação: marcar horário",
    descricao:
      "Boas-vindas, escolha da profissional, do serviço (limpeza de pele, massagem, depilação) e do horário; a equipe confirma. Troque os nomes das opções.",
    boasVindas: "Oi! Que bom ter você por aqui ✨ Vamos marcar o seu horário?",
    quemPergunta: "Com quem você quer fazer?",
    quem: ["Profissional 1", "Profissional 2", "Tanto faz"],
    servicoPergunta: "Qual serviço você quer?",
    servicos: ["Limpeza de pele", "Massagem", "Depilação", "Outro serviço"],
  }),
  modeloDeHorario({
    id: "tatuagem",
    nome: "Tatuagem e piercing: marcar horário",
    descricao:
      "Boas-vindas, escolha do tatuador, do tipo de trabalho, a ideia da arte e o horário; a equipe confirma e combina o valor. Troque os nomes das opções.",
    boasVindas: "Oi! Bem-vindo ao estúdio 🖤 Vamos marcar o seu horário?",
    quemPergunta: "Com qual tatuador você quer fazer?",
    quem: ["Tatuador 1", "Tatuador 2", "Tanto faz"],
    servicoPergunta: "O que você quer fazer?",
    servicos: ["Tatuagem nova", "Retoque", "Piercing", "Só um orçamento"],
    extra: {
      pergunta:
        "Conta a ideia da arte: tamanho, onde no corpo e estilo. A equipe te pede fotos de referência depois.",
      variavel: "ideia_da_arte",
    },
  }),
  {
    id: "farmacia",
    nome: "Farmácia: pedido e entrega",
    descricao:
      "Menu com consultar um produto, pedir entrega ou falar com o farmacêutico. Tudo termina na equipe: o modelo não dá orientação de saúde.",
    nos: [
      { chave: "canal", tipo: "inicio_canal" },
      {
        chave: "agente",
        tipo: "inicio_agente",
        dados: {
          quando_usar:
            "quando o cliente quiser pedir um produto, uma entrega ou falar com o farmacêutico",
        },
      },
      {
        chave: "oi",
        tipo: "enviar_mensagem",
        dados: { texto: "Olá! Você está falando com a farmácia." },
      },
      {
        chave: "menu",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Como podemos ajudar?",
          opcoes: ["Consultar um produto", "Pedir entrega", "Falar com o farmacêutico"],
          enquete: true,
        },
      },
      {
        chave: "produto",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Qual produto você procura? Pode mandar o nome e, se tiver, a marca.",
          variavel: "produto",
        },
      },
      {
        chave: "produto_equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Já vou conferir se temos e te respondo." },
      },
      {
        chave: "pedido",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "O que você quer receber? Pode listar os produtos.",
          variavel: "pedido",
        },
      },
      {
        chave: "endereco",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Qual o endereço de entrega (rua, número e bairro)?",
          variavel: "endereco",
        },
      },
      {
        chave: "pedido_equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Anotado! A equipe já confirma o valor e o prazo da entrega com você." },
      },
      {
        chave: "farmaceutico",
        tipo: "transferir_equipe",
        dados: { mensagem: "Certo! Já vou chamar o farmacêutico para falar com você." },
      },
    ],
    ligacoes: [
      ["canal", "oi"],
      ["oi", "menu"],
      ["agente", "menu"],
      ["menu", "produto", "opcao-0"],
      ["produto", "produto_equipe"],
      ["menu", "pedido", "opcao-1"],
      ["pedido", "endereco"],
      ["endereco", "pedido_equipe"],
      ["menu", "farmaceutico", "opcao-2"],
      ["menu", "farmaceutico", "invalida"],
    ],
  },
  {
    id: "imobiliaria",
    nome: "Imobiliária: comprar, alugar ou anunciar",
    descricao:
      "Menu com comprar, alugar, anunciar o imóvel ou falar com um corretor; pergunta região e valor e passa para a equipe.",
    nos: [
      { chave: "canal", tipo: "inicio_canal" },
      {
        chave: "agente",
        tipo: "inicio_agente",
        dados: { quando_usar: "quando o cliente quiser comprar, alugar ou anunciar um imóvel" },
      },
      {
        chave: "oi",
        tipo: "enviar_mensagem",
        dados: { texto: "Olá! Seja bem-vindo à imobiliária." },
      },
      {
        chave: "menu",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "O que você procura?",
          opcoes: [
            "Comprar um imóvel",
            "Alugar um imóvel",
            "Anunciar o meu imóvel",
            "Falar com um corretor",
          ],
          enquete: true,
        },
      },
      {
        chave: "regiao",
        tipo: "pedir_digitar",
        dados: { pergunta: "Em qual bairro ou região você quer procurar?", variavel: "regiao" },
      },
      {
        chave: "valor",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Qual valor você pretende investir (ou pagar por mês)?",
          variavel: "valor_desejado",
        },
      },
      {
        chave: "busca_equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Perfeito! Um corretor já vai te mostrar as melhores opções." },
      },
      {
        chave: "anuncio",
        tipo: "pedir_digitar",
        dados: { pergunta: "Me conta sobre o imóvel: tipo, bairro e quartos.", variavel: "imovel" },
      },
      {
        chave: "anuncio_equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Obrigado! Um corretor já vai falar com você sobre a avaliação." },
      },
      {
        chave: "corretor",
        tipo: "transferir_equipe",
        dados: { mensagem: "Certo! Já vou chamar um corretor para falar com você." },
      },
    ],
    ligacoes: [
      ["canal", "oi"],
      ["oi", "menu"],
      ["agente", "menu"],
      ["menu", "regiao", "opcao-0"],
      ["menu", "regiao", "opcao-1"],
      ["regiao", "valor"],
      ["valor", "busca_equipe"],
      ["menu", "anuncio", "opcao-2"],
      ["anuncio", "anuncio_equipe"],
      ["menu", "corretor", "opcao-3"],
      ["menu", "corretor", "invalida"],
    ],
  },
];

export const IDEIAS_DE_BOT: readonly Ideia[] = [
  {
    id: "comentou_recebe_link",
    nome: "Comentou, recebe o link (Instagram)",
    descricao: "Quem comenta “quero” na publicação recebe um botão no direct e, ao tocar, o link.",
    nos: [
      {
        chave: "ini",
        tipo: "inicio_rede",
        dados: {
          gatilho: "comentario",
          palavras: ["quero", "eu quero", "link"],
          respostas_publicas: ["Te mandei no direct, {{usuario}}! 📩", "Prontinho, {{usuario}}! Olha o seu direct 😉"],
        },
      },
      {
        chave: "botao",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Oi! Vi o seu comentário 😊 Toque no botão que eu te mando o link.",
          opcoes: ["Quero o link"],
          mensagem_invalida: "Toque em “Quero o link” que eu te mando.",
        },
      },
      {
        chave: "link",
        tipo: "enviar_mensagem",
        dados: { texto: "Aqui está! Troque este texto pelo endereço da sua oferta: https://" },
      },
    ],
    ligacoes: [
      ["ini", "botao"],
      ["botao", "link", "opcao-0"],
    ],
  },
  {
    id: "link_so_para_seguidor",
    nome: "Link só para quem segue (Instagram)",
    descricao: "Comentou, recebe o botão; se ainda não segue o perfil, o chatbot pede para seguir antes.",
    nos: [
      {
        chave: "ini",
        tipo: "inicio_rede",
        dados: { gatilho: "comentario", palavras: ["quero"], respostas_publicas: ["Olha o seu direct, {{usuario}}! 📩"] },
      },
      {
        chave: "botao",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Oi! Vi o seu comentário 😊 Toque no botão para receber.",
          opcoes: ["Quero receber"],
        },
      },
      { chave: "segue", tipo: "segue_perfil" },
      {
        chave: "pede",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Falta só um passo: siga o nosso perfil e toque no botão abaixo.",
          opcoes: ["Já segui"],
        },
      },
      {
        chave: "link",
        tipo: "enviar_mensagem",
        dados: { texto: "Obrigado por seguir! Aqui está: troque este texto pelo endereço da sua oferta: https://" },
      },
    ],
    ligacoes: [
      ["ini", "botao"],
      ["botao", "segue", "opcao-0"],
      ["segue", "link", "sim"],
      ["segue", "pede", "nao"],
      ["pede", "segue", "opcao-0"],
    ],
  },
  {
    id: "menu",
    nome: "Menu de atendimento",
    descricao: "Boas-vindas com opções numeradas: cada opção leva a um caminho.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      { chave: "oi", tipo: "enviar_mensagem", dados: { texto: "Olá! Que bom falar com você 😊" } },
      {
        chave: "menu",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Como posso ajudar?",
          opcoes: ["Quero comprar", "Preciso de suporte", "Falar com uma pessoa"],
        },
      },
      {
        chave: "vendas",
        tipo: "transferir_equipe",
        dados: { mensagem: "Perfeito! Já vou te passar para alguém da equipe de vendas." },
      },
      {
        chave: "suporte",
        tipo: "pedir_digitar",
        dados: { pergunta: "Me conta em poucas palavras o que aconteceu.", variavel: "problema" },
      },
      {
        chave: "suporte_equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Obrigado! Já vou te passar para o suporte." },
      },
      {
        chave: "pessoa",
        tipo: "transferir_equipe",
        dados: { mensagem: "Certo! Um atendente já vai falar com você." },
      },
    ],
    ligacoes: [
      ["ini", "oi"],
      ["oi", "menu"],
      ["menu", "vendas", "opcao-0"],
      ["menu", "suporte", "opcao-1"],
      ["suporte", "suporte_equipe"],
      ["menu", "pessoa", "opcao-2"],
      ["menu", "pessoa", "invalida"],
    ],
  },
  {
    id: "fora_do_horario",
    nome: "Fora do horário",
    descricao: "No horário, passa para a equipe; fora dele, avisa quando vocês voltam.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      { chave: "hora", tipo: "horarios", dados: { faixas: [{ inicio: "08:00", fim: "18:00" }] } },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Olá! Já vou te passar para alguém da equipe." },
      },
      {
        chave: "aviso",
        tipo: "finalizar_conversa",
        dados: {
          mensagem:
            "Olá! Nosso horário é das 8h às 18h. Deixe sua mensagem que respondemos assim que voltarmos.",
        },
      },
    ],
    ligacoes: [
      ["ini", "hora"],
      ["hora", "equipe", "dentro"],
      ["hora", "aviso", "fora"],
    ],
  },
  {
    id: "coletar_dados",
    nome: "Coletar dados antes de atender",
    descricao: "Pede nome e e-mail, grava no contato e só então passa para a equipe.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      {
        chave: "form",
        tipo: "enviar_formulario",
        dados: {
          introducao: "Olá! Para te atender melhor, preciso de dois dados rapidinho.",
          perguntas: [
            { pergunta: "Qual é o seu nome?", variavel: "nome", tipo: "texto", gravar_em: "nome" },
            { pergunta: "E o seu e-mail?", variavel: "email", tipo: "email", gravar_em: "email" },
          ],
          conclusao: "Obrigado, {{nome}}!",
        },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Já vou te passar para alguém da equipe." },
      },
    ],
    ligacoes: [
      ["ini", "form"],
      ["form", "equipe"],
      ["form", "equipe", "invalida"],
    ],
  },
  {
    id: "satisfacao",
    nome: "Pesquisa de satisfação",
    descricao: "O atendente aciona no fim do atendimento: nota, comentário e despedida.",
    nos: [
      { chave: "ini", tipo: "inicio_manual" },
      { chave: "nota", tipo: "pedir_avaliacao" },
      { chave: "comentario", tipo: "pedir_feedback" },
      {
        chave: "fim",
        tipo: "finalizar_conversa",
        dados: { mensagem: "Obrigado pela avaliação! Até a próxima." },
      },
    ],
    ligacoes: [
      ["ini", "nota"],
      ["nota", "comentario"],
      ["nota", "fim", "invalida"],
      ["comentario", "fim"],
    ],
  },
  {
    id: "agendamento",
    nome: "Agendar horário",
    descricao: "Oferece os horários livres da Agenda e marca o que o cliente escolher.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      {
        chave: "oi",
        tipo: "enviar_mensagem",
        dados: { texto: "Olá! Vamos marcar seu horário." },
      },
      { chave: "agenda", tipo: "agendar_horario" },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Vou te passar para alguém da equipe encontrar um horário com você." },
      },
    ],
    ligacoes: [
      ["ini", "oi"],
      ["oi", "agenda"],
      ["agenda", "equipe", "sem_horario"],
      ["agenda", "equipe", "invalida"],
    ],
  },
  {
    id: "triagem_ia",
    nome: "Triagem com o agente de IA",
    descricao: "Dúvidas vão para o agente de IA do número; quem pede uma pessoa vai para a equipe.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      {
        chave: "menu",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Olá! Como prefere seguir?",
          opcoes: ["Tirar uma dúvida", "Falar com uma pessoa"],
        },
      },
      {
        chave: "ia",
        tipo: "transferir_ia",
        dados: { mensagem: "Certo! Pode mandar sua dúvida." },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Já vou te passar para alguém da equipe." },
      },
    ],
    ligacoes: [
      ["ini", "menu"],
      ["menu", "ia", "opcao-0"],
      ["menu", "equipe", "opcao-1"],
      ["menu", "equipe", "invalida"],
      ["ia", "equipe", "falha"],
    ],
  },
  {
    // Começa pela automação "Iniciar chatbot" quando a plataforma de venda
    // (Kiwify, Cakto, Hotmart…) avisa Pix gerado ou carrinho abandonado: as
    // variáveis {{produto}}, {{valor}}, {{link_checkout}} e {{pix_copia_e_cola}}
    // chegam do aviso. Quem confirma o pagamento é a plataforma, nunca a
    // resposta do cliente — por isso "Já paguei" só agradece.
    id: "recuperar_pagamento",
    nome: "Recuperar Pix ou carrinho",
    descricao:
      'Quando a plataforma de venda avisa Pix gerado ou carrinho abandonado, lembra o cliente com o link e o Pix, e pergunta se precisa de ajuda. Ligue numa automação "Iniciar chatbot".',
    nos: [
      { chave: "ini", tipo: "inicio_automacao" },
      {
        chave: "espera",
        tipo: "aguardar_intervalo",
        dados: { quantidade: 15, unidade: "minutos", se_responder: "seguir" },
      },
      {
        chave: "lembrete",
        tipo: "enviar_mensagem",
        dados: {
          texto:
            "Oi! Vi que seu pedido de {{produto}} ficou pendente. Se quiser concluir, é por aqui:",
        },
      },
      {
        chave: "pagamento",
        tipo: "enviar_pagamento",
        dados: {
          descricao: "{{produto}}",
          valor: "{{valor}}",
          link: "{{link_checkout}}",
          pix: "{{pix_copia_e_cola}}",
        },
      },
      {
        chave: "menu",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Conseguiu finalizar?",
          opcoes: ["Já paguei", "Tive um problema", "Desisti"],
          prazo_minutos: 1440,
        },
      },
      {
        chave: "pago",
        tipo: "enviar_mensagem",
        dados: {
          texto: "Que ótimo! Assim que a plataforma confirmar, você recebe tudo por lá. 😊",
        },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Vou te passar para alguém da equipe te ajudar a concluir." },
      },
      {
        chave: "motivo",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Tudo bem! Pode me contar o que te fez desistir? Isso nos ajuda a melhorar.",
          variavel: "motivo",
          prazo_minutos: 1440,
        },
      },
      { chave: "nota", tipo: "criar_nota", dados: { texto: "Desistiu da compra: {{motivo}}" } },
      {
        chave: "obrigado",
        tipo: "enviar_mensagem",
        dados: { texto: "Obrigado por contar! Se mudar de ideia, é só chamar aqui." },
      },
      {
        chave: "ultimo",
        tipo: "enviar_mensagem",
        dados: {
          texto: "Seu pedido de {{produto}} ainda está aqui. Qualquer dúvida, é só responder. 👋",
        },
      },
    ],
    ligacoes: [
      ["ini", "espera"],
      ["espera", "lembrete"],
      ["lembrete", "pagamento"],
      ["pagamento", "menu"],
      ["pagamento", "equipe", "falha"],
      ["menu", "pago", "opcao-0"],
      ["menu", "equipe", "opcao-1"],
      ["menu", "motivo", "opcao-2"],
      ["menu", "equipe", "invalida"],
      ["menu", "ultimo", "sem_resposta"],
      ["motivo", "nota"],
      ["nota", "obrigado"],
    ],
  },
  {
    id: "atendimento_inicial",
    nome: "Atendimento inicial",
    descricao: "Cumprimenta, pergunta o nome, guarda no cadastro e mostra as opções.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      {
        chave: "nome",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Olá! 😊 Que bom te ver por aqui. Como posso te chamar?",
          variavel: "nome",
        },
      },
      { chave: "grava", tipo: "campo_contato", dados: { campo: "nome", valor: "{{nome}}" } },
      {
        chave: "menu",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Prazer, {{nome}}! Como posso ajudar?",
          opcoes: ["Conhecer os produtos", "Tirar uma dúvida", "Falar com uma pessoa"],
        },
      },
      {
        chave: "produtos",
        tipo: "enviar_mensagem",
        dados: { texto: "Veja tudo o que temos aqui: (cole o link do seu site ou catálogo)" },
      },
      { chave: "ia", tipo: "transferir_ia", dados: { mensagem: "Pode mandar sua dúvida!" } },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Já vou te passar para alguém da equipe." },
      },
    ],
    ligacoes: [
      ["ini", "nome"],
      ["nome", "grava"],
      ["grava", "menu"],
      ["menu", "produtos", "opcao-0"],
      ["menu", "ia", "opcao-1"],
      ["menu", "equipe", "opcao-2"],
      ["menu", "equipe", "invalida"],
      ["ia", "equipe", "falha"],
    ],
  },
  {
    id: "qualificacao",
    nome: "Qualificação comercial",
    descricao:
      "Pergunta o interesse, o prazo e o e-mail, põe no funil e passa para um vendedor em rodízio.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      {
        chave: "interesse",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Olá! Para te atender melhor: o que você procura?",
          opcoes: ["Comprar agora", "Pedir um orçamento", "Só pesquisando"],
        },
      },
      {
        chave: "prazo",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Para quando você precisa?",
          opcoes: ["Esta semana", "Este mês", "Sem pressa"],
        },
      },
      {
        chave: "email",
        tipo: "pedir_digitar",
        dados: { pergunta: "Qual o seu melhor e-mail?", variavel: "email", formato: "email" },
      },
      { chave: "grava", tipo: "campo_contato", dados: { campo: "email", valor: "{{email}}" } },
      { chave: "quente", tipo: "editar_etiquetas", dados: { adicionar: ["lead quente"] } },
      { chave: "funil", tipo: "negocio_funil" },
      {
        chave: "vendedor",
        tipo: "transferir_atendente",
        dados: { modo: "rodizio", mensagem: "Perfeito! Um vendedor já vai falar com você." },
      },
      {
        chave: "nutrir",
        tipo: "enviar_mensagem",
        dados: { texto: "Sem problema! Quando quiser, é só chamar aqui. 😉" },
      },
    ],
    ligacoes: [
      ["ini", "interesse"],
      ["interesse", "prazo", "opcao-0"],
      ["interesse", "prazo", "opcao-1"],
      ["interesse", "nutrir", "opcao-2"],
      ["interesse", "prazo", "invalida"],
      ["prazo", "email", "opcao-0"],
      ["prazo", "email", "opcao-1"],
      ["prazo", "email", "opcao-2"],
      ["prazo", "email", "invalida"],
      ["email", "grava"],
      ["email", "funil", "invalida"],
      ["grava", "quente"],
      ["quente", "funil"],
      ["funil", "vendedor"],
    ],
  },
  {
    id: "apresentar_produtos",
    nome: "Apresentação de produtos",
    descricao:
      "O cliente escolhe o que quer ver e recebe o produto do Catálogo com foto e preço atuais.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      {
        chave: "menu",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Qual produto você quer conhecer?",
          opcoes: ["Produto 1", "Produto 2", "Falar com uma pessoa"],
        },
      },
      { chave: "p1", tipo: "enviar_produto" },
      { chave: "p2", tipo: "enviar_produto" },
      {
        chave: "comprar",
        tipo: "pedir_escolher",
        dados: { pergunta: "Gostou? Quer comprar?", opcoes: ["Quero comprar", "Ver outro"] },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Ótimo! Já vou te passar para alguém da equipe fechar com você." },
      },
    ],
    ligacoes: [
      ["ini", "menu"],
      ["menu", "p1", "opcao-0"],
      ["menu", "p2", "opcao-1"],
      ["menu", "equipe", "opcao-2"],
      ["menu", "equipe", "invalida"],
      ["p1", "comprar"],
      ["p2", "comprar"],
      ["comprar", "equipe", "opcao-0"],
      ["comprar", "menu", "opcao-1"],
      ["comprar", "equipe", "invalida"],
    ],
  },
  {
    id: "catalogo",
    nome: "Envio de catálogo",
    descricao: "Manda o catálogo em PDF e o link do site, e oferece ajuda para escolher.",
    nos: [
      {
        chave: "ini",
        tipo: "inicio_canal",
        dados: { gatilho: "palavra_chave", palavras: ["catálogo", "catalogo", "preços"] },
      },
      { chave: "pdf", tipo: "enviar_midia", dados: { legenda: "Aqui está o nosso catálogo! 📖" } },
      {
        chave: "site",
        tipo: "enviar_mensagem",
        dados: { texto: "Também dá para ver tudo no site: (cole o link do seu site)" },
      },
      {
        chave: "ajuda",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Quer ajuda para escolher?",
          opcoes: ["Sim, quero ajuda", "Não, obrigado"],
          prazo_minutos: 1440,
        },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Já vou te passar para alguém da equipe." },
      },
      {
        chave: "fim",
        tipo: "finalizar_conversa",
        dados: { mensagem: "Qualquer coisa, é só chamar!" },
      },
    ],
    ligacoes: [
      ["ini", "pdf"],
      ["pdf", "site"],
      ["site", "ajuda"],
      ["ajuda", "equipe", "opcao-0"],
      ["ajuda", "fim", "opcao-1"],
      ["ajuda", "equipe", "invalida"],
    ],
  },
  {
    id: "cobrar",
    nome: "Envio de pagamento",
    descricao: "Confere o e-mail do cliente e manda o link de pagamento e o Pix.",
    nos: [
      { chave: "ini", tipo: "inicio_manual" },
      {
        chave: "email",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Para eu gerar o seu pedido, qual o seu e-mail?",
          variavel: "email",
          formato: "email",
          usar_mensagem_anterior: true,
        },
      },
      { chave: "grava", tipo: "campo_contato", dados: { campo: "email", valor: "{{email}}" } },
      {
        chave: "pagamento",
        tipo: "enviar_pagamento",
        dados: { descricao: "Seu pedido", mensagem: "Pronto! Para concluir:" },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Vou te passar para alguém da equipe concluir com você." },
      },
    ],
    ligacoes: [
      ["ini", "email"],
      ["email", "grava"],
      ["email", "equipe", "invalida"],
      ["grava", "pagamento"],
      ["pagamento", "equipe", "falha"],
    ],
  },
  {
    id: "sem_resposta",
    nome: "Recuperar cliente sem resposta",
    descricao:
      "Para uma automação de silêncio: puxa assunto e, sem resposta em 1 dia, encerra com educação.",
    nos: [
      { chave: "ini", tipo: "inicio_automacao" },
      {
        chave: "volta",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Oi! Ficou alguma dúvida? Posso te ajudar com alguma coisa?",
          opcoes: ["Sim, tenho dúvida", "Quero falar com alguém", "Não, obrigado"],
          prazo_minutos: 1440,
        },
      },
      { chave: "ia", tipo: "transferir_ia", dados: { mensagem: "Claro! Pode mandar." } },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Já vou te passar para alguém da equipe." },
      },
      {
        chave: "fim",
        tipo: "finalizar_conversa",
        dados: { mensagem: "Tudo bem! Estamos aqui quando precisar. 👋" },
      },
    ],
    ligacoes: [
      ["ini", "volta"],
      ["volta", "ia", "opcao-0"],
      ["volta", "equipe", "opcao-1"],
      ["volta", "fim", "opcao-2"],
      ["volta", "equipe", "invalida"],
      ["volta", "fim", "sem_resposta"],
      ["ia", "equipe", "falha"],
    ],
  },
  {
    id: "followup_comercial",
    nome: "Follow-up comercial",
    descricao:
      "O atendente dispara na conversa: agradece, avisa do retorno e põe o contato num follow-up.",
    nos: [
      { chave: "ini", tipo: "inicio_manual" },
      {
        chave: "msg",
        tipo: "enviar_mensagem",
        dados: {
          texto: "Obrigado pela conversa! Vou te acompanhar por aqui nos próximos dias. 😊",
        },
      },
      { chave: "followup", tipo: "iniciar_followup" },
    ],
    ligacoes: [
      ["ini", "msg"],
      ["msg", "followup"],
    ],
  },
  {
    id: "confirmar_agendamento",
    nome: "Confirmação de agendamento",
    descricao:
      "Para um lembrete da Agenda: pergunta se o cliente confirma, quer remarcar ou cancelar.",
    nos: [
      { chave: "ini", tipo: "inicio_automacao" },
      {
        chave: "pergunta",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Olá! Passando para confirmar o seu horário. Tudo certo?",
          opcoes: ["Confirmo", "Quero remarcar", "Quero cancelar"],
          prazo_minutos: 720,
        },
      },
      { chave: "ok", tipo: "enviar_mensagem", dados: { texto: "Perfeito, te esperamos! 😊" } },
      { chave: "remarcar", tipo: "reagendar_horario" },
      { chave: "cancelar", tipo: "cancelar_agendamento" },
      {
        chave: "cancelado",
        tipo: "enviar_mensagem",
        dados: {
          texto:
            "Pronto, cancelei o horário de {{agendamento}}. Quando quiser marcar de novo, é só chamar.",
        },
      },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Vou te passar para alguém da equipe resolver o seu horário." },
      },
    ],
    ligacoes: [
      ["ini", "pergunta"],
      ["pergunta", "ok", "opcao-0"],
      ["pergunta", "remarcar", "opcao-1"],
      ["pergunta", "cancelar", "opcao-2"],
      ["pergunta", "equipe", "invalida"],
      ["remarcar", "equipe", "sem_agendamento"],
      ["remarcar", "equipe", "sem_horario"],
      ["remarcar", "equipe", "invalida"],
      ["cancelar", "cancelado"],
      ["cancelar", "equipe", "sem_agendamento"],
      ["cancelar", "equipe", "falha"],
    ],
  },
  {
    id: "reagendar",
    nome: "Reagendamento",
    descricao: 'Quem escreve "remarcar" vê os horários livres e muda o próprio compromisso.',
    nos: [
      {
        chave: "ini",
        tipo: "inicio_canal",
        dados: { gatilho: "palavra_chave", palavras: ["remarcar", "reagendar", "mudar horário"] },
      },
      { chave: "remarcar", tipo: "reagendar_horario" },
      {
        chave: "sem",
        tipo: "enviar_mensagem",
        dados: { texto: "Não achei nenhum horário marcado no seu nome. Quer marcar um?" },
      },
      { chave: "agendar", tipo: "agendar_horario" },
      {
        chave: "equipe",
        tipo: "transferir_equipe",
        dados: { mensagem: "Vou te passar para alguém da equipe encontrar um horário com você." },
      },
    ],
    ligacoes: [
      ["ini", "remarcar"],
      ["remarcar", "sem", "sem_agendamento"],
      ["remarcar", "equipe", "sem_horario"],
      ["remarcar", "equipe", "invalida"],
      ["sem", "agendar"],
      ["agendar", "equipe", "sem_horario"],
      ["agendar", "equipe", "invalida"],
    ],
  },
  {
    id: "falar_com_vendedor",
    nome: "Transferência para vendedor",
    descricao: "Volta o cliente para o vendedor que já o atendeu; quem é novo entra no rodízio.",
    nos: [
      { chave: "ini", tipo: "inicio_canal" },
      { chave: "conhecido", tipo: "primeira_conversa" },
      {
        chave: "anterior",
        tipo: "transferir_atendente",
        dados: {
          modo: "anterior",
          mensagem: "Que bom te ver de novo! Já te passo para quem te atendeu.",
        },
      },
      {
        chave: "rodizio",
        tipo: "transferir_atendente",
        dados: { modo: "rodizio", mensagem: "Olá! Um vendedor já vai falar com você." },
      },
    ],
    ligacoes: [
      ["ini", "conhecido"],
      ["conhecido", "rodizio", "sim"],
      ["conhecido", "anterior", "nao"],
    ],
  },
  {
    id: "pos_venda",
    nome: "Pós-venda",
    descricao: "Quando a venda é aprovada: boas-vindas e, 3 dias depois, pede uma nota.",
    nos: [
      { chave: "ini", tipo: "inicio_automacao" },
      {
        chave: "oi",
        tipo: "enviar_mensagem",
        dados: {
          texto: "Obrigado pela compra de {{produto}}! 🎉 Qualquer dúvida, é só chamar aqui.",
        },
      },
      {
        chave: "espera",
        tipo: "aguardar_intervalo",
        dados: { quantidade: 3, unidade: "dias", se_responder: "esperar" },
      },
      { chave: "nota", tipo: "pedir_avaliacao" },
      { chave: "obrigado", tipo: "enviar_mensagem", dados: { texto: "Valeu pela avaliação! 💜" } },
    ],
    ligacoes: [
      ["ini", "oi"],
      ["oi", "espera"],
      ["espera", "nota"],
      ["nota", "obrigado"],
    ],
  },
  {
    id: "oportunidade_parada",
    nome: "Recuperar oportunidade parada",
    descricao:
      "Para uma automação de etapa parada: pergunta se ainda há interesse e anota o motivo de quem desistiu.",
    nos: [
      { chave: "ini", tipo: "inicio_automacao" },
      {
        chave: "ainda",
        tipo: "pedir_escolher",
        dados: {
          pergunta: "Oi! Ainda tem interesse em seguir com a gente?",
          opcoes: ["Sim, quero continuar", "Agora não"],
          prazo_minutos: 2880,
        },
      },
      {
        chave: "vendedor",
        tipo: "transferir_atendente",
        dados: { modo: "anterior", mensagem: "Ótimo! Já te passo para quem estava te atendendo." },
      },
      {
        chave: "motivo",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Tudo bem! Pode me contar o motivo? Ajuda a gente a melhorar.",
          variavel: "motivo",
        },
      },
      {
        chave: "nota",
        tipo: "criar_nota",
        dados: { texto: "Oportunidade parada — motivo: {{motivo}}" },
      },
      {
        chave: "fim",
        tipo: "finalizar_conversa",
        dados: { mensagem: "Obrigado! Estamos aqui quando precisar." },
      },
    ],
    ligacoes: [
      ["ini", "ainda"],
      ["ainda", "vendedor", "opcao-0"],
      ["ainda", "motivo", "opcao-1"],
      ["ainda", "vendedor", "invalida"],
      ["motivo", "nota"],
      ["nota", "fim"],
    ],
  },
  ...MODELOS_POR_NEGOCIO,
];

/** Os tipos de passo que a ideia usa (para a tela marcar o que o plano não inclui). */
export function passosDaIdeia(ideia: Ideia): TipoDePasso[] {
  return [...new Set(ideia.nos.map((n) => n.tipo))];
}

/**
 * Nós e ligações da ideia com ids novos, já organizados e deslocados para
 * começar em `origem` (a tela põe ao lado do que já está no quadro).
 */
export function montarIdeia(
  ideia: Ideia,
  novoId: () => string,
  origem: { x: number; y: number } = { x: 0, y: 0 },
): Grafo {
  const ids = new Map(ideia.nos.map((n) => [n.chave, novoId()]));
  const nodes = ideia.nos.map((n) => ({
    id: ids.get(n.chave)!,
    type: n.tipo,
    position: { x: 0, y: 0 },
    data: configDoPasso[n.tipo].parse(n.dados ?? {}) as Record<string, unknown>,
  }));
  const edges = ideia.ligacoes.map(([de, para, saida = "proximo"]) => ({
    id: novoId(),
    source: ids.get(de)!,
    target: ids.get(para)!,
    sourceHandle: saida,
  }));
  const pos = organizarBlocos(nodes, edges);
  const minX = Math.min(...[...pos.values()].map((p) => p.x));
  const minY = Math.min(...[...pos.values()].map((p) => p.y));
  return {
    nodes: nodes.map((n) => {
      const p = pos.get(n.id)!;
      return { ...n, position: { x: p.x - minX + origem.x, y: p.y - minY + origem.y } };
    }),
    edges,
  };
}
