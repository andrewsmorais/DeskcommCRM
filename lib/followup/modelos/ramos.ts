/**
 * MODELOS PARA OS OUTROS RAMOS — salão, loja, comida, serviços, cursos, imóveis, academia e pet.
 *
 * Os de clínica (`clinica.ts`) nasceram primeiro e falam de "paciente" e "exame"; um salão ou
 * uma loja estranhava. Os textos daqui seguem as mesmas três regras de lá: sem variável (nada
 * da ficha entra na mensagem), sem promessa de preço, horário, desconto ou resultado, e sem o
 * nome de nenhuma empresa. Respondeu qualquer coisa, o fluxo é cancelado e o atendimento assume.
 */
import { montarEscada } from "./escada";
import type { ModeloDeFollowup, NichoDeModelo } from "./tipos";

const DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;

type Quando = "silencio" | "etapa" | "falta";
/** [horas de espera antes (0 = na hora), rótulo no construtor, texto] */
type Toque = [number, string, string];

const DISPARA: Record<Quando, string> = {
  silencio: "Um dia inteiro sem a pessoa responder.",
  etapa: "O negócio entrar na etapa do funil que você escolher.",
  falta: "Alguém confirmar na agenda que a pessoa não compareceu.",
};

function modelo(
  id: string,
  nicho: NichoDeModelo,
  nome: string,
  jornada: string,
  resumo: string,
  quando: Quando,
  prazoDias: number,
  toques: Toque[],
): ModeloDeFollowup {
  return {
    id,
    nicho,
    nome,
    jornada,
    resumo,
    oQueDispara: DISPARA[quando],
    pedeEtapa: quando === "etapa",
    handoffPolicy: "pause",
    gatilho: ({ stageId }) =>
      quando === "etapa"
        ? { kind: "stage_change", params: { stage_id: stageId! }, cancel_on_reply: true }
        : quando === "falta"
          ? { kind: "appointment_no_show", cancel_on_reply: true }
          : { kind: "silence", params: { threshold_minutes: 24 * 60 }, cancel_on_reply: true },
    grafo: montarEscada({
      prazoDeRespostaMs: prazoDias * DIA_MS,
      sim: { rotulo: "Quer seguir", padrao: "quero" },
      rotuloDoFimSim: "Fim: quis seguir",
      notaDeResposta: "A pessoa respondeu — quem segue a conversa é o atendimento.",
      toques: toques.map(([horas, rotulo, texto]) => ({
        ...(horas ? { esperaAntesMs: horas * HORA_MS } : {}),
        rotulo,
        texto,
      })),
    }),
  };
}

const D = 24;

export const MODELOS_DOS_RAMOS: readonly ModeloDeFollowup[] = [
  // ─── Salão, barbearia e estética ────────────────────────────────────────────
  modelo("beleza-marcacao-retomada", "beleza", "Salão · quem perguntou e não marcou", "Marcação",
    "A pessoa perguntou sobre um serviço e a conversa parou antes de marcar.", "silencio", 2, [
    [0, "Retoma a marcação", "Oi! Ficamos de ver o seu horário e a conversa parou por aqui. Quer que eu veja o que ainda está livre?"],
    [2 * D, "Pergunta o período", "Passando de novo 🙂 Me diz o dia e o período que ficam melhores para você, que eu procuro um horário."],
    [4 * D, "Último toque", "Esta é a última vez que eu apareço sobre isso. Quando quiser marcar, é só me chamar."],
  ]),
  modelo("beleza-falta-remarcar", "beleza", "Salão · remarcar quem não veio", "Falta",
    "A falta foi confirmada na agenda. O fluxo oferece outro horário em vez de perder o cliente.", "falta", 2, [
    [2, "Oferece outro horário", "Oi! Hoje não deu certo o nosso horário, né? Acontece 🙂 Quer que eu veja outro para você?"],
    [2 * D, "Pede dia e período", "Consigo procurar outro horário. Qual dia da semana e período funcionam melhor?"],
    [5 * D, "Encerra o assunto", "Se ainda quiser remarcar, é só me responder. Depois desta eu paro de lembrar."],
  ]),
  modelo("beleza-voltar", "beleza", "Salão · convidar para voltar", "Retorno",
    "Um mês depois do atendimento, convida a marcar de novo. Ajuste o prazo ao seu serviço.", "etapa", 7, [
    [30 * D, "Convida a voltar", "Oi! Já faz um tempinho desde a sua última visita. Quer que eu veja um horário para você?"],
    [10 * D, "Lembra de novo", "Se quiser cuidar de novo, me diz o melhor dia que eu procuro um horário 🙂"],
    [20 * D, "Porta aberta", "Não vou ficar insistindo. Quando bater a vontade, é só me chamar por aqui."],
  ]),

  // ─── Loja (virtual ou física) ───────────────────────────────────────────────
  modelo("loja-duvida-retomada", "loja", "Loja · quem perguntou e sumiu", "Interesse",
    "A pessoa perguntou de um produto e parou de responder antes de comprar.", "silencio", 2, [
    [0, "Ajuda na escolha", "Oi! Ficou alguma dúvida sobre o produto? Posso ajudar com tamanho, prazo ou forma de pagamento."],
    [2 * D, "Oferece outra opção", "Se aquele não era bem o que você queria, me conta o que procura que eu mostro outras opções."],
    [4 * D, "Último toque", "Vou parar de chamar por aqui. Se quiser retomar a compra, é só responder."],
  ]),
  modelo("loja-pagamento-pendente", "loja", "Loja · pedido esperando pagamento", "Pagamento",
    "O pedido foi fechado e o pagamento não caiu. Escolha a etapa em que o negócio espera o pagamento.", "etapa", 1, [
    [2, "Confere se deu certo", "Oi! Vi que o seu pedido ainda está esperando o pagamento. Deu algum problema? Posso te ajudar."],
    [1 * D, "Oferece o link de novo", "Se precisar, mando o link de pagamento de novo. É só me avisar."],
    [2 * D, "Encerra", "Último lembrete sobre o pedido. Se quiser concluir, me responde que eu ajudo. Se desistiu, tudo bem também."],
  ]),
  modelo("loja-pos-venda", "loja", "Loja · pós-venda e recompra", "Pós-venda",
    "Depois da venda, pergunta como foi e mais tarde convida a comprar de novo.", "etapa", 5, [
    [7 * D, "Pergunta como foi", "Oi! Deu tudo certo com o seu pedido? Se tiver qualquer problema, me chama que a gente resolve."],
    [10 * D, "Pede a opinião", "Se puder contar o que achou, ajuda muito a gente a melhorar 🙂"],
    [30 * D, "Convida a voltar", "Quando quiser repor ou conhecer as novidades, é só me chamar por aqui."],
  ]),

  // ─── Restaurante, padaria e delivery ────────────────────────────────────────
  modelo("comida-pedido-parado", "alimentacao", "Delivery · pedido que ficou pela metade", "Pedido",
    "A pessoa começou a pedir e não terminou.", "etapa", 1, [
    [1, "Retoma o pedido", "Oi! O seu pedido ficou pela metade. Quer que eu finalize para você?"],
    [1 * D, "Convida de novo", "Se quiser pedir hoje, é só me dizer o que vai ser 🙂"],
    [2 * D, "Encerra", "Não vou insistir. Quando quiser pedir, estamos por aqui."],
  ]),
  modelo("comida-voltar", "alimentacao", "Delivery · chamar para pedir de novo", "Retorno",
    "Dias depois da entrega, convida a pedir de novo. Mande só para quem topou receber.", "etapa", 7, [
    [10 * D, "Pergunta se gostou", "Oi! Gostou do último pedido? Se algo não ficou bom, me conta."],
    [10 * D, "Convida a pedir", "Deu vontade de pedir de novo? É só me chamar que eu anoto."],
    [30 * D, "Porta aberta", "Faz um tempo que a gente não te atende. Quando quiser, é só responder. Se preferir não receber mensagem, me avisa."],
  ]),
  modelo("comida-encomenda", "alimentacao", "Encomenda · confirmar antes de fechar", "Encomenda",
    "A pessoa pediu preço de encomenda (bolo, salgado, marmita) e não confirmou.", "silencio", 2, [
    [0, "Confirma o interesse", "Oi! Ainda quer fazer a encomenda? Me passa a data e a quantidade que eu organizo."],
    [2 * D, "Lembra do prazo", "Para garantir a sua data, preciso da confirmação com antecedência. Quer fechar?"],
    [3 * D, "Encerra", "Vou encerrar este pedido por aqui. Se quiser retomar, é só me chamar."],
  ]),

  // ─── Prestador de serviço e orçamento ───────────────────────────────────────
  modelo("servicos-orcamento", "servicos", "Serviços · orçamento sem resposta", "Orçamento",
    "O orçamento foi enviado e a pessoa não respondeu. É onde mais se perde venda.", "etapa", 3, [
    [1 * D, "Conseguiu ver?", "Oi! Conseguiu ver o orçamento? Se quiser, explico qualquer item."],
    [3 * D, "Oferece ajustar", "Se algum ponto não couber agora, a gente pode ajustar ou dividir em etapas. Quer conversar?"],
    [7 * D, "Encerra", "Vou deixar o seu orçamento guardado e paro de chamar. Quando quiser retomar, é só responder."],
  ]),
  modelo("servicos-pedido-incompleto", "servicos", "Serviços · pedido sem os detalhes", "Pedido",
    "A pessoa chamou, mas não mandou o que falta para você avaliar.", "silencio", 2, [
    [0, "Pede os detalhes", "Oi! Para eu te ajudar, só falta saber: o que precisa ser feito, o bairro e, se puder, uma foto."],
    [2 * D, "Facilita", "Pode mandar do seu jeito mesmo, até por áudio. Com isso eu já consigo avaliar."],
    [4 * D, "Encerra", "Vou encerrar por aqui para não incomodar. Se ainda precisar do serviço, é só me chamar."],
  ]),
  modelo("servicos-visita-falta", "servicos", "Serviços · visita que não aconteceu", "Falta",
    "A visita marcada não aconteceu. O fluxo tenta remarcar.", "falta", 2, [
    [2, "Oferece remarcar", "Oi! A gente não conseguiu se encontrar na visita. Quer marcar outro dia?"],
    [2 * D, "Pede o dia", "Me diz o dia e o período que funcionam para você, que eu vejo com a equipe."],
    [5 * D, "Encerra", "Se ainda quiser a visita, é só me responder. Depois desta eu paro de lembrar."],
  ]),

  // ─── Cursos, infoprodutos e afiliados ───────────────────────────────────────
  modelo("cursos-duvida", "cursos", "Curso · tirar a dúvida que trava", "Interesse",
    "A pessoa perguntou sobre o curso e parou de responder.", "silencio", 2, [
    [0, "Pergunta a dúvida", "Oi! Ficou alguma dúvida sobre o curso? Posso explicar o conteúdo, o acesso ou a garantia."],
    [2 * D, "É para você?", "Se quiser, me conta o seu objetivo que eu digo com sinceridade se o curso combina com ele."],
    [4 * D, "Último toque", "Vou parar de chamar por aqui. Se decidir entrar, é só me responder."],
  ]),
  modelo("cursos-pagamento", "cursos", "Curso · pagamento que não saiu", "Pagamento",
    "Boleto, Pix ou cartão que não concluiu. Escolha a etapa em que o negócio espera o pagamento.", "etapa", 1, [
    [1, "Oferece ajuda", "Oi! O pagamento do curso não foi concluído. Aconteceu algum problema? Posso ajudar."],
    [1 * D, "Outra forma", "Se preferir outra forma de pagamento, me avisa que eu mando o link."],
    [2 * D, "Encerra", "Último aviso sobre a inscrição. Se quiser concluir, é só responder. Se mudou de ideia, tudo certo."],
  ]),
  modelo("cursos-aluno", "cursos", "Curso · acompanhar quem entrou", "Pós-venda",
    "Depois da compra, confere o acesso e se a pessoa começou.", "etapa", 3, [
    [1 * D, "Confere o acesso", "Oi! Você conseguiu entrar na área do aluno? Se tiver qualquer dificuldade, me chama."],
    [6 * D, "Começou?", "Como está indo o começo? Se travou em algum ponto, me conta que eu ajudo."],
    [20 * D, "Não desistir", "Passando para lembrar que o seu acesso está aí. Um pouco por semana já faz diferença."],
  ]),

  // ─── Imobiliária e corretor ─────────────────────────────────────────────────
  modelo("imoveis-busca-parada", "imobiliaria", "Imóveis · quem parou de responder", "Busca",
    "A pessoa pediu imóvel e a conversa parou antes da visita.", "silencio", 3, [
    [0, "Confirma o que procura", "Oi! Ainda está procurando imóvel? Me confirma a região e a faixa de valor que eu separo opções."],
    [3 * D, "Oferece visita", "Posso agendar uma visita quando ficar bom para você. Prefere durante a semana ou no sábado?"],
    [7 * D, "Encerra", "Vou pausar o contato para não incomodar. Quando quiser retomar a busca, é só me chamar."],
  ]),
  modelo("imoveis-pos-visita", "imobiliaria", "Imóveis · depois da visita", "Visita",
    "Quem visitou está decidindo. O fluxo acompanha sem pressionar.", "etapa", 3, [
    [1 * D, "O que achou", "Oi! O que achou do imóvel que visitou? Pode falar com sinceridade, ajuda a acertar a busca."],
    [5 * D, "Outras opções", "Quer ver outras opções parecidas, ou ficou com alguma dúvida sobre documentação ou pagamento?"],
    [14 * D, "Porta aberta", "Quando quiser conversar de novo sobre a sua busca, é só responder."],
  ]),
  modelo("imoveis-falta", "imobiliaria", "Imóveis · remarcar a visita", "Falta",
    "A pessoa não apareceu na visita.", "falta", 2, [
    [2, "Oferece outra data", "Oi! Não conseguimos nos encontrar na visita. Quer marcar outro dia?"],
    [2 * D, "Pede o horário", "Me diz o dia e o horário que funcionam melhor que eu organizo com o corretor."],
    [6 * D, "Encerra", "Se ainda quiser visitar, é só me responder. Depois desta eu paro de lembrar."],
  ]),

  // ─── Academia, escola e mensalidade ─────────────────────────────────────────
  modelo("academia-experimental", "academia", "Academia · quem não marcou a aula experimental", "Experimental",
    "A pessoa perguntou dos planos e não marcou a aula.", "silencio", 2, [
    [0, "Convida para a aula", "Oi! Quer conhecer antes de decidir? Posso marcar uma aula experimental para você."],
    [3 * D, "Pergunta o horário", "Você costuma ter mais tempo de manhã, à tarde ou à noite? Assim vejo um horário bom."],
    [5 * D, "Último toque", "Vou parar de chamar por aqui. Quando quiser começar, é só responder."],
  ]),
  modelo("academia-falta", "academia", "Academia · faltou na aula experimental", "Falta",
    "Marcou e não veio. O fluxo oferece outra data.", "falta", 2, [
    [2, "Oferece outra data", "Oi! Sentimos sua falta na aula. Quer marcar outro dia?"],
    [2 * D, "Incentiva", "Começar é a parte mais difícil 🙂 Me diz o melhor horário que eu reservo."],
    [6 * D, "Encerra", "Se ainda quiser conhecer, é só me responder. Não vou insistir mais."],
  ]),
  modelo("academia-decisao", "academia", "Academia · fez a aula e não se matriculou", "Matrícula",
    "Quem fez a experimental e não fechou. Escolha a etapa de quem fez a aula.", "etapa", 3, [
    [1 * D, "Como foi", "Oi! O que achou da aula? Ficou alguma dúvida sobre os planos?"],
    [3 * D, "Ajuda a decidir", "Se quiser, explico as opções de plano para ver qual combina com a sua rotina."],
    [10 * D, "Porta aberta", "Quando decidir começar, é só me chamar por aqui."],
  ]),

  // ─── Pet shop e veterinário ─────────────────────────────────────────────────
  modelo("pet-voltar", "pet", "Pet · lembrar o próximo banho", "Retorno",
    "Algumas semanas depois do banho, convida a marcar o próximo.", "etapa", 5, [
    [21 * D, "Lembra do banho", "Oi! Já está chegando a hora do próximo banho do seu pet. Quer que eu veja um horário?"],
    [7 * D, "Lembra de novo", "Se quiser marcar, me diz o melhor dia que eu procuro um horário 🐾"],
    [21 * D, "Porta aberta", "Quando precisar cuidar do seu pet de novo, é só me chamar."],
  ]),
  modelo("pet-marcacao", "pet", "Pet · quem perguntou e não marcou", "Marcação",
    "A pessoa perguntou de banho, tosa ou consulta e não marcou.", "silencio", 2, [
    [0, "Retoma", "Oi! Quer que eu veja um horário para o seu pet?"],
    [2 * D, "Pede os dados", "Me conta o porte do pet e o dia que fica melhor, que eu organizo."],
    [4 * D, "Encerra", "Vou parar de chamar por aqui. Quando quiser marcar, é só responder."],
  ]),
  modelo("pet-falta", "pet", "Pet · remarcar quem não veio", "Falta",
    "O horário ficou vago. O fluxo oferece outro.", "falta", 2, [
    [2, "Oferece outro horário", "Oi! Hoje não conseguimos atender o seu pet. Quer remarcar?"],
    [2 * D, "Pede o período", "Qual dia e período funcionam melhor para você trazer o seu pet?"],
    [5 * D, "Encerra", "Se ainda quiser remarcar, é só me responder. Depois desta eu paro de lembrar."],
  ]),
];
