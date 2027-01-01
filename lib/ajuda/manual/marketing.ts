import type { Guia } from "./tipos";

/**
 * Marketing para pequeno negócio, ligado ao que o CRM faz. O assistente de ajuda usa estes
 * guias quando a pessoa pede estratégia, e o site do manual os publica inteiros.
 *
 * Regra da casa: nada de número de mercado sem fonte nem promessa de resultado. Datas vão
 * pela regra ("segundo domingo de maio"), que não envelhece. Recurso do CRM citado aqui
 * existe de verdade e diz o plano quando não é de todos.
 */
export const GUIAS_DE_MARKETING: Guia[] = [
  {
    id: "marketing-por-onde-comecar",
    titulo: "Marketing: por onde começar",
    conteudo: `Marketing de negócio pequeno são quatro trabalhos. O erro mais comum é gastar tudo no primeiro e esquecer os outros três.

1. **Atrair:** a pessoa certa descobre que você existe.
2. **Converter:** quem chamou vira cliente.
3. **Fazer voltar:** quem comprou compra de novo.
4. **Ser indicado:** quem gostou traz outra pessoa.

**A ordem certa é de trás para frente.** Antes de pagar anúncio, conserte o atendimento e traga de volta quem já conhece você. Anúncio em cima de atendimento lento é dinheiro jogado fora.

**Três perguntas antes de qualquer ação**

- **Para quem?** Uma pessoa só, com nome de problema: "mulher que fez progressiva e está com o cabelo quebrando", e não "mulheres de 18 a 60 anos".
- **Qual a oferta de entrada?** Algo fácil de dizer sim, com começo e fim: avaliação, primeira visita, kit, aula experimental, orçamento no mesmo dia.
- **O que ela faz agora?** Uma ação só: "chame no WhatsApp e escreva AVALIAÇÃO".

**Oferta boa não é desconto.** Antes de baixar o preço, tente: um brinde que custa pouco, garantia clara, prazo de verdade, parcelamento, um pacote de três, atendimento em horário diferente. Desconto ensina o cliente a esperar o próximo.

**A conta que você precisa saber**

- **Quanto vale um cliente:** valor médio da compra x quantas vezes ele compra por ano.
- **Quanto custou trazer:** gasto com anúncio dividido pelos clientes novos que fecharam, e não por quem só chamou.
- Exemplo inventado: gastou R$ 300, chamaram 40, fecharam 6. Cada cliente novo custou R$ 50. Se ele gasta R$ 80 e volta quatro vezes no ano, valeu. Se compra uma vez com R$ 30 de lucro, não valeu.

**Onde ver isso no sistema:** quem chamou e em que ponto parou, em **Funis**. De onde veio, em **Conversões** e **Vendas por campanha**. Quem está esperando resposta, no **Radar**.`,
  },
  {
    id: "marketing-atrair",
    titulo: "Marketing: atrair clientes para o WhatsApp",
    conteudo: `Comece pelo que é de graça e já tem gente procurando.

**1. Perfil da Empresa no Google** (o que aparece no mapa)
- Complete tudo: categoria certa, horário, fotos reais, serviços com preço e o link do WhatsApp.
- Peça avaliação a todo cliente satisfeito, no mesmo dia, com o link direto.
- Responda todas, inclusive a ruim, com calma e uma solução.

**2. Instagram que gera conversa**
- **Bio em três linhas:** o que você faz e para quem; cidade ou "para todo o Brasil"; a ação ("Agende pelo WhatsApp").
- **Link:** do WhatsApp, com a mensagem já escrita. Assim você sabe de onde a pessoa veio.
- **Destaques:** preços, antes e depois, como funciona, dúvidas, onde fica.
- Termine o post com uma pergunta ou uma palavra para mandar, e não com "gostou? curta".

**3. Anúncio que abre o WhatsApp** (Meta Ads, objetivo de mensagens)
- Só ligue quando o atendimento já responde rápido.
- Comece com um valor que você aceita perder enquanto aprende. Deixe alguns dias sem mexer.
- Um anúncio, uma oferta, um público da sua região. Teste duas imagens, e troque uma coisa por vez.
- O começo do vídeo precisa dizer o problema. Foto real do seu trabalho costuma convencer mais que foto de banco de imagem.
- Ligue a conta em **Configurações › Meta Ads** e veja em **Vendas por campanha** qual anúncio trouxe venda, não só conversa.

**4. Na loja e na rua**
- QR Code no balcão, na sacola, no cartão e na vitrine, abrindo o WhatsApp com uma mensagem pronta.
- **Parceria com vizinho que não concorre:** o salão e a loja de roupa, a academia e a loja de suplemento. Cada um entrega o cartão do outro com um benefício.

**5. Saber o que funcionou**
- Crie um link para cada lugar em **Conversões › Links rastreáveis**: um para a bio, um para o panfleto, um para o parceiro.
- Se não der para criar link, peça uma palavra diferente em cada lugar e use como gatilho no **Chatbot**.

**O que não fazer:** comprar lista de contatos, disparar para quem nunca falou com você, adicionar pessoas em grupo sem pedir. Além de irritar, é o caminho mais rápido para perder o número.`,
  },
  {
    id: "marketing-converter",
    titulo: "Marketing: transformar conversa em venda",
    conteudo: `Quem chama no WhatsApp geralmente chamou mais de um. Ganha quem responde primeiro e facilita.

**As cinco regras**

1. **Responda na hora**, mesmo que seja para perguntar. É aqui que o agente de IA ou o chatbot mais ajuda.
2. **Pergunte antes de dar o preço.** Uma pergunta só: "É para você ou para presente?", "Para quando você precisa?".
3. **Dê o preço com o que está incluído** e termine com uma pergunta. Preço solto encerra a conversa.
4. **Ofereça duas opções:** "quinta às 14h ou sexta às 10h?" funciona melhor que "quando você quer?".
5. **Sempre combine o próximo passo**, com dia e hora.

**Mensagens prontas** (troque o que está entre colchetes)

*Perguntaram só o preço:*
> O [serviço] fica R$ [valor] e já inclui [o que inclui]. Você está pensando em fazer para quando?

*"Está caro":*
> Entendo. O valor inclui [diferencial concreto]. Se quiser começar menor, temos [opção de entrada] por R$ [valor]. Qual faz mais sentido para você agora?

*"Vou pensar":*
> Claro! Ficou alguma dúvida que eu possa resolver? Posso te chamar na [dia] para saber o que decidiu?

*Sumiu depois do preço (um ou dois dias depois):*
> Oi, [nome]! Ainda faz sentido o [serviço] para você? Se preferir deixar para depois, me avisa que eu não incomodo.

*Última tentativa (cerca de uma semana depois):*
> [Nome], vou encerrar o seu atendimento por aqui para não ficar te chamando. Quando quiser retomar, é só mandar um oi.

Duas ou três tentativas bastam. Depois disso, pare.

**Coloque para funcionar sozinho**
- As respostas certas em **Conhecimento** e as regras no prompt do **Agente**.
- As mensagens que a equipe usa em **Respostas rápidas**.
- A cobrança de quem sumiu em **Follow-ups** (plano Impulso em diante) ou no card "Iniciar follow-up" do **Chatbot** (todos os planos).
- Etapa "Parou de responder" no **Funil**, para você enxergar quanto dinheiro está ali.`,
  },
  {
    id: "marketing-fazer-voltar",
    titulo: "Marketing: fazer o cliente voltar e indicar",
    conteudo: `Vender de novo para quem já confia em você costuma dar menos trabalho que conquistar alguém novo. Mesmo assim, quase ninguém faz.

**O calendário do cliente**

| Quando | O que mandar |
|---|---|
| No mesmo dia | Agradecimento e um cuidado útil |
| 2 a 3 dias depois | "Deu tudo certo?" e o pedido de avaliação |
| No prazo natural da recompra | Convite para voltar |
| No aniversário | Um mimo de verdade, com prazo |
| Depois de muito tempo sumido | Uma novidade, e não uma cobrança |

O **prazo natural** muda com o negócio: corte de cabelo, um mês; ração, quando o pacote acaba; revisão do ar-condicionado, seis meses. Descubra o seu olhando quem já voltou.

**Mensagens prontas**

*Pedido de avaliação:*
> Oi, [nome]! Que bom ter te atendido. Se puder contar como foi, ajuda muito o nosso trabalho: [link]. Leva menos de um minuto.

Não ofereça desconto em troca de avaliação: o Google não permite e a avaliação pode ser removida.

*Convite para voltar:*
> Oi, [nome]! Já faz [tempo] do seu [serviço]. Quer garantir um horário? Tenho [opção 1] e [opção 2].

*Indicação:*
> [Nome], se você indicar uma amiga e ela fizer o primeiro [serviço], as duas ganham [benefício]. É só ela falar o seu nome.

**Coloque para funcionar sozinho**
- **Webhooks › Automações:** aniversário e dias sem mensagem.
- **Chatbot** com o passo de avaliação, depois do atendimento.
- **Tags**, como "cliente fiel" e "indicou", para saber quem merece atenção.
- Etapa "Voltar em 30 dias" no **Funil**.

**Cuidado com o número:** fale com quem já é cliente ou já conversou com você, aos poucos, e pare na hora em que a pessoa pedir. Mensagem igual para muita gente de uma vez é o que mais derruba número de WhatsApp.`,
  },
  {
    id: "marketing-conteudo",
    titulo: "Marketing: o que postar, com um mês pronto",
    conteudo: `Três posts bons por semana valem mais que um por dia feito com pressa. Grave tudo num dia só.

**Os cinco tipos que trazem conversa**

1. **Prova:** antes e depois, cliente satisfeito, pedido embalado. Sempre com autorização de quem aparece.
2. **Resposta:** uma dúvida real que chegou no WhatsApp. É a mina de ouro: abra **Conversas** e copie as perguntas.
3. **Bastidor:** como é feito, quem faz, o cuidado que ninguém vê.
4. **Erro comum:** "três coisas que estragam [o resultado]".
5. **Oferta:** o que é, quanto custa, até quando, como pedir. Um em cada cinco posts.

**Um mês pronto**

| Semana | Segunda | Quarta | Sexta |
|---|---|---|---|
| **1** | Quem é você e por que faz isso | Resposta à pergunta mais comum | Antes e depois |
| **2** | Erro comum | Bastidor de um dia de trabalho | Oferta de entrada |
| **3** | Como escolher [produto ou serviço] | Depoimento de cliente | Resposta a uma objeção ("é caro?") |
| **4** | Passo a passo do atendimento | Antes e depois | Oferta com prazo |

**Roteiro de vídeo curto (até 30 segundos)**
1. Uma frase com o problema: "Seu cabelo quebra depois da progressiva?"
2. O motivo, em uma frase.
3. O que você faz, mostrando.
4. A ação: "Manda CABELO no WhatsApp que eu te explico."

**Datas que mudam a venda.** Comece a avisar umas três semanas antes: Carnaval, Dia do Consumidor (15 de março), Páscoa, Dia das Mães (segundo domingo de maio), Dia dos Namorados (12 de junho), Dia dos Pais (segundo domingo de agosto), Dia das Crianças (12 de outubro), Black Friday (última sexta de novembro, na maioria dos anos) e Natal. Some as do seu ramo: volta às aulas, formatura, verão, inverno.

**Não prometa o que não controla:** cura, resultado garantido, ganho de dinheiro. Saúde, estética e advocacia têm regras próprias de propaganda: confira no conselho da sua profissão antes de postar antes e depois.`,
  },
  {
    id: "marketing-por-ramo",
    titulo: "Marketing: estratégia pronta para cada ramo",
    conteudo: `Cada plano tem a oferta que abre a porta, onde achar gente, a mensagem e o número que importa.

### Salão, cabeleireira, manicure e estética

- **Oferta de entrada:** avaliação do fio com plano de cuidado, ou hidratação para quem faz o primeiro corte.
- **Atrair:** antes e depois com a mesma luz, perfil no Google e parceria com loja de roupa e fotógrafa de eventos.
- **Encher horário vazio:** terça e quarta costumam sobrar. Crie um serviço só desses dias, em vez de dar desconto na sexta.
- **Mensagem:** "Abriu um horário amanhã às 15h. Quer aproveitar para a hidratação?"
- **Fazer voltar:** convite no prazo de cada serviço (corte, raiz, unha) e pacote de quatro.
- **Meça:** quantas voltaram em 45 dias e quantos horários ficaram vazios.

### Barbearia

- **Oferta de entrada:** corte com barba pelo preço de um pacote, na primeira visita.
- **Atrair:** vídeo curto de transformação, perfil no Google e parceria com academia.
- **Fazer voltar:** clube mensal com dois ou três cortes. A cobrança que se repete é feita no seu banco.
- **Mensagem:** "Fala, [nome]! Já faz três semanas. Léo tem sábado 10h ou 15h. Fecho qual?"
- **Meça:** quantos marcam de novo antes de sair.

### Clínica e consultório

- **Oferta de entrada:** facilidade, e não preço: horário estendido, primeira consulta com tempo de verdade.
- **Atrair:** conteúdo que tira dúvida simples, perfil no Google e indicação entre profissionais.
- **Cuidado:** siga as regras de propaganda do seu conselho. Nada de promessa de cura nem caso de paciente sem autorização.
- **Fazer voltar:** lembrete de retorno e de exame anual.
- **Meça:** faltas por semana e retornos marcados.

### Loja virtual

- **Oferta de entrada:** kit dos mais vendidos, ou frete que entra a partir de um valor um pouco acima da compra média.
- **Atrair:** vídeo do produto em uso, criador pequeno do seu nicho e anúncio para quem já visitou.
- **Converter:** recuperação de Pix e de carrinho ligada, e tabela de medidas em Conhecimento.
- **Mensagem:** "Seu Pix de R$ [valor] ainda está aberto. Mando de novo?"
- **Fazer voltar:** dica de uso no terceiro dia e reposição quando o produto acaba.
- **Meça:** quantos Pix gerados viram pagos e quanto cada cliente compra por ano.

### Curso, infoproduto e afiliado

- **Oferta de entrada:** aula curta, checklist ou diagnóstico gratuito que já resolve um pedaço.
- **Atrair:** conteúdo que responde uma dúvida por vez e mostra aluno de verdade.
- **Converter:** tirar dúvida de garantia, acesso e "é para mim?" antes de mandar o link.
- **Cuidado:** nada de promessa de ganho. Diga para quem o curso não serve: aumenta a confiança e diminui reembolso.
- **Meça:** compras por conversa e pedidos de reembolso.

### Restaurante, padaria e delivery

- **Oferta de entrada:** combo de almoço de dia fraco, ou um item assinatura que só você tem.
- **Atrair:** foto bem iluminada do prato, perfil no Google e panfleto com QR Code na primeira entrega de cada prédio.
- **Fugir da taxa do aplicativo:** bilhete na embalagem com um mimo para o próximo pedido direto no WhatsApp.
- **Mensagem:** "Hoje tem [prato] até as 14h. Separo um para você?" Mande só para quem pediu para receber.
- **Meça:** pedidos diretos contra pedidos por aplicativo.

### Prestador de serviço

- **Oferta de entrada:** orçamento no mesmo dia, por foto ou vídeo.
- **Atrair:** fotos de obra com o antes e depois, perfil no Google e parceria com loja de material, síndico e imobiliária.
- **Converter:** orçamento com três opções (básica, recomendada e completa) e retorno em dois dias.
- **Mensagem:** "Conseguiu ver o orçamento? Se algum item não couber agora, a gente divide em etapas."
- **Meça:** quantos orçamentos enviados viram aprovados.

### Imobiliária e corretor

- **Oferta de entrada:** lista de três imóveis dentro do que a pessoa pediu, e não o catálogo inteiro.
- **Atrair:** vídeo andando pelo imóvel, guia do bairro e conteúdo sobre documentação.
- **Converter:** qualificar em quatro perguntas e oferecer dois horários de visita.
- **Fazer voltar:** aviso quando entra imóvel do perfil dela. Quem comprou indica: fale com ele a cada seis meses.
- **Meça:** visitas por interessado e propostas por visita.

### Escritório de contabilidade, advocacia e agência

- **Oferta de entrada:** conversa de diagnóstico de 20 minutos com uma lista do que corrigir.
- **Atrair:** conteúdo com prazo e mudança de regra, em linguagem de dono de empresa.
- **Cuidado:** na advocacia, a OAB proíbe captação de cliente. Conteúdo educativo pode; oferta direta, não.
- **Fazer voltar:** resumo do mês em três linhas.
- **Meça:** reuniões marcadas e contratos fechados.

### Academia, escola e mensalidade

- **Oferta de entrada:** aula experimental com horário marcado e nome do professor.
- **Atrair:** rotina real dos alunos, desafio de quatro semanas e convite com acompanhante.
- **Converter:** falar com quem fez a aula no mesmo dia, e não na semana seguinte.
- **Não perder:** sumiu uma semana, recebe um oi de uma pessoa, e não de um robô.
- **Meça:** matrículas por aula experimental e cancelamentos por mês.

### Pet shop e veterinário

- **Oferta de entrada:** primeiro banho com avaliação da pele e do pelo.
- **Atrair:** foto do pet pronto (com autorização), parceria com adestrador e feira de adoção.
- **Fazer voltar:** lembrete de banho, vacina e ração pelo prazo de cada um.
- **Cuidado:** sintoma é com o veterinário. O agente só marca.
- **Meça:** quantos pets voltaram em 30 dias.`,
  },
  {
    id: "marketing-plano-30-dias",
    titulo: "Marketing: plano de 30 dias para qualquer negócio",
    conteudo: `Uma tarefa pequena por dia útil. Não pule a primeira semana.

**Semana 1: arrumar a casa**
1. Escrever as dez perguntas que mais chegam, com a resposta.
2. Subir em **Conhecimento** e testar o agente.
3. Montar o **Funil** com cinco etapas.
4. Completar o perfil no Google e a bio do Instagram.
5. Criar a oferta de entrada em uma frase.

**Semana 2: quem já conhece você**
6. Separar 20 clientes antigos e mandar uma mensagem pessoal, um por um.
7. Pedir avaliação aos cinco mais satisfeitos.
8. Combinar a indicação: o que cada um ganha.
9. Chamar quem pediu preço no último mês e sumiu.
10. Ligar o lembrete de agendamento ou a recuperação de Pix.

**Semana 3: aparecer**
11. Gravar seis vídeos curtos num dia só.
12. Publicar três.
13. Fechar uma parceria com um vizinho.
14. Colocar o QR Code no balcão e na embalagem.
15. Criar um link rastreável para cada lugar.

**Semana 4: acelerar**
16. Ligar um anúncio pequeno, se o atendimento estiver em dia.
17. Ler dez conversas e corrigir o agente.
18. Ver no funil onde as pessoas param e mudar **uma** coisa ali.
19. Publicar os outros três vídeos.
20. Anotar os números e escolher o que repetir.

**Os cinco números do mês:** quantos chamaram, quantos fecharam, quanto venderam em média, quantos voltaram e quanto gastou. Com esses cinco você decide o mês seguinte sem chutar.

Mude uma coisa por vez. Se mudar cinco, não vai saber qual funcionou.`,
  },
];
