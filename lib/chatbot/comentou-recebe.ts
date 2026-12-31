/**
 * "Comentou, recebe no direct": o formulário rápido que monta o fluxo sozinho. PURO.
 *
 * A ordem é a que o mercado já validou (ManyChat, "Auto-DM links from comments"): abertura
 * com botão → e-mail → pedido para seguir → link → lembrete. A abertura é obrigatória: a Meta
 * só deixa mandar UMA mensagem a quem comentou, e é o toque no botão que abre as 24 horas.
 */
import type { Ideia } from "./ideias";

export interface ComentouRecebe {
  contaId: string | null;
  publicacoes: "todas" | "proxima" | "escolhidas";
  publicacaoIds: string[];
  /** ISO de quando a pessoa escolheu "próxima". */
  proximaDesde: string | null;
  palavras: string[];
  respostasPublicas: string[];
  abertura: string;
  botaoDaAbertura: string;
  pedirEmail: boolean;
  pedirParaSeguir: boolean;
  /** O @ da conta, para o pedido de seguir levar o endereço do perfil. */
  usuario: string | null;
  texto: string;
  link: string;
  botaoDoLink: string;
  /** Horas até o lembrete para quem não respondeu; 0 = sem lembrete. */
  lembreteEmHoras: number;
  lembrete: string;
}

/** Folga dentro das 24 horas que a Meta dá para responder. */
export const MAX_HORAS_DO_LEMBRETE = 20;

export const COMENTOU_RECEBE_PADRAO: ComentouRecebe = {
  contaId: null,
  publicacoes: "todas",
  publicacaoIds: [],
  proximaDesde: null,
  palavras: ["quero"],
  respostasPublicas: [
    "Te mandei no direct, {{usuario}}! 📩",
    "Prontinho, {{usuario}}! Olha o seu direct 😉",
    "Enviado, {{usuario}}! Confere a sua caixa de mensagens 💬",
  ],
  abertura: "Oi! Vi o seu comentário 😊 Toque no botão que eu te mando.",
  botaoDaAbertura: "Quero receber",
  pedirEmail: false,
  pedirParaSeguir: false,
  usuario: null,
  texto: "Aqui está, como prometido!",
  link: "",
  botaoDoLink: "Abrir",
  lembreteEmHoras: 0,
  lembrete: "Conseguiu abrir? Qualquer dúvida, é só responder aqui 😊",
};

export function montarComentouRecebe(dados: ComentouRecebe): Ideia {
  const c = { ...dados, botaoDoLink: dados.botaoDoLink.trim() || COMENTOU_RECEBE_PADRAO.botaoDoLink };
  const nos: Ideia["nos"] = [
    {
      chave: "ini",
      tipo: "inicio_rede",
      dados: {
        gatilho: "comentario",
        channel_session_id: c.contaId,
        publicacoes: c.publicacoes,
        publicacao_ids: c.publicacoes === "escolhidas" ? c.publicacaoIds : [],
        proxima_desde: c.publicacoes === "proxima" ? c.proximaDesde : null,
        palavras: c.palavras,
        respostas_publicas: c.respostasPublicas,
      },
    },
    {
      chave: "abre",
      tipo: "pedir_escolher",
      dados: {
        pergunta: c.abertura,
        opcoes: [c.botaoDaAbertura],
        mensagem_invalida: `Toque em “${c.botaoDaAbertura}” que eu te mando.`,
      },
    },
  ];
  const ligacoes: Ideia["ligacoes"] = [["ini", "abre"]];
  // As pontas que ainda esperam o próximo passo.
  let soltas: [de: string, saida: string][] = [["abre", "opcao-0"]];
  const ligar = (chave: string) => {
    for (const [de, saida] of soltas) ligacoes.push([de, chave, saida]);
  };

  if (c.pedirEmail) {
    nos.push(
      {
        chave: "email",
        tipo: "pedir_digitar",
        dados: {
          pergunta: "Qual é o seu melhor e-mail? Assim eu também te mando por lá.",
          variavel: "email",
          formato: "email",
          mensagem_invalida: "Esse e-mail parece incompleto. Pode escrever de novo?",
          tentativas: 2,
        },
      },
      { chave: "guarda", tipo: "campo_contato", dados: { campo: "email", valor: "{{email}}" } },
    );
    ligar("email");
    ligacoes.push(["email", "guarda", "proximo"]);
    // Quem não acerta o e-mail recebe o link do mesmo jeito: perder o e-mail é melhor que a pessoa.
    soltas = [["guarda", "proximo"], ["guarda", "invalido"], ["email", "invalida"]];
  }

  if (c.pedirParaSeguir) {
    const perfil = c.usuario ? `\n\nhttps://instagram.com/${c.usuario}` : "";
    nos.push(
      { chave: "segue", tipo: "segue_perfil" },
      {
        chave: "pede",
        tipo: "pedir_escolher",
        dados: {
          pergunta: `Falta só um passo: siga o nosso perfil e depois toque no botão abaixo 👇${perfil}`,
          opcoes: ["Já estou seguindo"],
          mensagem_invalida: "Depois de seguir, toque em “Já estou seguindo”.",
        },
      },
      { chave: "segue2", tipo: "segue_perfil" },
      {
        chave: "pede2",
        tipo: "pedir_escolher",
        dados: {
          pergunta: `Ainda não apareceu aqui que você segue o perfil. Confira se tocou em Seguir e tente de novo.${perfil}`,
          opcoes: ["Já estou seguindo"],
          mensagem_invalida: "Depois de seguir, toque em “Já estou seguindo”.",
        },
      },
    );
    ligar("segue");
    ligacoes.push(
      ["segue", "pede", "nao"],
      ["pede", "segue2", "opcao-0"],
      ["segue2", "pede2", "nao"],
      ["pede2", "segue2", "opcao-0"],
    );
    soltas = [["segue", "sim"], ["segue2", "sim"]];
  }

  if (c.lembreteEmHoras > 0) {
    // Uma pergunta com prazo, e não "Aguardar": quem responde sai do fluxo e é atendido; só
    // quem ficou em silêncio recebe o lembrete.
    const link = c.link ? `\n\n${c.botaoDoLink ? `${c.botaoDoLink}: ` : ""}${c.link}` : "";
    nos.push(
      {
        chave: "link",
        tipo: "pedir_digitar",
        dados: {
          pergunta: `${c.texto}${link}`,
          variavel: "resposta",
          prazo_minutos: Math.min(c.lembreteEmHoras, MAX_HORAS_DO_LEMBRETE) * 60,
        },
      },
      { chave: "lembra", tipo: "enviar_mensagem", dados: { texto: c.lembrete } },
    );
    ligar("link");
    ligacoes.push(["link", "lembra", "sem_resposta"]);
  } else {
    nos.push({
      chave: "link",
      tipo: "enviar_mensagem",
      dados: { texto: c.texto, botao_texto: c.link ? c.botaoDoLink : "", botao_url: c.link },
    });
    ligar("link");
  }
  return {
    id: "comentou_recebe",
    nome: "Comentou, recebe no direct",
    descricao: "Montado pelo formulário rápido.",
    nos,
    ligacoes,
  };
}
