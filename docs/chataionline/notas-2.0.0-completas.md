# ChatAI Online 2.0.0 — notas completas

Texto integral gerado dos 171 fragmentos de `.changes/` no corte da 2.0.0. O `CHANGELOG.md` traz a versão resumida, porque a tela de atualização da VPS só recebe os primeiros 30.000 bytes.

## 2.0.0 — 2026-12-02

### ⚠️ Requer atenção

- **Códigos de recuperação da verificação em duas etapas voltam a funcionar, guardados só pelo servidor** Quem já tinha a verificação em duas etapas ligada precisa gerar códigos novos em Configurações › Segurança (a tela mostra o aviso). Trocar o `INTERNAL_SECRET` também invalida os códigos já emitidos.
- **Campanhas e prospecção fria viram módulo opcional, desligado por padrão** Se a sua instalação usa campanhas ou prospecção, ligue a chave "Campanhas e prospecção (disparo para quem não chamou)" em Sistema › Módulos opcionais depois de atualizar. Até lá, nenhuma campanha envia.
- **Instalação e atualização usam as imagens deste fork** Antes de atualizar uma VPS, confira que o workflow **Publicar imagem Docker** deste repositório rodou na `main`, que os três pacotes (`deskcommcrm`, `deskcomm-worker`, `deskcomm-scheduler`) estão como **públicos** no GitHub (pacote novo nasce privado), e que existe uma versão marcada (`v...`). O pré-voo do atualizador recusa a troca enquanto alguma imagem não existir ou for privada.
- **Reações do WhatsApp aparecem na conversa, e o atendente também pode reagir** Quem atualiza pelo `update.sh` não precisa fazer nada: ele aplica o banco (migration 0525) e recria o WhatsApp com o evento de reação ligado. Quem atualiza à mão precisa rodar o `up -d` do compose inteiro (ou recriar o contêiner do WhatsApp) para ele passar a avisar as reações.
- **O tronco SIP da instalação só serve a outras empresas quando o servidor autoriza** Só para instalação com mais de uma empresa que liga pelo tronco do servidor: depois de atualizar, ou cada empresa configura o próprio tronco em Configurações › Telefonia, ou o operador acrescenta `VOIP_TRUNK_COMPARTILHADO=ligado` ao `.env` e reinicia o app. Até lá, a empresa sem tronco próprio não consegue ligar nem cadastrar número no tronco do servidor. Números cadastrados antes da atualização continuam recebendo ligações: confira em Configurações › Telefonia de cada empresa se algum deles é do servidor.

### Adicionado

- **Agenda — convidar pessoas da equipe para o compromisso** O compromisso passa a aceitar **convidados da equipe**, além do responsável e do e-mail digitado à mão. Cada pessoa convidada vê o compromisso na própria agenda do CRM ("minha agenda" agora mostra o que a pessoa atende e aquilo para o que foi chamada) e, quando o Google Agenda está conectado, recebe o convite lá. Tirar alguém da lista desconvida essa pessoa no Google, e quem já aceitou continua com a resposta dada. O convidado **não vira responsável**: carteira, distribuição e métricas continuam no dono do compromisso. Só entram pessoas ativas da própria organização, até 20 por compromisso; quem não é da equipe é recusado com uma frase na tela. Na tela de marcar e remarcar há agora **"Equipe no compromisso"**: ao remarcar, vêm marcados os que já estavam convidados, e quem só troca o horário não mexe na equipe. O card na grade mostra **"Com a equipe: Ana, Bruno"**. O banco ganha a atualização 0561, que o `update.sh` aplica sozinho.

- **Agenda — visão "Quadro" com uma linha por profissional** A agenda ganha a visão **Quadro**, ao lado de Dia, Semana e Mês: uma linha por profissional, o dia na horizontal, cada compromisso na linha de quem atende. Clicar num horário livre da linha abre a marcação já com **aquela pessoa** (horários e agenda dela, não os do dono do tipo). O filtro de pessoas vale aqui também: isolar uma pessoa deixa só a linha dela. Quem só consulta a agenda vê o quadro sem blocos clicáveis. O botão só aparece quando há dois ou mais profissionais com agenda. Nesta fatia o quadro é de marcar e abrir; arrastar para remarcar continua na grade de Dia e Semana.

- **O agente de IA pode responder em áudio (nota de voz), com a voz que você escolher** Agora o agente pode responder falando, em nota de voz no WhatsApp, e não só escrevendo. Vem desligado.

  Para ligar:

  1. Cadastre e valide uma chave do **ElevenLabs** em **Agente de IA › Credenciais**.
  2. Escolha a voz da empresa em **Agente de IA › Provedores** (dá para ouvir uma prévia antes de salvar).
  3. No editor do agente, ligue **"Enviar nota de voz, não só texto"** e escolha quando: sempre, nunca, só quando o cliente mandar áudio (o padrão) ou quando o cliente mandar ou pedir áudio.
  4. Se quiser, cada agente pode ter a **sua própria voz**, no cartão "Voz deste agente"; sem escolha, ele usa a da empresa.

  Respostas com link, endereço ou texto longo continuam saindo escritas, para o cliente não perder o que precisa copiar. O texto que o agente escreveu fica guardado na conversa, então a busca e os relatórios continuam funcionando. O custo da voz entra no mesmo orçamento de IA da empresa.

  Nada a fazer na atualização: o `update.sh` aplica a migration 0520.

- **Agentes de IA não atendem em feriado (opcional), ignoram contatos internos, passam a conversa para outro agente e o Testar vira conversa** - **Não atender em feriado nacional:** nova chave no horário de funcionamento do agente. Ligada, Natal, Tiradentes, Finados e os outros feriados nacionais contam como dia fechado e o agente responde no próximo dia útil. Vem desligada.
  - **Contatos internos:** em Configurações › Tags, a lista "Etiquetas de contato interno". Contato com uma dessas etiquetas (equipe, sócio, família, fornecedor) não vira negócio no funil, não recebe resposta da IA nem follow-up automático. A conversa continua normal no Inbox.
  - **Quem responde PARAR:** além de bloquear o contato, os negócios abertos dele são fechados como perdidos, com o motivo novo "Pediu para não receber mensagens".
  - **Pedido de parar em áudio:** quando a transcrição de um áudio parece um pedido para parar, abre um aviso na Central apontando a conversa. Nada é bloqueado sozinho, porque a transcrição pode errar.
  - **Passar para outro agente:** um agente de IA pode passar a conversa para outro agente da empresa (ex.: do atendimento para o financeiro). O escolhido responde até o fim daquele atendimento.
  - **Testar como conversa:** o botão Testar do agente guarda a conversa: dá para mandar várias mensagens seguidas e ver como a IA lida com objeção, mudança de assunto ou volta ao preço. O painel não mostra mais o nome do modelo de IA.
  - **Follow-up por etapa:** quando o negócio sai da etapa que armou um follow-up, o toque pendente é cancelado.
  - **Espera só em horário comercial:** no passo de espera do follow-up, a opção "Só terminar a espera em horário comercial" (dias e horas, no fuso da empresa). Se a espera vencer de noite ou num dia fechado, o próximo toque sai na abertura seguinte. A resposta do cliente continua cortando a espera a qualquer hora.

  Migrations 0522 e 0523 (aplicadas pelo `update.sh`). Trazido do produto original.

- **Texto de reserva nas variáveis, "usar como exemplo para a IA" e campos do card no resumo da passagem** - **Texto de reserva na variável.** Escreva `{{primeiro_nome|"aluno"}}` e, se o contato não tiver o dado, sai o texto entre aspas em vez de a mensagem ficar com buraco. Vale em automação, follow-up, modelos, respostas rápidas do Inbox e campanha. O nome salvo na agenda do celular continua só da equipe, mesmo com reserva.
  - **Usar como exemplo para a IA.** Cada conversa da lista ganha o botão que marca o atendimento como exemplo para o agente aprender (e o selo "Exemplo para a IA"). Só aparece para atendente para cima.
  - **Resumo da passagem com os campos do card.** No editor do funil, cada campo ganha a opção "Mostrar no resumo da passagem". Ligada, quando a conversa passa para uma pessoa, o valor do campo no card aparece no resumo que ela lê ao assumir. Vem desligada.

- **O sistema pode ser instalado no celular como app, com uma tela que guia a instalação por sistema** Em Configurações › Sua conta › App no celular (também a partir de Notificações), cada pessoa vê o passo a passo para o aparelho que está usando: no iPhone, pelo Compartilhar; no Android, pelo botão Instalar app ou pelo menu do navegador. Quando o endereço do sistema não usa conexão segura (https), a tela diz que aquela instalação não tem app no celular, em vez de oferecer um botão que não funciona. O app instalado usa o nome e o ícone da instalação, inclusive no iPhone, com ícone próprio para o Android recortar sem cortar o desenho. Nada a fazer na atualização.

- **Assinatura do atendente e a tela Configurações › Conversas** Como na Umbler Talk:

  - **Assinatura do atendente.** No campo de mensagem há uma chave nova (ícone de assinatura): ligada, o nome do atendente vai em negrito antes do texto (`*Ana:*` e a mensagem na linha de baixo). O lápis ao lado edita a assinatura (até 75 letras; vazia, usa o nome do perfil). A chave fica lembrada no navegador.
  - **Perfil** ganhou os campos "Assinatura" e "Mensagem de finalização de conversa". A mensagem pessoal vale mais que a da empresa.
  - **Configurações › Conversas** (tela nova, gerente ou administrador):
    - assinatura: o atendente escolhe, sempre ou nunca;
    - o que o botão Fechar faz: o atendente escolhe, só finalizar, sempre mandar uma despedida ou sempre acionar um chatbot de encerramento;
    - mensagem e chatbot padrão sugeridos.
  - A despedida do Fechar segue a mesma regra de assinatura. A mensagem agendada sai assinada só quando a empresa escolhe "sempre".
  - O padrão é "o atendente escolhe" nas duas coisas, então nada muda até alguém ligar.

  Nada a fazer na atualização: não há tabela nova; as escolhas ficam nas configurações da empresa.

- **Atualização segura — voltar em um clique, e volta sozinha se o site cair** Em **Configurações › Atualização do sistema**, quando uma atualização não dá certo, aparecem dois botões: **"Voltar para a versão anterior"**, que devolve o sistema para a versão em que ele estava antes da tentativa, e **"Forçar atualização"**, que refaz a mesma atualização do zero. Nenhum dos dois pede terminal. O comando continua à vista para quem prefere rodar no servidor.

  Além disso, depois de cada atualização o servidor fica de olho no site por duas horas. Se o site não responder em duas verificações seguidas (cerca de 10 minutos), ele volta sozinho para a versão anterior, uma vez só. A tela da atualização avisa quando isso aconteceu e a que horas. Os dados não se perdem: o banco continua no formato novo, que a versão anterior também entende.

  Vale a partir da próxima atualização feita com este instalador.

- **Automações — nova ação "Enviar e-mail"** Em Automações, uma regra pode enviar um e-mail: ao contato (pelo e-mail do cadastro) ou à equipe (dono do negócio, gerentes ou uma pessoa). Assunto e texto aceitam `{{contact.name}}` e `{{lead.title}}`. Quem recusou contato, está bloqueado ou é marcado como "pessoal" / "sempre atendimento humano" não recebe, e contato sem e-mail no cadastro é ignorado. Usa o e-mail já configurado na instalação (SMTP ou Resend); sem ele, a regra apenas registra que o e-mail não está ligado. Nada a fazer na atualização.

- **Cada envio de automação escolhe o que fazer quando o contato tem horário marcado** Até aqui, quem tinha compromisso marcado na agenda tinha TODO envio automático adiado até depois do horário. Agora as ações "Enviar WhatsApp" e "Mensagem escrita pela IA" têm a escolha **"Quando o contato tiver horário marcado"**:

  - **Adiar e enviar depois do horário** (padrão, como era antes);
  - **Enviar mesmo assim** — para pós-atendimento e aniversário, que perdem o sentido se esperarem;
  - **Não enviar** — o pulo fica registrado na Atividade com o motivo.

  Descadastro, janela de envio do número e limite diário continuam valendo nas três. Sem migration. Trazido do produto original.

- **Automações — nova ação "Tirar tag" (do negócio ou do contato)** Ao criar uma regra de automação, agora há a ação **Tirar tag**: ela tira as etiquetas escolhidas do negócio (padrão) ou do contato. "VIP" tira "vip", e tirar uma etiqueta que já saiu não dá erro. A troca é feita no banco numa só operação, então duas regras ao mesmo tempo não apagam a etiqueta uma da outra. Uma migration nova (0548), aplicada pelo `update.sh`.

- **Automação pode rodar no máximo uma vez por contato, ou só depois de N horas** No editor de automação, o quadro novo "Para o mesmo contato":

  - **Rodar no máximo uma vez por contato:** o lead que volta pelo mesmo anúncio não recebe a sequência inteira de novo.
  - **Não repetir para o mesmo contato por N horas** (de 1 a 720): a automação só volta a valer para aquela pessoa depois do intervalo.

  Quando a automação pula alguém por causa disso, a aba Atividade mostra o motivo. A contagem começa a partir desta versão (execuções antigas não sabiam de qual contato eram). Migration 0524, aplicada pelo `update.sh`. Trazido do produto original.

- **Aviso de agendamento no WhatsApp do dono, com resumo do dia às 7h** Nova tela em Configurações › Sua empresa › **Aviso de agendamento**. Ligada, ela manda pelo WhatsApp da própria empresa uma mensagem curta para o número escolhido sempre que um horário é marcado, remarcado ou cancelado: primeiro nome do cliente, serviço, dia e hora no fuso da empresa, quem atende e de onde veio (IA, equipe ou Google Agenda). Às 7h chega o resumo do dia, em ordem de horário e com o total. Das 22h às 7h não sai aviso individual: o que mudou nesse horário aparece no resumo.

  Vem desligado. O padrão é usar o mesmo número do aviso de caso, e dá para escolher outro número. O botão "Enviar teste" manda uma mensagem de verdade. O envio respeita o espaçamento e o limite diário do número, cada mudança é avisada uma vez, e o número que recebe os avisos não pode ser uma conexão da própria empresa.

  Remarcações e cancelamentos feitos pelo Google Agenda num compromisso criado no CRM agora geram os eventos `appointment.rescheduled` e `appointment.cancelled`. Antes eles não geravam evento nenhum, então automações e webhooks que escutam esses eventos passam a disparar também nesse caso.

- **Baixar o histórico da conversa em texto ou PDF** No topo da conversa há um ícone novo, **"Baixar histórico"**, como na Umbler Talk:

  - **Texto (.txt)**: uma linha por mensagem, `[data hora] Nome: texto`.
  - **PDF (.pdf)**: o mesmo conteúdo, pronto para imprimir. No PDF, os emojis ficam de fora; o .txt mantém tudo.

  Detalhes:
  - Entram até 5.000 mensagens (as mais recentes), na hora da empresa.
  - Fotos, áudios e documentos aparecem como "[imagem]", "[áudio]"… com a legenda. Mensagem apagada aparece como "[mensagem apagada]". Notas internas não entram.
  - Só baixa quem pode ver a conversa, e cada download fica registrado na auditoria.

- **Respostas rápidas viajam entre organizações como blueprint** Em Respostas rápidas, quem é gerente ou administrador ganha os botões Exportar
  e Importar. Exportar baixa as respostas compartilhadas num arquivo; Importar
  aplica esse arquivo em outra organização que ainda não tenha nenhuma — a
  importação nunca sobrescreve nem mescla. As respostas chegam como
  compartilhadas, na mesma ordem e sem grupo, numa lista só; imagem e áudio
  ficam de fora, e a tela diz quantos. A resposta que só tem áudio não entra, e o
  resultado da importação conta quantas ficaram de fora. O arquivo leva até 200
  respostas: acima disso a exportação avisa o limite em vez de gerar um arquivo
  que a importação recusaria. Dois envios simultâneos do mesmo arquivo não
  duplicam nada. Nada muda na VPS — chega pela atualização normal.

- **Botão Ajuda com chat de suporte que conhece o CRM** Todo o CRM ganha um botão "Ajuda" no topo. Ele mostra o WhatsApp e o e-mail de suporte da instalação e, quando a chave do assistente está configurada, um chat que responde dúvidas de uso, ajuda a escrever o prompt do agente e a montar chatbots, e aceita print da tela. O assistente conhece as telas, os planos e o plano de quem pergunta, porque tudo isso vem do próprio código. Cada empresa pode mandar 50 mensagens a cada 24 horas. Configure em Admin › Configuração › Ajuda e suporte (`AJUDA_ANTHROPIC_API_KEY`, `SUPPORT_EMAIL`, `SUPPORT_WHATSAPP`); sem a chave, o botão mostra só os contatos. As perguntas aparecem em Admin › Perguntas da ajuda e são apagadas depois de 90 dias.

- **Chat da equipe — conversa interna sem sair do CRM** Como o "Chat interno" da Umbler Talk, o topo da tela ganhou o botão **Chat da equipe** (ao lado do sino):

  - a sala **Geral**, com todo mundo da empresa, e uma **conversa direta** com cada pessoa;
  - a conversa direta só as duas pessoas veem — nem o administrador lê;
  - as mensagens chegam na hora, e o número no botão do topo mostra quantas você ainda não leu;
  - quem recebe uma mensagem direta é avisado no celular (sem o texto da mensagem), se tiver ligado os avisos;
  - nada daqui vai ao cliente.

  Nada a fazer na atualização: o `update.sh` cria as tabelas novas (migration 0515).

- **Chat no site — um balão de conversa para colar no seu site** Como o "Chat no site" da Umbler Talk: em **Conexões › Chat no site** você cria um chat, copia **uma linha de código** e cola no seu site. Aparece um balão no canto da página; o visitante escreve ali e a conversa chega na **Inbox** como qualquer outra (rodízio, etiquetas, funil, agente de IA). A sua resposta aparece no balão.

  - Você escolhe o título, a mensagem de boas-vindas e a cor, e pode pedir o nome do visitante antes da primeira mensagem.
  - Pode limitar os **sites que mostram o chat** (em branco, qualquer site com o código mostra).
  - A **IA começa pausada** nesse canal, como nos outros: libere em "Configurar acesso da IA", no cartão do chat.
  - Só texto por enquanto: imagem, áudio e arquivo ainda não aparecem no balão.
  - O visitante é reconhecido pelo próprio navegador: se ele limpar os dados ou trocar de aparelho, começa uma conversa nova.

  Nada a fazer na atualização: o `update.sh` aplica a migration 0518. O balão é servido pelo endereço público do seu CRM (`/webchat/v1.js`).

- **Chatbot Builder — fluxos de atendimento no WhatsApp, sem IA e sem custo de token** Novo módulo "Chatbots" no menu de IA, com editor visual no modelo da Umbler Talk: quadro com o botão "+" (menu de passos com busca, grupos, clique ou arraste), desfazer/refazer, "Alterações não salvas" e salvar (Ctrl+S). Passos da primeira fase: Iniciar por um canal (toda conversa nova ou por palavra-chave, num número ou em todos), Horários, Dias da semana, Mensagem contém, Enviar mensagem, Pedir para escolher (menu numerado, com tentativas e saída para resposta inválida), Pedir para digitar (guarda a resposta e permite usar {{variavel}}), Transferir para a equipe, Transferir para atendente, Editar etiquetas, Finalizar conversa e Bloco de notas. Com o fluxo ligado, ele responde no WhatsApp antes da IA, pelo mesmo envio das automações (janela de horário do número, espaçamento anti-bloqueio, guardas do contato); conversa com atendente humano não é tocada. O chatbot não usa IA em ponto nenhum. Ligar um fluxo desliga os outros da empresa, e o servidor recusa ligar um fluxo incompleto dizendo o que falta. Schema: migration 0489 (`chatbot_flows.grafo`, estado do motor em `chatbot_sessions`).

- **Chatbot — Definir condição, Multi-condicional, Campo do contato e Criar uma nota** Quatro passos novos no editor de chatbot, no modelo da Umbler Talk. "Definir condição" segue por um caminho ou outro conforme uma regra: a etiqueta do contato (tem / não tem), uma resposta guardada em "Pedir para digitar", um campo do contato (nome, e-mail, aniversário ou campo personalizado) ou a última mensagem — é igual, diferente, contém, preenchido ou vazio, sem diferença de maiúsculas e acentos. "Multi-condicional" tem até 8 regras, uma saída para cada (vale a primeira que bater) e a saída "Nenhuma regra". "Campo do contato" grava no contato o que o fluxo coletou, pelo mesmo caminho da ficha (auditoria antes/depois, contato anonimizado recusado); e-mail sem formato ou data que não existe não grava nada e seguem pela saída "Valor inválido", para o fluxo pedir de novo. "Criar uma nota" deixa uma nota interna na conversa, visível só para a equipe. As condições enxergam o que o próprio fluxo acabou de gravar no mesmo turno. Corrigido também: as etiquetas postas pelo chatbot passam a ser gravadas em minúsculas, como no resto do CRM, e casam com o filtro de etiqueta da tela. Sem mudança de banco.

- **Editor de chatbot — ideias de bot, organizar blocos, ajuda de cada passo e linhas com seta** O editor de chatbot fica com a barra e os atalhos do editor da Umbler Talk:

  - **Ver ideias de bot** (lâmpada): seis fluxos prontos (menu de atendimento, fora do horário, coletar dados, pesquisa de satisfação, agendar horário, triagem com o agente de IA) que entram no quadro já ligados. Ideia que usa passo do chatbot avançado aparece trancada no Essencial.
  - **Organizar blocos automaticamente**: arruma o desenho em camadas, de cima para baixo, na ordem em que o fluxo anda; laços (voltar ao menu) não empurram o fluxo, e notas ficam numa coluna à direita.
  - **Ajuda de cada passo**: o "?" da mini-barra abre ao lado a explicação do passo (quando usar, o que acontece, cuidados) e as variáveis que ele guarda, com os nomes escolhidos no fluxo. Os 46 passos têm texto, em português e espanhol.
  - **Mini-barra do passo selecionado**: Ajuda, Copiar Id, Duplicar bloco (Ctrl+O ou Ctrl+P) e Excluir.
  - **Linhas** contínuas e curvas, com seta no passo seguinte (antes eram tracejadas e animadas).
  - **Atalhos com dica**: Tab abre os passos; Ctrl+Z, Ctrl+Y e Ctrl+S aparecem na dica de cada botão.

- **Chatbot — estatística de cada bloco, com CSV** No editor do chatbot, cada bloco ganhou o quadro **"Estatística"**, como na Umbler Talk:

  - quantas vezes o bloco foi concluído nos últimos 7, 30 ou 90 dias;
  - quantas vezes e que porcentagem saiu por cada saída (por exemplo, "1. Comprar · 55%");
  - **"Baixar CSV do fluxo"**, com todos os blocos, para abrir numa planilha.

  Só guarda contagens, sem dado de contato. A contagem começa a partir desta versão.

  Nada a fazer na atualização: o `update.sh` cria a tabela nova (migration 0512).

- **Chatbot — etiquetas da conversa e a condição "Campo do contato"** Dois blocos do chatbot ficam como os da Umbler Talk:

  - **Editar etiquetas** passa a perguntar **onde mexer**: nas etiquetas do contato (seguem com ele em todas as conversas, como antes) ou nas da **conversa** (só deste atendimento, as mesmas de "Tags da conversa" na tela de Conversas). Fluxos que já existiam continuam mexendo no contato. A conversa guarda até 20 etiquetas; o que passar disso não entra, e a mudança fica na auditoria.
  - **Campo do contato** ganha um card próprio em **Condição**: olha nome, e-mail, aniversário ou um campo personalizado e segue por "Regra atendida" ou "Regra não atendida" (por exemplo, só pedir o e-mail a quem ainda não tem). Faz parte do chatbot avançado (Impulso e Escala), como o "Definir condição".

  A condição **Etiquetas** (e a regra de etiqueta do "Definir condição") passa a olhar as etiquetas do contato **e** as da conversa, como o filtro da tela de Conversas. Um fluxo que perguntava por uma etiqueta que só a conversa tinha seguia por "Não tem" e agora segue por "Tem".

  Nada a fazer na atualização.

- **Chatbot — passo "Iniciar follow-up" com os follow-ups do CRM** O editor de chatbot ganhou o passo "Iniciar follow-up": escolha qualquer follow-up publicado do CRM (os mesmos que o agente de IA arma) e o contato entra nele naquele ponto do fluxo — por exemplo, depois de mandar o link do checkout, um follow-up que volta a chamar quem não comprou. A inscrição passa pelo mesmo caminho da tela e das automações: só follow-up publicado, o agente que arma é escolhido pela mesma regra, e o contato que já está num follow-up ativo fica nele. A conversa ganha uma nota interna dizendo em qual follow-up o contato entrou (ou por que não entrou). Roteiros de atendimento ficam de fora, porque começam na conversa. Sem mudança de banco.

- **Chatbot — "Iniciar por automação" e a ação de automação "Iniciar chatbot"** Um fluxo de chatbot pode começar por automação, além de por mensagem: o passo de início "Iniciar por automação" e a ação "Iniciar chatbot" nas regras de Automações (escolha o chatbot e o número que vai falar). Serve para venda: quando o negócio muda para a etapa "Pago", ou ganha a etiqueta de carrinho abandonado, o comprador recebe o fluxo no WhatsApp — e os campos do negócio chegam como variáveis ({{produto}}, {{link_checkout}}, {{valor}}, {{negocio}}). O envio é proativo: passa pela janela do número, pelo limite diário, pela agenda e pelas guardas de contato, como "Enviar mensagem no WhatsApp". Quem estava parado em outro fluxo sai dele e entra no novo. Vários fluxos podem ficar ligados ao mesmo tempo: só um responde a mensagens ("Iniciar por um canal"); os de automação ficam ligados juntos. Sem mudança de banco.

- **Chatbot — Enviar mídia, Agendar horário, Negócio no funil, Acionar outro fluxo, mensagem de espera e Testar** Quatro passos novos no editor de chatbot e duas melhorias, todos sem IA e sem mudança de banco:

  - **Enviar mídia**: foto, vídeo, áudio ou documento (até 16 MB) com legenda. O arquivo é subido pela tela para o Storage da organização e, no envio, copiado para a pasta da conversa — a conversa mostra o arquivo e a LGPD o apaga junto com ela. O envio só aceita arquivo que a própria organização subiu.
  - **Agendar horário**: oferece os próximos horários livres de um tipo de atendimento da Agenda (os mesmos que a tela da Agenda e o agente de IA veem: jornada, folgas, compromissos e agenda do Google), numerados; o contato responde com o número e o compromisso é marcado pelo mesmo caminho da Agenda, com chave de idempotência. Saídas "Marcou", "Sem horário livre" e "Não escolheu". Horário pego na última hora oferece a lista de novo; atendimento que a equipe aprova diz que o horário foi reservado, não confirmado. `{{horario}}` fica disponível nas mensagens seguintes.
  - **Negócio no funil**: cria o negócio do contato numa etapa, ou move o que ele já tem — pela mesma regra da automação "Criar ou mover negócio" (que saiu para `lib/leads/levar-ao-funil.ts`): nunca dois negócios abertos para o mesmo contato.
  - **Acionar outro fluxo**: encerra o fluxo e começa outro (ou volta ao início deste, para "voltar ao menu"), levando as respostas guardadas. No máximo 3 saltos por mensagem.
  - **Mensagem de espera** nos passos de transferir (o "fluxo de espera" da Umbler): se ninguém da equipe responder em X minutos, o chatbot manda uma mensagem ao contato, até 3 vezes. Para assim que uma pessoa responde (pelo CRM ou pelo celular) ou a conversa fecha.
  - **Testar**: botão no editor que abre um chat de mentira ao lado do desenho e roda o mesmo motor do WhatsApp com o desenho da tela, mesmo sem salvar — nada é enviado nem gravado. WebHook, horários da Agenda e outro fluxo são imitados, e a tela avisa.

- **Chatbot — opções extras nos blocos, como na Umbler** Opções que a Umbler Talk tem dentro dos blocos do chatbot:

  - **Aguardar até:** botões "Só dia útil" (segunda a sexta, pulando feriados nacionais) e "Próximo dia, qualquer um", e a opção "Pular feriados nacionais".
  - **Enviar mensagem:** "Botão de link" (texto e endereço; aceita variável). No WhatsApp por QR code vai como texto embaixo da mensagem ("Rastrear: https://…"). O fluxo não liga com endereço que não comece com https://.
  - **Iniciar manualmente:**
    - "Não listado": o chatbot some do botão do robô na conversa, mas continua no Fechar, no Agendar e nas automações;
    - "Perguntar ao atendente ao iniciar": até 5 perguntas; o atendente responde numa janela antes de começar, e cada resposta vira uma variável do fluxo.

  Fluxos que já existiam continuam iguais.

- **Chatbot — condições da conversa, Distribuir fluxo, Bloquear e Excluir contato, Iniciar manualmente** O editor de chatbot ganha os blocos da Umbler que faltavam, sem IA e sem mudança de banco:

  - **Condições**: "Distribuir fluxo" (teste A/B por peso), "O contato está ativo?" (mensagem nas últimas N horas — a janela de 24h do WhatsApp), "Etiquetas" (tem alguma ou todas), "Primeira conversa?", "Canal da conversa" (qual número), "Atendente da conversa", "Presença do atendente" (alguém disponível agora, pela mesma regra da Distribuição de atendimento), "Bot paralelo em execução" (agente de IA ou outro chatbot na conversa) e "Status da conversa" (o contato está esperando resposta). O executor lê esses fatos uma vez por turno e só quando o desenho tem um desses passos.
  - **Bloquear contato**: a mensagem (opcional) sai antes, depois o contato é bloqueado como quem pediu para sair — nem chatbot, nem IA, nem campanha escrevem mais — e a conversa é finalizada. Audita `contact.blocked`.
  - **Excluir contato**: respeitando a LGPD, o chatbot não apaga nada; abre o pedido de exclusão dos dados (um por contato), avisa a equipe na Central e deixa nota na conversa. Um admin aprova em Configurações › LGPD.
  - **Iniciar manualmente**: novo início de fluxo; na Inbox, o botão do robô no topo da conversa lista os chatbots ligados com esse início (só aparece se houver algum). O chatbot responde até o fluxo terminar mesmo com a conversa no nome do atendente. Rota `POST /api/v1/conversations/[id]/chatbot` (agent+), auditada como `chatbot_flow.started_manually`.
  - **Testar**: o painel ganha "Situação do teste" para escolher as respostas dessas condições (primeira conversa, equipe disponível, outro bot, número, atendente).

- **Chatbot — rascunho e versões, uma passagem por atendimento, WebHook completo** O construtor de chatbot ganha rascunho e versões publicadas, como nas ferramentas do mercado: num fluxo ligado, salvar (inclusive o salvamento automático) guarda um rascunho e nada muda para os clientes até você clicar em **Publicar**, que confere o desenho antes. Cada publicação fica guardada em **Versões**, de onde dá para restaurar uma versão anterior; e duas abas (ou duas pessoas) salvando o mesmo fluxo não passam mais uma por cima da outra — quem chega depois é avisado para recarregar. O chatbot passa a rodar uma vez por atendimento: depois de entregar a conversa à equipe, a um setor, a um atendente ou ao agente de IA, ele não volta a entrar no mesmo atendimento (antes, se ninguém respondesse em 6 horas, o menu voltava no meio do atendimento); volta quando o atendimento é finalizado e o contato escreve de novo, e a palavra-chave recomeça na hora. O passo **Transferir p/ agentes de IA** deixa escolher qual agente continua a conversa. **Pedir para escolher** pode guardar a opção escolhida numa variável. O **WebHook** aceita PUT, PATCH e DELETE, cabeçalhos próprios e um corpo JSON montado com variáveis (o valor vai escapado, sem mudar o formato); o segredo e a autorização do passo ficam presos ao fluxo e ao passo onde foram digitados — um segredo gravado antes desta versão precisa ser digitado de novo uma vez, e a conversa ganha nota avisando quando isso acontecer. Configuração acima do limite (uma opção longa demais, mais de 20 palavras-chave) deixa de virar o padrão em silêncio: o excesso é cortado, o painel avisa e o fluxo não liga até ser corrigido. Com dois inícios no mesmo número, a palavra-chave vence o "toda conversa nova". Uma pergunta cujo prazo foi tirado com contatos esperando continua esperando a resposta, em vez de encerrar a conversa calada. Organização suspensa pela plataforma tem a IA, o chatbot e as automações parados (as mensagens que chegam continuam gravadas). No follow-up, fluxo fora do formato "só pelo chatbot" (espera escolhida pela IA, mensagem escrita pela IA, gatilho automático) passa a exigir o Follow-up automático do plano também enquanto roda, não só ao publicar.

- **Chatbot — Aguardar intervalo, Aguardar até, Pedir para avaliar, Pedir feedback escrito e Notificar atendente** Mais cinco passos no editor de chatbot, no modelo da Umbler Talk. "Aguardar intervalo" (segundos a dias, até 30 dias) e "Aguardar até" (um horário, em dias escolhidos, no fuso da empresa) param o fluxo no relógio e seguem sozinhos na hora marcada; o passo diz o que fazer se o contato escrever antes — seguir na hora ou continuar esperando. A retomada é um comando agendado no barramento de eventos, drenado pelo mesmo worker do atendimento (sem cron novo), e nunca anda duas vezes. "Pedir para avaliar" pede uma nota de 1 a 5 ou de 0 a 10 (aceita "5", "nota 4", estrelas), guarda em {{avaliacao}}, registra na conversa como nota interna e entra na média dos últimos 30 dias mostrada no cartão do fluxo na lista de chatbots. "Pedir feedback escrito" guarda o comentário em {{feedback}} e o põe na conversa. "Notificar atendente" abre um aviso na Central de avisos, com som e notificação para a equipe, levando à conversa — o título do aviso traz só o texto de quem montou o fluxo, nunca a resposta do contato. As regras de condição ganharam "é maior ou igual a" e "é menor ou igual a", para separar nota boa de ruim. Schema: migration 0491 (`chatbot_sessions.retomar_em`/`retomada_token`, tabela `chatbot_avaliacoes`, aviso `chatbot_aviso`).

- **Chatbot — quem fechou, agenda avançada, caminho se falhar, fluxo em paralelo e chave do WebHook em outro cabeçalho** Cinco coisas que a Umbler Talk tem e faltavam no editor de chatbot:

  - **Finalizar conversa** escolhe quem aparece como quem fechou: o chatbot ou o atendente responsável.
  - **Aguardar até** aceita uma **agenda avançada** (dia do mês, mês, vários horários), com exemplos prontos e a leitura em português.
  - **Enviar mensagem** e **Transferir para a equipe** ganharam a opção **"Seguir outro caminho se falhar"**: o passo ganha uma saída a mais para quando a mensagem não sai ou o setor não existe.
  - **Acionar outro fluxo** pode **abrir em paralelo**: o outro fluxo começa e este continua.
  - No passo **WebHook**, a chave da API agora pode ir no cabeçalho que a API pedir (Authorization, access_token ou x-api-token), e os dados do contato entram como `{{contato_nome}}`, `{{contato_telefone}}` e `{{contato_email}}`.

  Nada a fazer na atualização. Os fluxos que já existem continuam iguais: tudo isso vem desligado.

- **Chatbot — mais modos de transferir e Notificar com escolha de quem avisar** Como na Umbler Talk:

  - **Transferir p/ atendente** ganhou três modos:
    - "Quem atendeu esta conversa antes": o último atendente desta mesma conversa;
    - "O atendente de uma variável": id ou e-mail de alguém da equipe, guardado antes no fluxo (por exemplo, por um WebHook);
    - "Remover o atendente da conversa": a conversa fica sem dono e o fluxo segue para o próximo passo.

    Se ninguém puder receber, a conversa vai para a fila da equipe, com uma nota explicando o porquê, como nos outros modos.
  - **Transferir para a equipe** ganhou "O setor em que a conversa já estava" (o setor do atendimento anterior).
  - **Notificar atendente** pode avisar só os atendentes escolhidos, com a opção "Somente se estiver disponível":
    - o aviso vai ao celular de cada um e fica como nota na conversa;
    - se ninguém puder ser avisado, vai para a Central de avisos, como antes.

- **Chatbot — Valor, Enviar formulário, Enviar template, Transferir p/ agentes de IA e Fluxo de espera** O editor de chatbot ganha mais cinco blocos da Umbler, sem mudança de banco:

  - **Valor** (condição): compara uma resposta guardada, um campo do contato ou a última mensagem com um valor que aceita `{{variavel}}`. Texto ignora maiúsculas e acentos; maior/menor vale entre números ou datas.
  - **Enviar formulário**: várias perguntas em sequência, uma por mensagem, com a resposta conferida pelo tipo (texto, e-mail, número, data, telefone) e, se pedido, gravada no nome, e-mail ou aniversário do contato. Funciona em qualquer número (não é o WhatsApp Flows da API oficial).
  - **Enviar template**: manda um modelo aprovado pela Meta, sem variáveis — a mesma lista e a mesma regra do follow-up. Em número por QR Code segue por "Não enviado" e deixa nota com o motivo.
  - **Transferir p/ agentes de IA**: devolve a conversa ao atendimento automático pela mesma função do botão "Devolver ao agente" da Inbox, e o agente responde a mensagem que acabou de chegar. Sem agente publicado no número (mesma régua do portão do worker), segue por "Sem agente de IA". O chatbot continua sem custo de IA.
  - **Fluxo de espera**: desliga as mensagens de espera programadas pelas transferências da conversa, ou as liga de novo se ainda faltarem vezes.

  Valor, Enviar formulário e Fluxo de espera são do chatbot avançado (Impulso em diante); os outros dois, de todos os planos.

- **Chatbot — modos de transferência, formato da resposta, prazo, link de pagamento, botões e biblioteca de mídia** O editor de chatbot ganha o que a Umbler documenta e o nosso ainda não tinha, sem mudança de banco:

  - **Transferir p/ atendente** com quatro modos: um atendente fixo, rodízio, quem tem menos conversas abertas, ou quem atendeu o contato antes. Rodízio e menos conversas só entregam a quem está disponível; sem ninguém para receber, a conversa vai para a fila da equipe com nota explicando.
  - **Pedir para digitar** confere o formato da resposta (e-mail, telefone, CPF, CNPJ com dígito verificador, número, data), pede de novo e segue por "Não respondeu certo" depois das tentativas. Pode usar a mensagem que o contato acabou de mandar, sem fazer a pergunta. O Enviar formulário também aceita CPF e CNPJ.
  - **Prazo de resposta** nas perguntas, no Enviar formulário (vale para cada pergunta) e no Agendar/Reagendar horário (conta a partir da lista de horários): "Se o contato não responder" em até 7 dias, com a saída "Não respondeu a tempo", no mesmo relógio persistente do Aguardar.
  - **Enviar link de pagamento**: o que é, valor, link (aceita `{{link_checkout}}`) e Pix copia e cola numa mensagem só dele. Não gera cobrança nem confere pagamento.
  - **Botões e lista** no Pedir para escolher e no Agendar horário quando o número é da API oficial da Meta (até 3 opções curtas viram botões; até 10, lista). Em número por QR Code as opções seguem numeradas, porque o WhatsApp não mostra botão ali.
  - **Etiqueta de origem** no Iniciar por um canal: frase da primeira mensagem vira etiqueta do contato.
  - **Hotmart** no aviso de venda (webhook de compras 2.0.0, autenticado pelo `X-HOTMART-HOTTOK`), ao lado de Kiwify e Cakto: compra aprovada, Pix ou boleto gerado, cancelada, reembolso, chargeback e o evento novo **pagamento expirado**. O Pix copia e cola da compra pendente chega como `{{pix_copia_e_cola}}`.
  - **Modelo pronto "Recuperar Pix ou carrinho"** nas ideias de bot: espera 15 minutos, manda o link e o Pix, pergunta se conseguiu e separa quem pagou, quem teve problema e quem desistiu. Liga numa automação "Iniciar chatbot".
  - **Seis cards novos**: Enviar produto (lido no Catálogo na hora, com foto e preço atuais), Enviar localização (endereço com link do mapa), Enviar contato (cartão), condição Etapa do funil, Reagendar horário e Cancelar agendamento (os dois pelo mesmo caminho da Agenda da tela).
  - **Modelos prontos**: agora são 19, entre eles qualificação comercial, apresentação de produtos, confirmação de agendamento, reagendamento, pós-venda e recuperação de oportunidade parada.
  - **Copiar e colar passos** (Ctrl+C / Ctrl+V), inclusive de um fluxo para outro, e **salvar automático** com o fluxo desligado. Com o fluxo ligado, as mudanças só valem quando você salva.
  - **Feriados no Horários**: os feriados nacionais (a Sexta-feira Santa é calculada a cada ano), Carnaval e Corpus Christi se você quiser, e os dias em que a empresa fecha (25/12 vale todo ano; 24/12/2026, só aquele dia) contam como fora do horário o dia inteiro.
  - **Hora** como formato no Pedir para digitar e no Enviar formulário: aceita 14, 14h, 14h30 ou "às 14:30" e guarda em hh:mm.
  - **Links conferidos** no Enviar mensagem e no link de pagamento: endereço que não abre página (javascript:, data:) ou incompleto impede de ligar o fluxo; link com http:// mostra um aviso para trocar por https://.
  - **Aguardar até numa data**: um dia que você escolhe ou a data que o contato respondeu (ou o horário marcado pelo Agendar horário), no próprio dia ou alguns dias antes ou depois — "1 dia antes, às 9h" é o lembrete da véspera. Data passada, vazia ou fora do formato segue por "Sem data válida".
  - **Follow-up pelo chatbot em todos os planos**: a seção Follow-ups no fim da lista de passos traz o card Iniciar follow-up e um atalho para cada follow-up. No plano Essencial, a tela de Follow-ups abre com um aviso e o follow-up funciona só pelo chatbot: começa à mão e usa mensagem de texto ou modelo, espera de tempo fixo e tarefa. O agente de IA, as automações, os gatilhos automáticos e os modelos prontos continuam do Impulso.
  - **Iniciar follow-up** lista todos os follow-ups da empresa: os publicados para escolher, e os em rascunho ou desligados apagados, com o motivo. Se o follow-up escolhido não puder receber o contato (não publicado, ou o contato já está em outro), a conversa ganha uma nota dizendo isso.
  - **Guardar em variável**, card novo: guarda um texto fixo ou montado com outras {{variaveis}} para usar depois na mensagem, no Valor ou no WebHook.
  - **Enviar oferta**, card novo: a promoção vai com a linha "Válida até" (ou com {{validade}} onde você escrever); depois da data, nada é enviado e o fluxo segue por "Oferta vencida".
  - **Biblioteca de mídia** no Enviar mídia: reusar um arquivo que outro chatbot da empresa já manda, e ouvir o áudio antes de salvar.

  Fluxos salvos antes continuam iguais.

- **Chatbot — passo WebHook (chamar um sistema de fora e usar a resposta no fluxo)** Novo grupo "Integrações" no editor de chatbot, com o passo "WebHook": no meio da conversa, o chatbot chama um endereço (n8n, Make, o sistema da loja) por GET ou POST e guarda partes da resposta em variáveis — por exemplo `pedido.status` vira `{{status}}` na mensagem seguinte, e o código HTTP fica em `{{webhook_status}}`. A URL aceita as respostas do contato (`https://sualoja.example.com/pedidos/{{pedido}}`). Saídas "Deu certo" e "Falhou" (erro, mais de 8 segundos, endereço recusado). As mesmas guardas dos webhooks das automações: endereço interno da VPS é recusado antes e depois de resolver o nome, redirect não é seguido, assinatura `X-Webhook-Signature` com segredo opcional e cabeçalho `Authorization` opcional — os dois guardados cifrados no desenho do fluxo, nunca em texto. No máximo 3 chamadas por mensagem. Contrato em `docs/integracao/webhooks-de-saida.md`. Sem mudança de banco.

- **Cold Call (fila de ligações), agente de voz mais esperto e automação de ligação não atendida** Trazido do produto original e ajustado a esta instalação:

  - **Cold Call:** uma tela com a fila de leads para ligar, um por vez, com o roteiro do lado. O vendedor marca o resultado ("Não atendeu", "Caixa postal", "Follow-up", "Pediu reunião", "Sem interesse", "Número errado") e o lead anda no funil sozinho; quem não atendeu volta para a fila. Liga pelo canal de voz do CRM ou, sem ele, pelo discador do celular. Quem pediu "PARAR" não recebe ligação. **Vem desligado:** quem administra o servidor liga em **Administração › Sistema › Cold Call**.
  - **Agente de voz nas ligações recebidas:** agora ele cumprimenta quem liga assim que atende, recusa na hora o contato bloqueado, e a ligação que cai antes de atender não fica mais "tocando" na tela. O tempo que ele espera antes de responder pode ser ajustado pela variável `VOICE_VAD_EAGERNESS` no `.env` (`low`, o padrão; `auto`; `high` responde mais rápido). O tempo das ligações do agente passa a aparecer em **Uso de IA**.
  - **Automação "Quando uma ligação recebida não for atendida":** para quem usa telefone (SIP), por exemplo para mandar um WhatsApp dizendo que viu a ligação.
  - **Pessoas relacionadas no negócio:** dá para ligar outros números do mesmo cliente ao negócio, e o negócio mostra as conversas e ligações de todos eles.

  Nada a fazer na atualização.

- **Automações ganham condições novas** Na parte "SE" de uma automação agora dá para escolher também "não contém", "maior que", "menor que", "está preenchido" e "está vazio". Serve, por exemplo, para disparar só quando o valor do negócio passa de um número, ou quando o contato ainda não tem e-mail. As regras antigas continuam iguais.

- **Duas marcas na ficha do contato — "Contato pessoal" e "Sempre atendimento humano"** Na ficha do contato há agora duas chaves, que só gerente ou dono pode mudar:

  - **Contato pessoal**: para quem usa o mesmo WhatsApp do negócio na vida pessoal (mãe, amigo, sócio). Nada automático sai para esse contato: a IA não responde, a prospecção não aborda e as campanhas não enviam (quem estava numa campanha ainda não enviada sai dela).
  - **Sempre atendimento humano**: a IA nunca responde esse contato, e nem o botão "devolver para a IA" nem o prazo automático de devolução a trazem de volta. Só desmarcando na ficha.

  Diferente do produto original, a marca "pessoal" não esconde a ficha das listas: ela só veta o que é automático.

- **Contatos — marque vários na lista e exporte só eles em CSV ou vCard** Na lista de Contatos, quem é gerente vê uma caixinha em cada linha e outra no
  cabeçalho (marca todos os da tela). Ao marcar, aparece a barra "N marcados" com
  **Exportar marcados em CSV**, **Exportar marcados em vCard** e **Limpar marcação**.
  O arquivo traz só os contatos marcados, até 100 por vez.

- **Contatos — telefone digitado do jeito brasileiro vira +55 sozinho** Numa empresa do Brasil, o telefone do contato pode ser digitado como `(42) 99873-7374`, `42 99873-7374` ou `42998737374` (também colado com 55 sem o `+`). O sistema grava `+5542998737374`. DDD errado e número curto continuam recusados com uma frase que ensina o formato.

- **Ocultar conversa e o bloco "Visibilidade da conversa" do chatbot** Uma conversa pode ser **ocultada** sem ser fechada, como na Umbler Talk: ela sai das abas da tela de Conversas (e da contagem delas) e aparece no novo filtro **Ocultas**, ao lado de "Não lidos" e "Grupos". Nada é apagado: histórico, responsável e funil continuam iguais.

  - No topo da conversa, o **olho** oferece: mostrar na caixa de entrada, ocultar, ou ocultar **até a próxima mensagem do contato** — nesse caso a conversa volta sozinha quando o cliente escrever.
  - O chatbot ganha o bloco **Visibilidade da conversa** (Visível, Oculta, Oculta até a próxima mensagem do contato), no chatbot avançado (Impulso e Escala). Por exemplo: depois de resolver o pedido, o fluxo tira a conversa da frente da equipe sem finalizá-la.
  - Toda mudança fica na auditoria (`conversation.visibility_changed`).

  A API `GET /api/v1/conversations` passa a esconder as ocultas por padrão, como a tela; `?ocultas=so` lista só elas e `?ocultas=incluir` lista todas. As ferramentas do MCP continuam vendo a lista inteira.

  Nada a fazer na atualização: o `update.sh` cria a coluna nova.

- **Conversa privada — cadeado na Inbox e passo "Privar ou liberar" no chatbot** Uma conversa pode ficar **privada**: só o atendente responsável, gerentes, administradores e o super-admin a veem — mesmo quando a empresa deixa todo atendente ver tudo. Os outros atendentes deixam de ver a conversa, as mensagens e as notas dela, e a notificação de mensagem nova vai só para o responsável.

  - **Inbox**: cadeado no topo da conversa, para o responsável e para os gestores. Privar exige que a conversa tenha responsável. Rota `POST /api/v1/conversations/[id]/privacy` (agent+; atendente só na conversa dele), auditada como `conversation.privacy_changed`.
  - **Chatbot**: passo "Privar ou liberar" (chatbot avançado), com nota na conversa e auditoria.
  - **Banco** (migration 0495, no baseline): `conversations.is_private` e a regra de visibilidade com privacidade aplicada à leitura de conversas e às três funções que a chamam por fora da RLS. Atualização automática pelo `update.sh`, sem passo manual.

- **Conversa sem resposta volta para a fila** Em Configurações › Atendimento há uma opção nova: se a conversa está com um atendente e o cliente fica esperando além do tempo escolhido (de 5 minutos a 24 horas), ela volta para a fila e é distribuída de novo. Vem desligada; quem não ligar não vê mudança.

- **O atendente pode ver as conversas do próprio setor** Em **Configurações › Atendimento**, quem vê o quê ganhou uma quarta opção: **"Os seus e os do seu setor"**. Com ela, o atendente vê as próprias conversas e as que estão no setor dele (Configurações › Setores), inclusive as que estão com um colega do mesmo setor — bom para cobrir férias e ausências. As conversas dos outros setores continuam fora do alcance dele, e conversa privada continua só de quem já podia ver.

  Gerente e administrador continuam vendo tudo. Exige a atualização 0543 do banco, que o `update.sh` já aplica.

- **Venda devolvida ao pixel do TikTok, do Pinterest e do Taboola** Em **Configurações › Conversões**, a nova seção **TikTok, Pinterest e Taboola** conecta cada plataforma: no TikTok, o código do pixel e o token da Events API; no Pinterest, o ID da conta de anúncios e o token da API de conversões; no Taboola, só o nome do evento de conversão (o Taboola não usa token). Quando um negócio de quem chegou por anúncio dessas plataformas é ganho, a venda volta como compra (TikTok `CompletePayment`, Pinterest `checkout`, postback S2S do Taboola), com o valor e a mesma proteção contra venda contada duas vezes da Meta e do Google. O código de teste do TikTok e do Pinterest marca os envios como teste.

  Para a venda voltar, a pessoa precisa chegar pelo **link rastreável** com o link pronto da plataforma: o link agora guarda o código de clique que cada uma põe no endereço (`ttclid`, `epik`, `tblci`) e marca o contato com a plataforma. No Pinterest, o sistema guarda também o IP e o navegador do clique, porque a API dele recusa a venda sem eles quando não há e-mail; as outras plataformas não recebem esses dados. O card do funil mostra o rótulo da plataforma (TikTok_ads, Pinterest_ads, Taboola_ads).

  Banco: migration 0567 (`update.sh` aplica sozinho).

- **Convidar um colega para atender junto** No topo da conversa, na Inbox, há o botão **Convidar**: o responsável pela conversa (ou um gerente) escolhe um colega, e ele passa a ver a conversa e as mensagens e pode responder junto. O responsável continua o mesmo. Os convidados aparecem como bolinhas com as iniciais ao lado do botão, e a conversa também aparece na aba **Minhas** de quem foi convidado.

  Ser convidado (ou ver a conversa pelo setor) **não dá controle**: o convidado não fecha a conversa, não muda o setor, não aciona chatbot e não apaga mensagem de outra pessoa. Com "bloquear até assumir" ligado, o convidado responde sem precisar assumir.

  Exige a atualização 0544 do banco, que o `update.sh` já aplica.

- **A cópia de um playbook do catálogo avisa quando sai versão nova, e deixa adotar** Quando a plataforma publica uma versão nova de um playbook do catálogo que a organização
  copiou (instalou), o painel de Skills passa a avisar "há uma versão nova do modelo" na cópia
  instalada. O aviso usa o coração do que já existia: o `forked_from_version_id` da cópia da org,
  comparado com a `version_id` que o ponteiro de plataforma aponta hoje — se diferem, o catálogo
  publicou versão nova depois de instalada. O botão "Adotar versão nova" re-usa o install e aponta
  a cópia para a versão mais recente de plataforma; a versão que a organização tinha fica intacta no
  histórico (a cópia nunca é regravada). Skills importadas manualmente (.zip) nunca mostram o aviso.

- **Desempenho — quadro "Por etiqueta", com mediana da 1ª resposta** Em Desempenho, abaixo do quadro "Por canal", há um novo quadro **Por etiqueta**: para cada etiqueta das conversas, quantas conversas, o tempo da 1ª resposta humana (média e **mediana**) e quantas ficaram sem resposta. Uma conversa com mais de uma etiqueta aparece em cada uma. Vale o filtro de atendente da página. A atualização do banco (0558) entra sozinha pelo `update.sh`.

- **Novo jeito de distribuir conversas: menor carga** Em Configurações › Atendimento, além do rodízio, dá para escolher "Menor carga": cada cliente novo vai para o atendente com menos conversas abertas naquele momento (respeitando disponibilidade e horário). Quem já usa rodízio ou manual não muda nada.

- **Cada número com seu jeito de distribuir** Em Configurações › Atendimento, em "Responsáveis por número", cada número pode ter o próprio jeito de distribuir: manual, rodízio ou menor carga. Por exemplo, rodízio no número de vendas e fila livre no de suporte. Quem não mexer continua igual: o número segue o jeito da organização. Esta versão traz uma atualização do banco, que o `update.sh` aplica sozinho.

- **E-mail de confirmação quando a assinatura é cancelada** Quem cancela a assinatura em Configurações › Plano e cobrança recebe um e-mail confirmando que não haverá novas cobranças e até quando o acesso continua valendo (o fim do período já pago). O e-mail só sai se a assinatura está mesmo cancelada no banco e não se repete na reentrega do evento. Sem e-mail configurado na instalação, o cancelamento funciona do mesmo jeito, sem aviso. A atualização aplica sozinha a migration 0498, que só acrescenta o novo tipo à lista do livro de e-mails.

- **E-mails de boas-vindas, de plano e de reembolso** O CRM passa a escrever para quem acabou de entrar: um e-mail de boas-vindas ao criar a conta, um de agradecimento ao contratar um plano (com o que ele libera), um quando o plano sobe ou desce, um quando o Escala é ativado (com os números da proposta e os contatos de suporte) e um quando o reembolso é confirmado. Cada um sai uma vez só, mesmo se o evento chegar repetido. Precisa de `RESEND_API_KEY` e `RESEND_FROM_EMAIL`; sem eles nada é enviado e nada quebra. O WhatsApp de suporte do e-mail do Escala vem da configuração nova `SUPPORT_WHATSAPP` (vazia = não aparece), ao lado de `SUPPORT_EMAIL`.

- **Empresas ganham consulta de CNPJ antes de criar, edição e exclusão na tela, e o CNPJ mantém a máscara quando o enriquecimento falha** No cadastro de uma empresa nova, o botão "Consultar CNPJ" busca os dados públicos na BrasilAPI e preenche o formulário para revisão antes de criar. Nada é gravado na consulta, e a tela avisa quando o CNPJ já existe na organização. Quando a BrasilAPI recusa a consulta (403) ou está fora do ar, a tela diz que é indisponibilidade e sugere tentar de novo, em vez de dizer que o CNPJ não existe. A consulta exige o papel de gestor, o mesmo da criação.

  A tela de detalhe da empresa passa a permitir editar o cadastro e excluir a empresa. Excluir exige o papel de gestor e fica registrado na auditoria. Se houver pessoas vinculadas à empresa, a exclusão é recusada e a tela mostra quantas são.

  O CNPJ deixa de perder a máscara (aparecia `33547054000120` no lugar de `33.547.054/0001-20`) quando o enriquecimento automático falha.

  Nada é preciso fazer na instalação.

  Contribuição de @webtecnica (#2273), a partir da issue #1937 de @Fabricio-Point-Machine.

- **Módulo opcional para quem vende para empresas — Empresas, Pessoas que decidem e importação de planilha** Quem administra o servidor ganha em Sistema › Módulos opcionais a chave "Empresas e pessoas (venda para empresas)", desligada por padrão. Ligada, o CRM de cada empresa passa a ter o cadastro de Empresas (razão social e CNPJ, com os dados públicos preenchidos pela BrasilAPI), as Pessoas que decidem dentro delas, com vários telefones, e a importação de planilha CSV ou Excel (.xlsx) que cria empresa, pessoa e contato de uma vez. As três telas ficam em CRM › Ver tudo. Desligada, nada muda: as telas, o menu e as rotas não existem, e nenhum CNPJ sai do servidor. Anonimizar um contato também apaga o nome da pessoa ligada a ele e as linhas de planilha que falavam dela, e o pedido de acesso aos dados passa a entregar essas informações. Não há ação para quem opera a VPS.

  Contribuição de @renatofortal (#1621).

- **Encaminhar e favoritar mensagens na conversa** No menu de cada mensagem (a setinha da bolha), como na Umbler Talk:

  - **Favoritar:** a mensagem ganha uma estrela, que toda a equipe vê. No topo da conversa aparece o botão **"Mensagens favoritas"**, com a lista.
  - **Encaminhar:**
    - escolha até 5 conversas, buscando pelo nome ou telefone do contato;
    - a mensagem sai em seu nome; foto, vídeo, áudio e documento vão com o mesmo arquivo;
    - na conversa de destino a bolha mostra "encaminhada".

  Só encaminha para conversas que você enxerga. Mensagem apagada não se encaminha.

  Nada a fazer na atualização: o `update.sh` cria as colunas novas (migration 0513).

- **Cada agente pode ter a própria espera que junta as mensagens picadas do cliente** No agente, em "Esperar antes de responder (segundos)", dá para escolher quanto tempo a IA espera antes de responder quando o cliente manda várias mensagens seguidas, para responder tudo de uma vez. Vazio usa a espera padrão da instalação (como hoje), 0 responde na hora, e o máximo é 60 segundos. O campo fica na parte técnica do agente, que só quem administra a plataforma vê.

- **Levar para outro funil deixa escolher a etapa de entrada** O diálogo "Levar para outro funil", aberto pelo menu do card e pelo painel da conversa, passou a oferecer a etapa de entrada no funil de destino, com as etapas abertas daquele funil. Antes o negócio sempre nascia na primeira etapa aberta, o que obrigava a arrastar o card de novo quando a troca acontecia porque o negócio avançou: SDR que passa ao closer caía em "Novo", cliente levado para pós-venda caía em "Onboarding", e o caminho ainda disparava as automações das etapas intermediárias e contava tempo em etapa que o negócio nunca viveu. Quem não escolhe etapa continua com o comportamento de antes, e o servidor segue decidindo a primeira aberta. Trocar o funil limpa a etapa escolhida, e um funil sem etapa aberta avisa na tela em vez de deixar o pedido falhar. Não exige configuração nem atualização da instalação.

- **A tela de Contatos passa a exportar o que ela mesma importa, em CSV e vCard** A tela de Contatos tinha "Importar CSV" (PR #313) e nenhuma porta de volta: o CRM aceitava dados mas não os devolvia, e o caminho único era SSH + psql — o terminal que o produto existe para eliminar. Agora o header ao lado de "Importar CSV" tem "Exportar", com dois formatos. O CSV espelha exatamente as colunas que o importer reconhece (`name`, `display_name`, `email`, `phone_number`, `cpf`, `tags`), com aspas RFC 4180 e BOM para o Excel em português ler acento: exportar e reimportar devolve as mesmas pessoas com as mesmas etiquetas, porque o arquivo é lido pelo próprio parser da tela. O vCard (`.vcf`) é o que o celular importa, Android e iOS, com `FN`, `TEL` e `EMAIL` em um arquivo só para a lista inteira — o produto já sabia ler cartão (#2712, #2742), faltava escrever.

  `GET /api/v1/contacts/export?formato=csv|vcf` segue o fluxo do export de auditoria que já existia: papel antes de ler, `Content-Type` próprio e `Content-Disposition: attachment` com `contatos-YYYY-MM-DD`, paginação em blocos até 10.000 registros com o corte declarado no cabeçalho. Exporta o que a tela está mostrando — os mesmos filtros de busca, etiqueta (E/OU), origem e pessoais viajam para o mesmo handler da lista, então não existe segunda resposta para a mesma pergunta. O CPF sai em claro só para quem tem papel de gerente, decifrado pela mesma RPC que o get do contato já usa (ela audita cada chamada); sem cifra disponível a coluna sai vazia em vez de derrubar o arquivo. `audit()` registra `contacts.exported` com quem, quando, quantos registros e que filtros valiam — nunca o texto da busca, que é dado de quem foi buscado.

  Nenhuma mudança de banco.

  Contribuição de @webtecnica (refs #2759).

- **Exportar todos os dados da conta, avisos por e-mail e exclusão no fim do prazo** Em Configurações › Organização há o botão "Baixar meus dados": gera um ZIP com planilhas (contatos, conversas, mensagens, funis, etapas, leads, histórico, tarefas e agendamentos) e um LEIA-ME. O link é assinado, vale por tempo limitado e não depende de a conta estar ativa.

  Quando o acesso de uma conta termina, os administradores recebem três e-mails com o link de download: no encerramento, 7 dias antes do fim do prazo de 30 dias e no último dia. Roda no cron diário `exportacao-avisos` (precisa de e-mail configurado; sem ele nada é enviado nem marcado como enviado). Quem já baixou os dados depois do encerramento não recebe os dois lembretes seguintes: o download só conta quando o arquivo chega inteiro, e o primeiro e-mail, que anuncia a data da exclusão, sai sempre.

  Terminado o prazo — 30 dias mais 2 de folga, o mesmo instante em que o link dos e-mails expira —, o cron diário `exportacao-exclusao` desliga todos os canais da conta e abre um pedido LGPD de anonimização da organização inteira (contatos, conversas, mensagens, mídia, leads, propostas e pedidos). Assinaturas e auditoria ficam, porque a lei manda guardar. A conta só é excluída se pelo menos um aviso deste encerramento chegou a algum administrador; sem aviso entregue, ela aparece no contador `semAviso` do cron para decisão manual. O WhatsApp por QR sai do WAHA. O canal oficial da Meta sai pelo mesmo procedimento da tela: pede à Meta que devolva o número, apaga a credencial, troca a URL do webhook e arquiva. Se a Meta recusar a devolução, nada entra mesmo assim, e o caso aparece em `webhooksDaMetaPendentes` para desfazer no app da Meta. Antes de confiar no cron, confira com `?simular=1`. Exige a migration 0483.

- **A ficha do contato guarda vários telefones** Na ficha do contato, a seção **Telefones** agora aceita mais de um número: dá para adicionar, editar (tipo fixo/celular, se tem WhatsApp, rótulo como "Trabalho"), remover e **tornar principal** um telefone. Quem pode é o atendente para cima.

  O que muda no dia a dia:

  - **Mensagem do segundo número cai na mesma ficha.** Antes, quem escrevia de outro número virava um contato novo.
  - **A resposta volta pelo número que a pessoa usou** (no WhatsApp por QR). O cabeçalho da conversa mostra "A resposta sai por: …" quando a ficha tem mais de um número.
  - **Juntar fichas não perde mais o segundo número:** ele fica guardado como telefone extra.
  - **A busca acha a ficha pelo número extra** (contatos, conversas, fila de follow-up), e a prospecção não aborda empresa cujo número já é extra de alguém.
  - **LGPD:** o pedido de dados inclui os números extras, e a anonimização apaga todos eles.
  - Um número só pode estar em uma ficha da empresa: o banco recusa repetir.

  Exige aplicar a atualização do banco (migration 0541), que o `update.sh` já faz.

- **Figurinhas salvas — guardar e mandar figurinhas na conversa** Como na Umbler Talk, o campo de mensagem ganhou o botão **Figurinhas**:

  - a biblioteca é da empresa: qualquer atendente vê e manda;
  - para guardar, abra o menu de uma figurinha recebida e escolha **Salvar figurinha**, ou traga uma imagem do computador (PNG, JPG, WebP ou GIF) — ela é convertida para o formato que o WhatsApp aceita;
  - clicou, mandou; dá para apagar as que não servem mais;
  - vale para o WhatsApp conectado por QR code.

  **Exige o WhatsApp do servidor (WAHA) 2026.8.2 ou mais novo.** O padrão da instalação sobe de 2026.7.2 para **2026.9.2**, e o `update.sh` faz isso sozinho em quem estava no padrão anterior — as conexões continuam pareadas, sem QR de novo. Quem fixou outra versão no `.env` (por exemplo o WAHA Plus) continua nela e recebe um aviso; nesse caso a figurinha sai como imagem.

- **Fechar a conversa com uma despedida ou um chatbot de encerramento** A janela **Fechar esta conversa?** ganhou três escolhas, como o "Finalizar" da Umbler Talk:

  - **Só encerrar** — como sempre foi (é o padrão).
  - **Enviar uma mensagem de despedida antes** — a mensagem sai em nome de quem fechou e só depois a conversa é encerrada. Se a despedida não sair (WhatsApp desconectado, contato bloqueado), a conversa **continua aberta** e a tela avisa. O texto fica lembrado para a próxima vez, neste navegador.
  - **Acionar um chatbot de encerramento** — por exemplo, uma pesquisa de satisfação. Vale qualquer chatbot ligado com o passo "Iniciar manualmente" **e** o passo "Finalizar conversa": a conversa fica aberta até o cliente responder, e quem a encerra é o próprio chatbot, nesse passo.

  Nada a fazer na atualização: não há tabela nova nem variável nova.

- **O follow-up do agente escolhe o que fazer quando o contato tem horário marcado** Na tela do agente, na parte de **Follow-up**, apareceu a escolha **Quando o contato tiver horário marcado**, com três opções:

  - **Adiar e enviar depois do horário** — o de sempre, e o que continua valendo para quem não mexer;
  - **Enviar mesmo assim** — a mensagem sai na hora, bom para pós-atendimento e aniversário;
  - **Não enviar** — a mensagem não sai e o pulo fica registrado com o motivo "contato com horário marcado".

  Vale para todos os fluxos de follow-up daquele agente (cada passo de automação já tinha a sua escolha). Descadastro do contato, janela de envio do número e limite diário continuam valendo sempre. Sem migration. Trazido do produto original.

- **Follow-up ganha o passo "Atualizar o card"** No desenho do follow-up há uma caixa nova, "Atualizar o card": ela move o negócio do contato para outra etapa do mesmo funil e/ou põe e tira etiquetas nele, sem mandar mensagem nenhuma ao cliente. Serve para o follow-up marcar o contato como "quente" ou levá-lo à etapa "Sem resposta" sozinho. Pode ser usada também em fluxo "somente interno".

- **O passo de mensagem do follow-up aceita mais de uma redação, e o sistema alterna entre elas** No passo de "Texto fixo" do follow-up apareceu **"Outras redações do mesmo passo"**: além do texto principal, você cadastra até 5 outras formas de dizer a mesma coisa. A cada envio o sistema usa uma delas, começando de um ponto diferente para cada contato. Assim duas pessoas da mesma lista não recebem a mesma frase ao mesmo tempo, o que ajuda contra bloqueio no WhatsApp.

  Passo com um texto só continua saindo exatamente como hoje, e nenhum fluxo publicado precisa ser republicado. Trazido do produto original.

- **Cada agente escolhe se vê as fotos do cliente** Na tela do agente há um cartão novo, **Fotos do cliente**, com a opção "Ver as fotos que o cliente envia". Ela vem ligada, então nada muda para quem já usa. Desligada, o agente não recebe a foto nem a descrição dela: ele só fica sabendo que chegou uma foto e pode pedir que o cliente explique em texto, e a legenda que o cliente escreveu continua chegando. Quando todos os agentes publicados da empresa desligam a opção, a leitura paga da foto (a chamada ao modelo com visão) deixa de ser feita. A opção vale por versão do agente, como as outras: muda num rascunho e vale ao publicar.

- **Funil com aba Lista, etapa de entrada escolhida, pós-venda ao ganhar e tarefas no card** No funil:

  - **Última mensagem no card** com a hora, e o botão **Abrir conversa** (vai direto à conversa, ou abre uma nova se o contato ainda não tem).
  - **Tarefas no card e na ficha do negócio**, com selo de abertas e atrasadas.
  - **Aba Lista** ao lado do Quadro: uma linha por negócio, lida por páginas. Responsável e Status filtram de verdade; a tela avisa quando outro filtro só vale no Quadro.
  - **Etapa de entrada escolhida.** Em Configurações › Funis, você diz em qual etapa a conversa nova vira card. Ao levar um negócio para outro funil, escolhe também a etapa.
  - **Ganhou, abre o pós-venda.** A regra "criar ou mover negócio" no gatilho "negócio ganho" cria um card novo no funil de pós-venda, com os dados do negócio, sem mexer no que ganhou e sem duplicar.

  Nenhuma migration nova.

- **Grupos de clientes no chat, com resposta dos atendentes** Em **Conexões**, o botão **Grupos** de cada número conectado por QR Code lista os grupos em que ele está. Cada grupo tem uma chave, e todos vêm desligados. Os grupos ligados aparecem no chat com a etiqueta **Grupo**, mostram quem mandou cada mensagem e podem ser respondidos pelos atendentes como qualquer conversa. Grupo sem atendente fica na fila das pessoas (**Aguardando atendente**), nunca na aba do automático, e um grupo fechado volta a abrir sozinho quando chega mensagem nova. **A IA nunca responde em grupo**, e grupo não vira negócio no funil, não entra em campanha nem em listas de contatos. Só o **administrador** liga grupos pela tela. Ao ligar o primeiro grupo de um número, o WhatsApp dele passa a enviar as mensagens de todos os grupos para o sistema, que descarta os não escolhidos. Ao desligar o último, tudo volta a ser como antes. Entram só as mensagens que chegarem depois de ligar. Áudio e imagem mandados em grupo ficam guardados, mas — diferente do que já acontece numa conversa individual — não são transcritos nem descritos automaticamente. Um pedido de LGPD de quem já é contato alcança também o que essa pessoa escreveu nos grupos ligados: a anonimização apaga essas mensagens e a exportação as entrega; o participante de grupo que não é contato não tem pedido por esta tela.

  Contribuição de @bossprt (#1647).

- **Módulo opcional de Honorários para escritórios de advocacia** Contribuição de @nsbastosconsultoria (#1578). Um módulo opcional, **desligado por padrão**:
  contrato de honorários de cada caso (fixo, êxito ou misto), calendário de parcelas, e o agente de
  IA sabendo responder sobre os dois.

  **Instalar.** Quem administra a instalação vai em **Módulos**, no menu do painel da instalação, e
  instala "Honorários" com um clique. As tabelas do módulo só nascem nessa hora (ADR-0002): quem não
  instala não carrega tabela nenhuma, não vê porta no menu e o agente não ganha capacidade nova.

  **Usar.** A tela **Análise › Honorários** registra o contrato e as parcelas. Pagar uma parcela lança
  o valor no caixa da empresa, na conta escolhida, junto com o resto do dinheiro que entra. Um clique
  duplo em "Pagar" lança uma vez só, e a conta tem de ser da própria empresa.
  Toda a equipe vê os contratos; criar, alterar e apagar é de gerente ou administrador, e uma
  parcela paga não se apaga, nem o contrato que a tem.

  **A IA.** O assistente ganha "Ver o contrato de honorários" e "Ver as parcelas", para confirmar o
  modelo de cobrança e o status de pagamento em vez de estimar um número.

  **LGPD.** O pedido de acesso do titular traz os contratos e as parcelas dos casos dele. Os
  contratos não guardam dado pessoal (só valores e o vínculo com o caso), então a anonimização não
  tem o que apagar neles.

- **Cada setor pode ter o próprio horário** Em **Configurações › Setores**, ao editar um setor, há a opção **"Este setor só atende em alguns horários"**, com os dias da semana e o horário de início e fim de cada um. A lista de setores mostra o horário de cada um.

  Fora do horário, a conversa daquele setor não é entregue a ninguém: ela espera na Fila e é entregue quando o setor abre. Setor sem horário marcado atende a qualquer hora, como antes.

  Exige a atualização 0545 do banco, que o `update.sh` já aplica.

- **A IA pode passar a conversa para um setor** O agente de IA ganhou a ferramenta **"Passar a conversa para um setor"** (no pacote de escalar para pessoas). No prompt do agente, basta dizer, por exemplo, "se o assunto for boleto ou pagamento, passe para o setor Financeiro". A IA para de responder naquela conversa e ela vai para a fila das pessoas do setor, respeitando o horário dele — o mesmo que o botão de transferir para setor e o passo do chatbot já faziam.

  Se o nome do setor estiver errado, a IA recebe a lista dos setores que existem e não muda nada. Fica registrado na auditoria quem passou e para qual setor.

- **A IA pode responder num grupo do WhatsApp, quando você liberar** Em Conexões › Grupos, cada grupo ligado ganhou a chave "Permitir que a IA responda neste grupo". Desligada (o padrão), nada muda: a mensagem do grupo entra no chat e só a equipe responde. Ligada, o agente responde no grupo e sabe quem escreveu cada mensagem, para responder à pessoa certa. O chatbot continua sem conduzir grupo.

- **Conversas antigas do WhatsApp entram no atendimento, e as da queda do número voltam sozinhas** Em **Conexões**, cada número do WhatsApp pelo QR Code ganhou duas coisas:

  - **Guardar o histórico anterior à vinculação** (desligado por padrão): o servidor do WhatsApp passa a guardar as conversas do número. Num número já conectado, guarda daqui em diante; o histórico antigo (cerca de 1 ano) só vem numa conexão nova. Ligar ou desligar reinicia a conexão por alguns segundos.
  - **Trazer conversas antigas para o atendimento**: escolha o período (30, 90, 180 ou 365 dias), veja a prévia (quantas conversas, mensagens, áudios e imagens) e clique em **Importar**. Por padrão traz só quem já tem ficha no CRM. Dá para acompanhar e cancelar.

  Nada do que é importado é respondido pela IA, abre atendimento, dispara automação ou avisa a equipe. Áudios e imagens que o WhatsApp não guarda mais aparecem como indisponíveis. Quem pediu para ser apagado (LGPD) não volta pela importação.

  Quando o número cai e volta, as mensagens que os clientes mandaram enquanto ele estava fora entram sozinhas (com "Guardar o histórico" ligado), e a Central avisa o resumo e cada cliente que ficou sem resposta.

  Quem atualiza pelo `update.sh` não precisa fazer nada (migration 0526; o agendador já roda a importação). Para usar, ligue "Guardar o histórico" na conexão — de preferência antes de conectar o número, para vir o histórico antigo.

- **Importar contatos do celular (arquivo .vcf)** Como na Umbler Talk, **Contatos › Importar** agora aceita o arquivo de contatos do celular (.vcf, vCard), além da planilha .csv:

  - no Android: Contatos › Exportar; no Google Contatos: Exportar › vCard; no iPhone: compartilhar o contato;
  - de cada contato entram o nome, o telefone (o celular, quando o cartão marca um), o e-mail e o aniversário;
  - vale o mesmo da planilha: até 500 contatos por arquivo, contato repetido não duplica, e o resumo diz qual linha ficou de fora e por quê;
  - os contatos importados assim aparecem no filtro de origem como **"Importado (vCard)"**.

  Nada a fazer na atualização.

- **O painel da conversa mostra o follow-up do contato, com Parar e Iniciar** No painel à direita da conversa, a seção **Follow-up** mostra o fluxo que está rodando para aquele contato e em que pé está ("Aguardando resposta", por exemplo):

  - gerente e administrador podem **Parar follow-up** ali mesmo;
  - quando não há nada rodando, dá para escolher um fluxo e **Iniciar follow-up** sem sair da conversa.

  A seção some quando a empresa não tem fluxo ativo nem follow-up em andamento. Sem migration. Trazido do produto original.

- **Botão "Iniciar conversa" no Inbox** No topo da lista do Inbox há o botão **Iniciar conversa**. Ele abre uma janela onde você:

  - digita o telefone ou o nome (contato que já existe aparece na lista e é reaproveitado);
  - escreve a primeira mensagem ou escolhe uma resposta rápida;
  - escolhe por qual número sair, quando há mais de um.

  A conversa abre atribuída a você, e a IA não assume esse atendimento. Sem migration. Trazido do produto original.

- **Inbox com ações em várias conversas de uma vez, filtro por várias etiquetas (E/OU) e por atendente** Na lista do Inbox:

  - **Ações em lote:** marque as conversas pela caixinha ao lado de cada uma, ou use "Selecionar todas". Aparece uma barra com **Fechar**, **Marcar como lida** e, em "Mais ações", **Arquivar**, **Pausar IA**, **Devolver ao automático** e **Transferir para…**. Cada conversa passa pelas mesmas regras de quando se faz uma por uma. Se alguma for recusada, a barra diz quantas e por quê.
  - **Várias etiquetas:** o filtro de etiquetas agora aceita mais de uma, com **Todas (E)** ou **Qualquer uma (OU)**.
  - **Atendente:** gerente e administrador podem filtrar a lista pelas conversas de um atendente.

  Os números das abas acompanham os filtros. Sem migration. Trazido do produto original.

- **Reações do WhatsApp aparecem na conversa, e o atendente também pode reagir** Quando o cliente reage a uma mensagem no WhatsApp (👍, ❤️…), a reação aparece como uma marquinha no canto do balão, como no celular — e não como mensagem nova. Ela não reabre conversa encerrada, não conta como resposta do cliente e não dispara aviso, automação nem follow-up.

  O atendente também pode reagir: na setinha do balão aparecem os cinco emojis mais usados por ele e um **+** para escolher qualquer outro. Não aparece para contato que pediu para não receber mensagens. Funciona no WhatsApp pelo QR Code e no WhatsApp oficial.

- **Inbox mostra por que a mensagem falhou e deixa tentar de novo, marca conversas em que você foi citado e pode exigir "Assumir" antes de responder** - **Mensagem que não saiu:** o balão mostra o motivo em português e o botão **Tentar de novo**. Se a mensagem for antiga ou de outra pessoa, o sistema pergunta antes de reenviar.
  - **Mencionado:** quando alguém cita você com @ numa nota interna, a conversa ganha o selo **Mencionado** na lista até você abri-la.
  - **Bloquear até assumir:** em Configurações › Empresa, o administrador pode exigir que o atendente clique em **Assumir** antes de responder uma conversa que não é dele.

  O Painel de atendimento continua no hub de Análise e na busca, mas saiu do menu lateral. Sem migration. Trazido do produto original.

- **Inbox mais completa — vários anexos, arrastar arquivo, anexo na nota, texto do áudio e nome da agenda do celular** Na caixa de entrada:

  - **Vários anexos de uma vez.** O "+" deixa marcar várias fotos ou vários PDFs, e dá para **arrastar o arquivo** para o campo de escrever. A prévia mostra um por vez ("1 de 3"), com legenda, e nada sai sem você ver.
  - **Anexo na nota interna.** Em "Nota interna", o "+", o arrastar e o colar imagem anexam o arquivo à nota. Ele fica num local próprio, só a equipe vê e nunca vai para o cliente. Quando o contato pede para apagar os dados (LGPD), o anexo também é apagado.
  - **Texto do áudio no balão.** O áudio recebido mostra a transcrição embaixo do player ("Transcrevendo…" enquanto ela não chega).
  - **Visto azul ao responder.** Ao responder pelo WhatsApp, a conversa é marcada como lida no celular do cliente.
  - **Mensagem apagada em cinza**, dizendo se quem apagou foi o contato ou o atendente.
  - **Canal no topo da conversa.** O nome do número por onde a conversa entrou aparece no cabeçalho, e na lista o nome do canal vem antes do número.
  - **A Inbox lembra o número e o "Não lidos"** escolhidos, por empresa, de uma visita para a outra.
  - **Painel da conversa:** mostra as etiquetas do negócio e deixa corrigir o **valor do negócio** sem sair da conversa.
  - **Nome salvo na agenda do celular.** Uma rotina (a cada 10 minutos) pergunta ao WhatsApp o nome com que o contato está salvo no celular conectado. Ele aparece para a equipe na Inbox, na lista e na ficha, e a busca acha por ele. Esse nome **nunca** entra em mensagem para o cliente.

  Duas migrations novas (0546 e 0547), aplicadas pelo `update.sh` como as demais.

- **Botão "Inserir variável" e a linha da mensagem que some quando o campo está vazio** - Na mensagem de WhatsApp das **Automações** e nas **Respostas rápidas**, o campo ganhou o botão **"Inserir variável"**, com busca, e uma **prévia** da mensagem com um contato de exemplo. A lista mostra só as variáveis que aquela tela troca de verdade. Na automação ele substitui os três botões fixos de antes (Nome, Telefone e Título do lead). A campanha continua com a lista de variáveis que já tinha.
  - Novo **bloco condicional** `{{#campo}}...{{/campo}}`: o trecho entre a abertura e o fechamento só sai quando o campo tem valor. Se o bloco era a linha inteira, a linha some junto, e o cliente não recebe um rótulo sozinho, como `📧 E-mail:` sem nada depois. Vale na mensagem da automação. Nas respostas rápidas do Inbox e na campanha o trecho fica visível, para quem escreve ver o que falta preencher.

  Texto sem `{{#` continua saindo exatamente como hoje. Ideia trazida do produto original.

- **O Jev ganha mais tarefas — pedidos do cliente, follow-up, urgência represada e o roteador sozinho** O Jev (o segundo modelo que confere o primeiro) continua desligado por padrão e só trabalha com uma chave cadastrada — a da TypeSafe ou, agora, uma chave da OpenRouter cadastrada em IA › Credenciais (o Jev passa a responder por lá, sem segunda conta). Com ele ligado, o cartão em IA › Provedores mostra tarefas novas, cada uma começando só observando:

  - **Pedido para falar com uma pessoa** e **pedido para parar de receber mensagens**: quando a regra de hoje não reconhece o pedido (inclusive dito em áudio), o Jev percebe e, se você mandar "Avisar a equipe", abre um aviso na Central com o botão "Abrir a conversa". O aviso fecha sozinho quando alguém assume, a conversa é encerrada ou o contato é bloqueado. Nada é bloqueado nem passado sozinho.
  - **Ler a resposta ao follow-up**: o Jev lê a resposta do cliente ao lado da IA de sempre e o cartão mostra quantas vezes os dois concordaram. Quem move o fluxo continua sendo a IA de sempre.
  - **Risco de segurança numa mensagem represada**: quando o teto de envio do número adia a resposta e a regra de urgência não viu risco, o Jev pode abrir o mesmo alerta crítico na Central.
  - **Roteador sob demanda**: com o Jev decidindo, ele pode escolher o agente sozinho e chamar a IA de sempre só como reserva. Cada decisão aparece em IA › Execuções › Roteamento, onde dá para marcar se a escolha estava certa.

  O aviso antigo de "pedido de parar em áudio" passa a sair por este caminho, com aviso próprio na Central.

- **Jev — conferir os fatos da resposta e os campos que a IA grava** O cartão do Jev (IA › Provedores) ganhou as duas tarefas que faltavam, as duas desligadas por padrão:

  - **Conferir afirmações de fato na resposta**: antes de a resposta sair, o Jev confere se o que o assistente afirma sobre o negócio ("abrimos às 8h", "temos estacionamento") está no catálogo ou na base de conhecimento consultados naquela conversa. Nesta versão ela **só observa**: nenhuma resposta é barrada, e o cartão mostra quantas teriam sido corrigidas. Sem material consultado, sem chave ou com o Jev fora do ar, nada muda.
  - **Conferir o campo antes de a IA gravar**: quando o assistente preenche um campo personalizado do negócio, o Jev confere se o cliente disse aquilo na conversa. Ela começa observando; com "Deixar o Jev decidir", o que o cliente não disse não é gravado e o assistente é mandado perguntar. Telas, API e automações não passam por essa conferência.

- **Kiwify e Cakto — o pedido vira um negócio que anda de etapa e pode disparar o chatbot** A fonte de captação de webhooks entende os avisos da Kiwify e da Cakto: o comprador (nome, telefone, e-mail) é lido de dentro do aviso, e cada pedido vira UM negócio no funil, que anda de etapa a cada aviso — carrinho abandonado, Pix ou boleto gerado, compra aprovada, recusada, reembolso, chargeback e assinatura —, pela etapa com o nome do evento ("Pago", "Aguardando pagamento", "Carrinho abandonado"...). A compra da mesma pessoa e produto herda o negócio do carrinho abandonado. O negócio ganha os campos `produto`, `link_checkout`, `evento_da_venda`, `plataforma`, `id_do_pedido` e, na Cakto, `valor` — que o chatbot usa como variáveis. Com segredo na fonte, a Cakto se prova pelo `secret` do corpo (que é apagado do log) e a Kiwify pela assinatura `?signature=`. Passo a passo em `docs/integracao/kiwify-e-cakto.md`. Sem mudança de banco.

- **Lojas virtuais na Captação — Shopify, Yampi, WooCommerce, CartPanda e Wix** Em **todos os planos**, a Captação (menu Webhooks › Receber dados) passa a entender o aviso das lojas **Shopify, Yampi, WooCommerce e CartPanda**, além de Kiwify, Cakto e Hotmart. O lojista cola o endereço da fonte na tela de webhooks da loja, e cada aviso vira contato + negócio na etapa com o nome do evento: **Carrinho abandonado**, **Aguardando pagamento** (Pix ou boleto gerado), **Pago**, **Pagamento recusado**, **Reembolsado**. O produto, o valor e o link do checkout ficam no negócio, prontos para o follow-up ou para a mensagem escrita pela IA recuperar a venda. O pedido herda o negócio do carrinho da mesma pessoa.

  Shopify, Yampi e WooCommerce assinam cada aviso, e a tela ganhou o campo **Chave de assinatura da loja** para conferir a assinatura. A CartPanda não assina: o endereço secreto é a proteção (o endereço leva `?plataforma=cartpanda`). O **Wix** entra pelas Automações do próprio Wix, num formato simples com `evento_da_venda`, nome, telefone, produto, valor e link — o mesmo formato serve para Make, Zapier e n8n. A tela traz o passo a passo de cada loja.

  Receber o aviso não custa nada, então a recuperação vale no **Essencial** também: lá, o follow-up pode começar sozinho pelas etapas de recuperação (Carrinho abandonado, Aguardando pagamento, Pagamento recusado ou expirado), com mensagem de texto e espera de tempo fixo. A mensagem escrita pela IA continua a partir do Impulso. Formulários, Zapier e o resto da Captação seguem no Impulso.

- **Automações — nova ação "Mensagem para a equipe"** Em Automações, uma regra pode avisar a equipe por dentro do sistema: escolha o dono do negócio, todos os gerentes ou uma pessoa, e escreva a mensagem (com `{{contact.name}}` e `{{lead.title}}`). O aviso chega no celular ou navegador de quem foi escolhido e nunca vai para o cliente. Se ninguém puder receber no aparelho, o recado vai para a Central de avisos. Nada a fazer na atualização.

- **Agendar mensagem, nota ou chatbot dentro da conversa** No campo de mensagem da conversa há um botão novo (calendário) para **agendar**, como na Umbler Talk:

  - **Mensagem para o contato**, **nota interna** (só a equipe vê) ou um **chatbot** de início manual, num dia e hora escolhidos — de 1 minuto até um ano à frente.
  - No horário, sai **em nome de quem agendou**, pelo mesmo caminho do envio pela tela.
  - A aba **Agendadas** lista o que está marcado, o que saiu e o que não saiu (com o motivo); quem agendou, ou um gerente, pode **editar** ou **cancelar** enquanto não saiu.
  - Se não puder sair (contato bloqueado, quem agendou saiu da equipe, chatbot desligado, WhatsApp recusou), nada é reenviado e a conversa ganha uma nota interna dizendo por quê.
  - Anonimizar o contato (LGPD) apaga as agendadas dele; o pedido de acesso aos dados as inclui.

  Nada a fazer na atualização: o `update.sh` cria a tabela, e o envio no horário é feito pelo worker que já existe — nenhum serviço novo.

- **Meta do mês no Desempenho** O Desempenho agora mostra a meta de vendas ganhas do mês, quanto já foi feito, o percentual e quanto falta. Gerentes e administradores definem ou mudam a meta ali mesmo.

- **Automações e follow-up mandam imagem, vídeo, áudio e documento** A ação "Enviar WhatsApp" das automações e o passo de mensagem com texto fixo do follow-up ganharam o campo **"Imagem, vídeo, áudio ou documento (opcional)"**. Cole o link direto do arquivo:

  - com imagem, vídeo ou documento (PDF, planilha…), o texto vira a legenda;
  - o áudio sai como mensagem de voz, sem legenda.

  Em número oficial do WhatsApp, fora da janela de 24 horas a mídia não sai (só modelo aprovado) e o texto também não sai sozinho; o motivo aparece na Atividade e no histórico do follow-up. O link passa pela mesma conferência de segurança do Inbox antes de o arquivo ser baixado. Sem migration. Trazido do produto original.

- **Empresa nova nasce com a IA de uma empresa-modelo escolhida pela instalação** Em Painel › Recursos opcionais, o bloco "IA das empresas novas" deixa escolher UMA empresa como modelo. Toda empresa criada depois disso nasce com a mesma escolha de modelo por função e o mesmo modelo padrão da empresa-modelo, sempre usando a chave de IA da instalação. Chaves, Jev, agentes e base de conhecimento nunca são copiados, e as empresas que já existem não mudam. Sem escolha (o padrão), nada muda. A página da empresa no Painel mostra quando ela nasceu com a IA do modelo.

- **Novo contato — campos personalizados e etiquetas sugeridas** Ao criar um contato, aparecem os campos personalizados do funil padrão (os obrigatórios são cobrados antes de salvar) e, enquanto se digita as etiquetas, o sistema sugere as que a organização já usa — um toque completa a etiqueta e evita variações do mesmo nome. Nada a fazer na atualização.

- **Nuvemshop — pedidos, Pix e boleto e carrinho abandonado viram negócio no funil** A loja **Nuvemshop** conectada em Integrações › Nuvemshop agora faz o mesmo que Shopify e Yampi, em **todos os planos**: cada pedido (Pix ou boleto gerado, pago, reembolsado, cancelado sem pagamento) vira contato + negócio na etapa com o nome do evento, e os **carrinhos abandonados** são lidos da loja a cada 15 minutos, com o link que retoma a compra. O pedido herda o negócio do carrinho da mesma pessoa, e a recuperação pelo follow-up funciona igual às outras lojas.

  Os pedidos entram por uma fonte **Nuvemshop** em Webhooks › Receber dados, criada sozinha na primeira venda; ali se troca o funil e a etapa. Para conectar, a instalação precisa do app da Nuvemshop cadastrado no Portal de Parceiros (com a permissão de ler pedidos) e das variáveis `NUVEMSHOP_APP_ID`, `NUVEMSHOP_CLIENT_ID` e `NUVEMSHOP_CLIENT_SECRET`.

  Corrigido: no formato simples usado pelo Wix, Make e Zapier, os eventos `aguardando_pagamento`, `reembolso` e `pagamento_expirado` (entre outros) eram ignorados; agora entram.

- **Painel de atendimento — quem espera, quem está em atendimento e quem foi atendido hoje** Nova tela **Painel de atendimento** no menu (em Análise). São três colunas:

  - **Aguardando atendimento:** quem espera resposta, com o tempo de espera em vermelho e quem espera há mais tempo em cima.
  - **Em atendimento:** as conversas que a equipe ou a IA está atendendo.
  - **Atendidos hoje:** as conversas encerradas desde a meia-noite, no fuso da empresa.

  Dá para filtrar por número de WhatsApp. Clicar numa conversa abre o Inbox nela. A tela se atualiza sozinha. Trazido do produto original; aqui vem sempre ligada.

- **Os avisos com o app fechado passam a funcionar sem configurar nada, porque a instalação e a atualização criam o par de chaves uma única vez** Até aqui, receber os avisos do sistema com a aba ou o app fechado exigia que quem administra o servidor gerasse um par de chaves (VAPID) à mão e o colasse no `.env`. Agora a instalação cria esse par sozinha, e a atualização cria para quem já tinha instalado, sem nenhuma edição. O par nasce uma única vez e nunca é trocado depois, porque trocar desligaria os avisos de todo aparelho já inscrito.

  - Se o `.env` já tem as duas chaves, nada muda.
  - Se tem só uma delas, a atualização não mexe no par e avisa: apague as duas linhas e rode `bash hostgator-setup-kit/update.sh` para o kit criar um par novo. A atualização cria o par mesmo quando não há versão nova.
  - Se a criação falhar, a atualização segue normal e avisa; para tentar de novo, rode `bash hostgator-setup-kit/update.sh`.
  - Instalação acessada por `http://IP`, sem https, continua sem esses avisos: nenhum navegador os entrega fora de conexão segura, e a tela de Notificações diz isso.
  - Servidor montado sem o kit de instalação continua gerando o par à mão (`npx web-push generate-vapid-keys`), como a tela de Notificações explica.
  - O backup não leva o `.env`. Ao restaurar numa VPS nova, leve o `.env` junto para manter o par; sem ele, nasce um par novo. Nos navegadores que permitem conferir a chave, a inscrição se refaz sozinha quando a pessoa abre o sistema; nos outros, se os avisos pararem de chegar, basta religá-los em Notificações.

- **Chatbot — "Pedir para digitar" com várias respostas aceitas e regra própria** O passo **Pedir para digitar** do chatbot ganhou a opção **"Aceitar várias respostas"**, como na Umbler Talk:

  - Cada opção tem um nome e um formato pronto (CPF, CNPJ, e-mail, telefone, número, data, hora, qualquer texto) ou uma **regra própria** (expressão regular), e ganha **uma saída só sua** no quadro do fluxo.
  - A resposta do contato segue pela **primeira opção que bate**, na ordem da lista. Se nenhuma bater, o chatbot pede de novo e, depois das tentativas, segue por "Nenhuma opção".
  - **"Testar opções"** mostra, sem salvar nada, por onde uma resposta de exemplo seguiria.
  - A regra própria tem uma trava: no máximo 200 caracteres, testada nos 100 primeiros caracteres da mensagem, e o editor recusa as regras que poderiam travar o atendimento (por exemplo, um grupo repetido que já tem repetição dentro). O fluxo não liga com uma regra assim.

  Fluxos que já existiam continuam iguais (um formato só por pergunta).

- **Prospecção ganhou arquivar campanha, baixar a lista e "Sua voz nas mensagens", e a primeira mensagem usa mais do que a busca achou** Na tela **Prospecção**:

  - **Arquivar** tira da lista a campanha que falhou ou veio zerada. Nada é apagado: negócios, conversas e empresas continuam onde estão, e ela aparece em **"Ver arquivadas"**. Se a campanha estava enviando, ela é pausada no mesmo clique. **Desarquivar** devolve a campanha pausada; retomar é outro clique.
  - **Baixar lista (N)** baixa uma planilha (abre no Excel) só com as empresas que ainda não receberam mensagem.
  - **Sua voz nas mensagens**: nome, o que você faz e seu diferencial. Vale para todas as campanhas e a IA se apresenta assim na primeira mensagem.

  A primeira mensagem agora pode citar **um** fato da empresa — a nota no Google com o número de avaliações, a rede social (pelo nome) ou se o telefone é celular ou fixo —, em vez de só o nome e o ramo. Sem esses dados, ela não inventa um achado. Isso deixa as mensagens de uma campanha menos parecidas entre si, o que ajuda contra bloqueio no WhatsApp. Sem migration. Trazido do produto original.

- **Prospecção completa — auditoria do site, conferência de WhatsApp, planilha própria e uma campanha por número** A prospecção chega à versão completa do produto original:

  - **Auditoria do site** de cada empresa encontrada: o sistema abre o site, mede se está fora do ar, lento ou sem cadeado, dá uma nota e usa isso como o motivo da primeira mensagem. Dá para ligar ou desligar por campanha, junto com a **prévia da mensagem** gerada antes de enviar.
  - **Escolher quais empresas entram na fila**, marcar e desmarcar, ajustar o ritmo e editar a instrução com a campanha pausada.
  - **Usar a sua própria planilha** (CSV ou Excel) em vez de buscar no Google Maps, com o motivo de cada linha que ficou de fora.
  - **Conferir se o número tem WhatsApp** antes de abordar — módulo opcional, desligado por padrão (Admin › Sistema), porque a pergunta sai do número da empresa.
  - **Uma campanha em andamento por número**, e não mais uma por empresa: dois números podem prospectar ao mesmo tempo.
  - **A opção de parar** ("responda PARAR") vai na 1ª ou na 2ª mensagem, à escolha, com texto próprio.
  - **Arquivo fixo na primeira abordagem** (imagem, vídeo ou PDF), etiquetas no contato, ofertas da campanha, baixar a lista completa com a situação de cada empresa, e a empresa prospectada nasce como Empresa no CRM.

  Tudo continua atrás do módulo "Campanhas e prospecção", desligado por padrão.

- **Prospecção — escolher onde buscar as empresas (Apify, Scavio ou motor próprio)** Na tela da Prospecção, a configuração ganhou "Onde buscar as empresas": a Apify de sempre, a Scavio (Google Maps, com a chave da própria empresa) ou o motor de busca próprio da instalação, que não precisa de chave. A busca volta no idioma da empresa. Quem não escolher nada continua na Apify, sem mudança nenhuma. A prospecção segue dentro do módulo de disparo em massa, desligado por padrão.

  Para usar o motor próprio, quem administra a instalação preenche `PROSPECTING_LOCAL_HTTP_URL` no `.env` (vazio = desligado). Nenhuma variável nova é obrigatória.

- **Prospecção entende "não tenho interesse" e "fala comigo depois"** Quando alguém abordado pela prospecção responde **"não tenho interesse"** (na própria conversa da prospecção, dentro da janela de resposta dela), o CRM agora registra a recusa de ofertas no contato, encerra os follow-ups daquela prospecção e não recria o card no funil. A pessoa continua podendo comprar: se ela voltar semanas depois querendo o produto, o card nasce normalmente.

  Quando a resposta é um adiamento (**"agora não, me chama mês que vem"**), em vez de recusa o CRM cria uma **tarefa de retomada** para o responsável pela conversa e encerra os follow-ups automáticos — quem decide a hora de voltar é uma pessoa.

  Fora de conversa de prospecção, "não tenho interesse" não faz nada sozinho: só o pedido explícito para parar de receber mensagens continua bloqueando o contato.

- **Dois agentes no mesmo número, cada um com o seu público** Na tela do agente, em "Quando ele atende", há agora a seção **Público do agente**. Você escolhe quem ele atende pelas etiquetas do contato, pelos funis em que ele tem negócio aberto e pela origem do contato (WhatsApp, prospecção, site, anúncio…). Assim, um agente de vendas e um agente de pós-venda podem dividir o mesmo número: atende o primeiro, na ordem de prioridade, que aceitar o contato. Se nenhum aceitar, a IA não responde e a mensagem fica na caixa de entrada para uma pessoa. Em branco, o agente atende todo mundo, como antes.

- **Ver quem mais da equipe está com a conversa aberta** No topo da conversa aparecem as iniciais de quem mais da equipe está com ela aberta naquele momento, como os "observadores" da Umbler Talk ("Quem está vendo esse chat"). Assim duas pessoas não respondem o mesmo cliente ao mesmo tempo.

  - A lista é ao vivo: quem fecha a conversa some na hora. Nada fica gravado.
  - Em **Configurações › Conversas**, a opção **"Ocultar administradores da lista de quem está visualizando a conversa"** deixa o administrador ver a conversa sem aparecer para a equipe.

- **Reatribuição automática — tirar da conversa o atendente que está offline** Como na Umbler Talk:

  - Em **Equipe › Atendimento**, cada atendente ganhou a coluna **"Reatribuição"**:
    - **Desligada** (padrão);
    - **Quando estiver offline**: se o contato escreve e o atendente está indisponível, ele sai da conversa;
    - **Sempre**: sai a cada mensagem nova do contato.
  - Em **Configurações › Conversas**, a empresa escolhe o que acontece depois:
    - a conversa fica disponível para outro atendente (a distribuição escolhe quem pega);
    - ou um chatbot (com "Iniciar manualmente") começa na conversa.
  - A conversa ganha uma nota explicando o que aconteceu. Grupos e conversas com o agente de IA não entram.

  Nada a fazer na atualização: o `update.sh` cria a coluna nova (migration 0514), e quem já tem atendentes continua com "Desligada".

- **Desempenho — quadro "Por canal" (atendimentos e tempo de resposta por número)** O Desempenho ganhou o quadro "Por canal": para cada número de WhatsApp, quantas conversas foram atribuídas, o tempo médio da primeira resposta de uma pessoa e quantas ficaram sem resposta. Respeita o filtro de atendente e a janela de 30 dias da tela.

- **Respostas rápidas com foto e áudio, em grupos, e como botões em cima do campo de mensagem** Em **Respostas rápidas** dá para cadastrar, além do texto, **até 5 imagens e um áudio**. Também dá para organizar as respostas em **grupos** (por exemplo "Vendas" e "Suporte") e mudar a ordem arrastando.

  No Inbox, as respostas aparecem como **botões em cima do campo de mensagem**; os grupos abrem uma lista. O atalho `/` continua funcionando. Ao escolher uma resposta com imagem, a prévia abre com a foto e o texto já escrito como legenda; o atendente confere e clica em Enviar. Com várias mídias, elas aparecem uma por vez. Nada sai sem o atendente ver.

  Quem já tinha respostas rápidas continua vendo tudo igual: sem grupo, na mesma ordem e na barra. Cada resposta pode ser tirada da barra e continuar no atalho `/`. Migration 0521. Trazido do produto original.

- **A limpeza automática de mídia antiga ganha um interruptor, e a conversa avisa quando a mídia foi apagada** A limpeza que apaga a mídia das conversas (fotos, áudios, documentos) com mais de N dias **continua ligada** em todas as empresas: nada muda para quem atualiza. O que entra é o controle e o aviso. Em **Configurações › Empresa**, o interruptor **Limpeza automática de mídia antiga** mostra "Ligado: apaga a mídia com mais de N dias" e permite desligar; para ligar de novo, a tela pede confirmação. Quando a mídia de uma mensagem é apagada, a conversa mostra "Mídia apagada pela política de retenção (N dias)" em vez de um erro, a transcrição do áudio sai junto, e o sistema não tenta buscar o arquivo de novo no WhatsApp. O anexo de uma nota interna também passa a respeitar a idade. Enquanto a empresa tem um pedido de LGPD em andamento, a limpeza dela fica pausada. O piso de 30 dias vale mesmo com valor menor gravado no banco.

- **A lista da Inbox mostra o setor de cada conversa** Na lista de conversas da Inbox (inclusive na aba **Fila**), a conversa que está num setor mostra o nome dele ao lado das etiquetas. Assim dá para ver de relance de quem é a vez. O filtro por setor, que já existia, continua no mesmo lugar.

- **Setores de atendimento — a conversa vai para o setor certo e só os membros dele a recebem** A equipe pode ser dividida em setores (Vendas, Suporte, Financeiro…) em **Configurações › Setores**, com quem atende em cada um. Gerente ou administrador cria, edita e exclui.

  - **Inbox:** o Transferir ganha a aba **Setor**, que manda a conversa para a fila do setor (se o responsável atual não for do setor, ela volta para a fila) ou a tira do setor. O cabeçalho mostra o setor, e a barra de filtros ganha o filtro por setor, que vale também para os números das abas.
  - **Distribuição:** conversa com setor só é entregue a membros dele; o rodízio, a capacidade e o horário de cada pessoa continuam valendo.
  - **Chatbot:** "Transferir para a equipe" ganha **Para quem** (equipe toda ou um setor), e o passo novo **Setor da conversa** decide o caminho pelo setor atual.

  Excluir um setor não apaga conversa: elas só perdem a marca. Nada muda para quem não cria setores. A atualização aplica a migration 0496 pelo `update.sh`, sem ação manual.

- **Contatos — sincronizar a agenda do celular do número conectado** Na tela de Contatos há um botão novo, **Agenda do celular**. Ele traz para o CRM os contatos que estão salvos no celular do número conectado (só números pareados com o aplicativo do WhatsApp), até 500 por vez; se a agenda for maior, o botão **Continuar de onde parou** segue do próximo contato, sem repetir ninguém. Quem já está no CRM não vira duplicata, e quem pediu para ser apagado (LGPD) não volta pela agenda. Os contatos novos entram com a origem "Agenda do celular". Para o WhatsApp entregar a agenda, a opção **Guardar o histórico anterior à vinculação** do número precisa estar ligada; se não estiver, a tela explica. O banco ganha a atualização 0560, que o `update.sh` aplica sozinho.

- **Tarefas dentro do card do negócio, com responsável, e o selo de pendências no quadro** Até aqui a tarefa só nascia na tela de Tarefas, que não pergunta de qual negócio ela é — na prática toda tarefa ficava avulsa, e as presas a um negócio só vinham de automação. Agora o dossiê do negócio (o painel que abre ao clicar no card) ganha a seção **Tarefas**, entre o contato e a linha do tempo: o botão **Nova tarefa** cria a tarefa já presa àquele negócio (e ao contato dele), e dali mesmo dá para concluir, reabrir, editar e apagar. O formulário de tarefa ganha o campo **Responsável**, com as mesmas pessoas que podem receber uma conversa; quem cria pelo card já nasce como responsável. No quadro, o card mostra um selo discreto com as tarefas em aberto daquele negócio, em vermelho quando alguma passou do prazo — sem crescer o card. Na tela de Tarefas, cada linha diz de qual negócio é a tarefa, com atalho para ele, e quem é o responsável. O servidor passou a recusar um responsável que não faz parte da equipe (antes qualquer id era aceito). Criar e mexer em tarefa continua sendo do papel `agent` para cima; `viewer` vê. Nenhuma mudança de banco.

  Contribuição de @profpeque.

- **Telefone oculto — esconder o número dos contatos de alguns atendentes** Como o "Ocultar número de telefone" da Umbler Talk: em **Equipe › Atendimento**, a coluna **"Telefone dos contatos"** marca, por atendente, se ele vê o número (**Visível**) ou não (**Oculto**). Gerente e administrador veem sempre.

  - Para quem está "Oculto", todo número de contato aparece mascarado — `+55•••••••••88` — na conversa, na lista de contatos, no funil, na agenda e no histórico baixado. O código do país e os dois últimos dígitos ficam, para reconhecer o contato.
  - No cadastro do contato, o campo do telefone fica só de leitura para ele (o número verdadeiro nunca é trocado pelo mascarado).
  - Limite conhecido: a conexão do tempo real usa um acesso ao banco que fica no navegador; uma pessoa com conhecimento técnico conseguiria, com ele, ler o número direto do banco. A tela e todas as rotas do sistema mascaram.

  Nada a fazer na atualização: o `update.sh` cria a coluna nova (migration 0517), e ninguém começa oculto.

- **Troca de plano pela tela (Essencial ↔ Impulso)** Em **Configurações › Plano e cobrança** o administrador troca de plano sozinho, com a regra das ferramentas do mercado: para **subir** do Essencial para o Impulso, paga a diferença proporcional aos dias que faltam no período já pago (por PIX, boleto ou cartão, no link do Asaas) e o Impulso entra assim que o pagamento é confirmado; as renovações seguintes já vêm com o valor do Impulso. Para **descer**, o plano atual continua liberado até o fim do período pago e o próximo período vem com o valor menor — sem devolução e sem apagar nada do que já existe. No período de teste a troca vale na hora. Diferença abaixo de R$ 5 não é cobrada. A tela mostra o valor e a data antes de confirmar, e dá para desistir de uma troca em andamento. O Escala continua sob consulta. Requer a página de vendas atualizada (é o webhook dela que aplica o upgrade pago).

- **Variáveis da empresa ({{empresa.endereco}}, {{empresa.pix}}…)** Como as "Variáveis da organização" da Umbler Talk: em **Configurações › Variáveis da empresa**, guarde uma vez o que se repete nas mensagens — endereço, chave Pix, horário, link do catálogo — e use `{{empresa.nome_da_variavel}}`:

  - nas mensagens, links e botões de todos os chatbots (e no WebHook: URL, cabeçalhos e corpo personalizado);
  - nas respostas rápidas do campo de mensagem;
  - no teste do chatbot, que já mostra o valor.

  Mudou o endereço? Troque o valor e salve: todas as mensagens passam a mandar o novo na hora. O painel de ajuda de cada passo do chatbot lista as variáveis que existem.

  Nada a fazer na atualização: as variáveis ficam nas configurações da empresa, sem tabela nova.

- **Vendas por campanha — Facebook e Instagram, Google Ads, TikTok Ads, Pinterest Ads e Taboola Ads** Tela nova em **Análise › Vendas por campanha** (gerente e administrador): para os contatos que chegaram nos últimos 7, 30 ou 90 dias, de qual campanha cada um veio e o que virou no funil — contatos, negócios, quantos avançaram no funil, vendas, faturamento e taxa de venda —, agrupado por plataforma. A origem é o primeiro toque que o CRM já grava: anúncio de clique para o WhatsApp da Meta, clique do Google Ads e o link rastreável com UTM, que agora reconhece TikTok, Pinterest e Taboola. Contatos sem origem aparecem em "Sem campanha rastreada", para mostrar o quanto do atendimento não está sendo medido.

  Em **Configurações › Conversões › Links**, cada link rastreável mostra o endereço pronto para Facebook e Instagram, TikTok Ads, Pinterest Ads e Taboola Ads, com o marcador que cada plataforma troca pelo nome da campanha no clique. Marcador que chega sem ser trocado (clique de teste fora do anúncio) não vira nome de campanha.

- **Automações e webhooks — novos gatilhos "negócio ganho" e "negócio perdido"** Em Automações, dá para criar uma regra que dispara quando um negócio é **ganho** ou **perdido** — por exemplo, para avisar o seu sistema de fora (ação "Chamar webhook"), marcar uma etiqueta ou criar uma tarefa. O envio leva o negócio (com o motivo do ganho ou da perda) e o contato. Nada a fazer na atualização.

### Alterado

- **Camada comercial opcional — assinatura obrigatória e cota de agentes de IA por plano** Com `EXIGIR_ASSINATURA=true` (desligado por padrão — quem não vende planos não precisa fazer nada), organização sem assinatura, com o teste de 7 dias vencido ou com pagamento atrasado passa a ver só a tela `/assinatura` (escolher plano, cobrança, exportar os dados e a própria conta), e o agente deixa de responder no WhatsApp antes de chamar qualquer modelo. O super-admin e a sessão de suporte passam. A mesma chave liga os bloqueios por plano que já existiam (recursos, WhatsApp, funis e atendentes); desligada, nenhum deles se aplica. Criar ou duplicar agente de IA respeita a cota do plano: Essencial 1, Impulso 3, Escala sem limite (arquivar libera a vaga). O botão "Escolher plano" leva a `PAGINA_DE_PLANOS_URL` com a organização na URL.

- **O cadastro pede o seu nome, e o nome do negócio fica para o onboarding** A tela de criar conta passa a pedir "Seu nome" no lugar de "Nome da empresa", igual ao cadastro por convite. O nome do negócio continua sendo perguntado logo depois, no onboarding ("Como se chama o seu negócio?"), que é o mesmo caminho de quem entra com Google. O nome informado serve de nome provisório da empresa até o onboarding trocá-lo.

- **Empresa de IA, modelo, chave e freios do agente ficam só com o super-admin** Na tela do agente, os cartões "A inteligência que ele usa" e "Freios de segurança" (e a escolha de modelo do papel de organizar) só aparecem para o super-admin da plataforma. Para os demais, o agente usa o provedor e o modelo da plataforma (`PLATAFORMA_IA_PROVEDOR`, padrão `openai`; `PLATAFORMA_IA_MODELO`, padrão `gpt-5.4-nano`) com a chave da instalação, e o servidor ignora esses campos vindos de quem não é super-admin. Sem a chave do provedor no `.env`, o cliente vê "A inteligência artificial ainda não está pronta nesta conta".

- **Campanhas e prospecção fria viram módulo opcional, desligado por padrão** Quem administra o servidor ganha em Sistema › Módulos opcionais a chave "Campanhas e prospecção (disparo para quem não chamou)", desligada por padrão. Desligada, as telas de Campanhas e Prospecção, os itens do menu e as rotas da API somem (404), e os crons de campanha e de prospecção não enviam nada — inclusive a campanha que estava rodando. Nenhum dado é apagado: religar devolve tudo como estava. Os follow-ups continuam, porque falam com quem já conversou com a empresa.

  Motivo: com o WhatsApp conectado por QR code, mandar mensagem para quem não pediu é o que mais derruba número.

  O catálogo de planos também muda: Essencial passa a aceitar um atendente e um número de WhatsApp, a agenda entra em todos os planos e o Escala pede no mínimo cinco atendentes.

- **Instalação e atualização usam as imagens deste fork** O instalador, o atualizador e os padrões do `docker-compose.prod.yml` passam a usar as imagens publicadas por este repositório (`ghcr.io/andrewsmorais/...`) em vez das do projeto original — antes, o `update.sh` trocava o produto deste fork pela imagem do upstream.

- **Logo próprio nas telas de acesso respeita o tamanho do arquivo, até 80 px de altura** O logo da marca própria nas telas de entrada, cadastro e recuperação deixa de ter altura fixa de 40 px. Um logo grande passa a ocupar até 80 px de altura (no máximo 192 px de largura), mantendo a proporção. Um logo com menos de 40 px de altura natural deixa de ser ampliado e passa a aparecer **menor** do que antes, no tamanho do arquivo: para ter o logo maior, suba em Marca (`/admin/marca`, a marca da instalação, que é a que as telas de acesso usam) um arquivo com pelo menos 80 px de altura. O logo padrão do produto, usado quando não há marca própria, não muda. Não exige ação para quem não quiser trocar o arquivo.

  Contribuição de @vitorlacerdadigital (#1858).

- **O agente encerra o atendimento sem a chamada extra à IA depois da última mensagem** Depois de responder ao cliente, o agente chamava a IA mais uma vez só para ela dizer "terminei" — uma chamada inteira que não produzia nada e custava tokens. Agora, quando a própria IA marca a mensagem como a última do turno e ela não promete nada que ainda falta fazer (chamar alguém da equipe, agendar um retorno, conferir a agenda), o atendimento termina ali. Se a mensagem promete uma dessas ações, a IA continua até cumpri-la, como antes. Vale só para resposta a mensagem do cliente. Para voltar ao comportamento antigo, use `AGENT_STOP_AFTER_FINAL_SEND=off` no `.env`.

- **Instalação parada consulta muito menos o banco** As rotinas automáticas que rodam de minuto em minuto (distribuição de conversas, mensagens presas, sonecas, devolução de atendimento, Google Agenda, reenvio de webhooks, importação de histórico, lembretes e outras) perguntavam ao banco a cada batida só para descobrir que não havia nada a fazer. Agora uma única consulta, renovada a cada 30 segundos, diz quais delas têm trabalho, e as outras encerram na hora. Numa VPS com o Supabase do plano grátis, isso economiza boa parte da cota de requisições. Se a consulta falhar, tudo roda como antes.

- **A contratação e as permissões acompanham o plano da organização** O catálogo Essencial, Impulso e Escala passa a orientar os recursos comerciais,
  as vagas de atendentes humanos e os novos canais e funis. Uma consulta de cobrança
  indisponível informa a falha sem tratar o cliente como se tivesse recursos
  ilimitados. Agentes de IA não ocupam vagas humanas; os dados e históricos continuam
  preservados. Cancelamento mantém o período já contratado e não desfaz suspensão.

  A página de vendas usa o mesmo cálculo no formulário e no servidor, incluindo
  quantidade e valor completo do ciclo. A assinatura só é liberada após a criação
  externa confirmada; confirmação de pagamento, atraso e contestação têm tratamentos
  distintos. Esta entrega não executa migrations nem publica a aplicação.

- **Planos — Escala direto no checkout, recursos novos distribuídos por plano, extras cobrados à parte e e-mail da troca de plano** Os **três planos** (Essencial, Impulso e Escala) agora se contratam pela página de vendas, com 7 dias grátis no cartão de crédito (no Pix ou boleto a primeira cobrança é na hora), e liberam sozinhos o que o card promete. O Escala virou pacote fechado (6 números, 3 agentes, 3 chatbots, 6 funis, 6 usuários) e entra na **troca de plano pela tela**, nos dois sentidos. Quem precisa de mais do que o Escala continua podendo receber uma proposta, ativada pelo painel do dono.

  Recursos que passam a depender do plano: **IA respondendo em grupos** e **automações avançadas** (gatilho de negócio ganho ou perdido, mensagem escrita pela IA, e-mail, aviso à equipe e mídia) a partir do Impulso; **Jev** e **esconder o telefone do cliente** no Escala. O que já estava ligado num plano menor para de funcionar sem ser apagado, e volta se a empresa subir de plano. Desligar continua livre em qualquer plano.

  **Prospecção, ligações por IA (com o Cold Call) e respostas em nota de voz** viraram extras cobrados à parte: não fazem parte de nenhum plano e só funcionam na empresa em que o dono da plataforma os liga, em Admin › Organizações.

  Na **troca de plano**, o cliente recebe um e-mail no ato do pedido (a descida diz a data em que vale; a subida traz o valor e o link da diferença) e outro quando a troca vale. A descida passa a valer na data certa mesmo sem a renovação paga, e o e-mail de "plano reduzido" sai nesse dia.

  Os **limites de cada plano** (números de WhatsApp, funis, agentes, chatbots ligados e pessoas da equipe) também passam a ser conferidos **dentro do banco**: quem tentar gravar direto, sem passar pelas telas, é barrado do mesmo jeito.

  Os e-mails de cobrança (boas-vindas, plano, troca, reembolso e cancelamento) só podem ser disparados pelo próprio servidor: um usuário logado não consegue mais forjar um e-mail de "reembolso confirmado". E a resposta em nota de voz confere o extra de novo na hora de enviar: com o extra desligado, a resposta sai em texto.

- **Planos liberam exatamente o que a página de vendas promete — e um chatbot por número** Com `EXIGIR_ASSINATURA=true`, cada plano libera o que o card da página promete, nada mais e nada menos. Essencial: 2 números de WhatsApp, 1 agente de IA, 1 chatbot ligado, 2 funis e 2 usuários. Impulso: 4, 2, 2, 4 e 4, mais chatbot avançado (webhook, condições da conversa, aguardar, distribuir, bloquear e excluir contato, acionar outro fluxo, início por automação), follow-up automático, agente que organiza o CRM, comandas e propostas, e os painéis de desempenho. Escala: a partir de 6, 3, 3, 6 e 6, ativado pelo dono da plataforma em Administração › Organizações depois da proposta, com os números combinados (migration 0492, `subscriptions.limites_personalizados`). A cota da equipe passa a ser de usuários do plano, não de atendentes contratados. Ligar um chatbot que responde mensagens agora desliga só o que atende o MESMO número: cada número tem o seu chatbot de entrada. Quem muda para um plano menor não perde nada do que já criou; só não cria mais até voltar ao limite.

- **O checkpoint e a abertura do turno saem de inbound-turn.ts para um módulo próprio em abertura/** O arquivo inbound-turn.ts, que concentra o turno de recepção, passou a delegar a dois módulos novos dentro da mesma pasta: abertura/checkpoint.ts guarda o schema do checkpoint, o tipo da linha, a instrução de fechamento, a leitura e a gravação; abertura/ritual.ts guarda o ritual de abertura do turno (ritualBlocks e buildOpeningMessage). O inbound-turn.ts continua importando e reexportando esses símbolos, então quem já os busca por ele — os testes, o follow-up, a resposta de caso, o preview — continua achando os mesmos objetos, sem mudança de comportamento e sem mudança de caminho. A extração é a primeira das três que a issue #636 pede, feita com git mv para o histórico do arquivo acompanhar o módulo novo. Não há ação para quem opera a VPS.

  Contribuição de @webtecnica (#1861).

- **Roteiro de perguntas já concluído não recomeça para o mesmo cliente, a não ser que o roteiro permita** Um roteiro de atendimento que o cliente já respondeu até o fim não volta a fazer as mesmas perguntas quando ele repete a palavra-gatilho, nem quando um roteador de intenção ou o fim de outro roteiro aponta para ele de novo. Antes, repetir a palavra reabria um cadastro já feito. A palavra-gatilho passa a valer para o próximo roteiro que o cliente ainda não concluiu.

  Cada roteiro pode escolher o contrário: no início do roteiro, a opção **Pode recomeçar para quem já concluiu** faz ele começar de novo, útil para roteiros que se repetem, como agendamento. A opção nasce desligada, inclusive nos roteiros que já existem: quem dependia de um roteiro que recomeça precisa ligá-la nele. Um roteiro encerrado por prazo ou interrompido não conta como concluído e pode começar de novo. Não há mudança no banco.

  Contribuição de @vgamkt (#1130).

- **Temas claro e escuro em violeta e revisão dos textos de IA** O CRM e as telas de acesso usam a referência visual fornecida pelo proprietário:
  fonte Plus Jakarta Sans local, superfícies claras ou escuras, navegação em violeta,
  cartões arredondados e controles com estados de foco. Os módulos e dados existentes
  continuam na mesma navegação. Os textos da área de IA usam “Agentes de IA” e
  português consistente, preservando o dicionário em espanhol.

  O seletor de tema considera o tema efetivo do sistema. Tooltips de gráficos usam
  cores válidas nos dois temas, e Inbox e Kanban descontam a altura do cabeçalho.

- **O tronco SIP da instalação só serve a outras empresas quando o servidor autoriza** O tronco SIP configurado no servidor (`VOIP_TRUNK_ENDPOINT`) era usado por qualquer empresa da instalação que não tivesse tronco próprio — numa instalação com várias empresas, uma delas ligava pela conta SIP de quem paga o servidor, sem ninguém ter autorizado; e podia cadastrar um número do servidor e passar a receber as ligações dele.

  Agora o tronco da instalação vale sozinho só quando a instalação tem uma empresa (o caso comum). Com mais de uma, cada empresa usa o tronco que configurou em Configurações › Telefonia, e o da instalação — para ligar ou para cadastrar número — só entra para as demais se o servidor disser que é compartilhado. O mesmo número pode ser cadastrado uma vez por tronco (antes era uma vez na instalação inteira, e quem cadastrava primeiro tirava o número das outras empresas). Quem tem tronco próprio cadastra os números nele: esses números só recebem ligação que chega pelo tronco da própria empresa, e o número de saída do servidor (`VOIP_DEFAULT_CALLER_ID`) deixa de ser enviado nas ligações feitas pelo tronco próprio.

- **O passo do WhatsApp abre direto no QR code, com vídeo opcional acima** No onboarding, o passo do telefone agora abre já gerando o código para ler com o celular, sem a pergunta das três formas. A API oficial da Meta e o provedor parceiro continuam a um clique, em "Escolher outra forma". Acima do código pode aparecer um vídeo curto que explica a conexão.

  Duas variáveis novas no `.env`, ambas opcionais: `ONBOARDING_WHATSAPP_QR_DIRETO` (padrão `true`; `false` devolve a pergunta como primeira tela) e `ONBOARDING_WHATSAPP_VIDEO_URL` (endereço https de um .mp4/.webm ou de embed; vazio = sem vídeo).

### Corrigido

- **Segurança — quem ligou a verificação em duas etapas confirma o código antes das ações de administrador** Quem tem a verificação em duas etapas ligada e entrou só com a senha (sem o código do celular) não conseguia mais nada perigoso pela maioria das telas, mas algumas ações de administrador ainda passavam: dados da empresa, menu lateral, bloqueio da caixa de mensagem, funis, regra de verificação da equipe e ligar/desligar a Nuvemshop. Agora elas pedem o código antes. O painel da plataforma também passa a pedir o código para quem tem a verificação ligada, mesmo quando ela não é obrigatória.

- **O agendador de tarefas voltou a subir** Um comentário com aspas na lista de tarefas automáticas, que entrou em 19/11/2026, fazia o agendador (`scheduler`) parar logo ao subir: em quem atualizasse, follow-ups, campanhas, avisos e limpezas deixariam de rodar. O comentário foi corrigido e um teste agora executa o script de verdade e confere que todas as tarefas são gravadas. Não é preciso fazer nada na VPS além da atualização normal.

- **Segurança — correções da auditoria de 14/11 (o que entrou desde a comparação com a Umbler)** Uma auditoria de segurança releu tudo o que entrou desde a comparação com a Umbler Talk. Nada grave; o que apareceu foi corrigido:

  - **Telefone oculto**: um atendente marcado como "Oculto" conseguia voltar a ver os números trocando um cookie do navegador. Agora o cookie não decide nada, e qualquer falha na conferência esconde o número (migration 0519).
  - **Chatbot — regra própria**: regras com muitas partes opcionais (`?`) ou faixas largas (`{0,99}`) podiam travar o atendimento de todas as empresas. Elas passam a ser recusadas ao salvar. Um fluxo antigo com uma regra dessas não casa mais com nada naquele passo: abra o fluxo e simplifique a regra.
  - **Chatbot — WebHook**: a resposta do outro servidor é lida só até 64 KB; antes era lida inteira e cortada depois.
  - **Importar .vcf**: um arquivo montado para isso podia parar o servidor por minutos. A leitura ficou proporcional ao tamanho do arquivo.
  - **Arquivos de mídia**: o caminho de um arquivo enviado, encaminhado ou salvo como figurinha não aceita mais `..` nem caracteres que mudam o destino.
  - **Figurinhas**: imagens com mais de 16 megapixels são recusadas antes de gastar o servidor.
  - **Chat no site**: teto de conversas novas e de mensagens por chat (além dos limites por visitante), leitura do pedido com tamanho máximo, site sem cadeado (http) fora da lista de sites permitidos, e a conversa de um visitante cujos dados foram apagados (LGPD) não reabre.
  - **Mensagem agendada**: não sai mais se quem agendou perdeu o acesso à conversa.
  - **Planilha de estatística do chatbot**: texto que começa por `=`, `+`, `-` ou `@` não vira fórmula.

  Também mudou de lugar: o **Chat da equipe** saiu do menu lateral (que estava cheio) e virou um botão no topo, ao lado do sino, com o número de mensagens não lidas.

  Nada a fazer na atualização.

- **Segurança — correções da auditoria de 18/11 (atualização do sistema, mídia, agenda, conversas e planilhas)** Uma auditoria de segurança releu o que entrou desde a de 14/11. O que apareceu de mais grave foi corrigido:

  - **Mídia recebida pelo WhatsApp**: o endereço de um arquivo que chegava pelo WAHA era seguido sem conferência; agora só se busca no armazém de arquivos da própria sessão do WAHA, e o arquivo é servido de volta sem poder rodar como página.
  - **Atualização do sistema (Configurações › Sistema)**: pedir atualização agora exige o dono do servidor com acesso completo (o acesso "somente leitura" de suporte não pede mais) e, quando há verificação em duas etapas, a sessão que a provou.
  - **Agente de atualização da VPS**: ele só instala a versão publicada que ele mesmo consultou, e só volta para a versão de onde a instalação veio. Antes, um pedido vindo do app podia escolher qualquer versão antiga, inclusive uma que nunca foi publicada.
  - **Avisos de agendamento**: só quem pode mexer na agenda gera o aviso, e só de mudança que aconteceu — um "cancelado" de horário que continua de pé é recusado, e a mesma mudança não sai duas vezes (migration 0554).
  - **Conversa privada**: quem foi chamado para ajudar numa conversa privada lê e responde, mas não fecha, não transfere e não muda o setor dela (migration 0555).
  - **IA e setor**: a IA só muda o setor da conversa que ela está atendendo naquele momento.
  - **Importar planilha (.xlsx) na prospecção e no import de empresas**: um arquivo montado para isso podia travar ou derrubar o servidor de todas as empresas. A leitura ficou proporcional ao tamanho do arquivo, com teto no que é descompactado e na largura das linhas.
  - **Contato "pessoal" e "sempre atendimento humano"**: as duas marcas só mudam pela rota própria (um atendente não consegue mais desligá-las direto no banco); nenhum envio que não seja de uma pessoa sai para esses contatos (IA, automação, chatbot, token de servidor e campanha); ao juntar duas fichas a marca da que sai passa para a que fica; e tirar o número ou apagar uma ficha marcada passa a exigir gerente (migrations 0556 e 0557).
  - **Recusa de marketing**: a recusa gravada pela ficha do contato também vale para automações e campanhas, como já valia na prospecção.
  - **Telefone da ficha**: só quem vê todas as conversas da ficha acrescenta ou troca o telefone dela; e a resposta só segue por `@lid` enquanto ele ainda estiver ligado à ficha.
  - **Exportar contatos e auditoria em CSV**: texto que começa com `=`, `+`, `-` ou `@` sai como texto, e não como fórmula da planilha.
  - **Mídia e LGPD**: se a mensagem é anonimizada enquanto a foto está sendo guardada, a foto não volta e o arquivo é apagado.
  - **Avisos de agendamento**: o histórico (que guarda o telefone do dono) só é lido por administrador.
  - **Importar contatos**: um e-mail gigante numa célula podia travar o servidor por minutos; e-mail com mais de 254 caracteres é recusado antes da conferência.

  Nada a fazer na atualização. As migrations 0554 a 0557 entram sozinhas pelo `update.sh`. Na primeira volta de versão depois desta atualização, o agente descobre de onde a instalação veio pelo histórico do git; a partir da seguinte, pelo arquivo que o `update.sh` passa a gravar.

- **Webhooks de entrada e de saída voltam a funcionar, e a anonimização de conta inteira não pula contatos** O nome da marca, com espaço, tinha ido parar no nome de dois cabeçalhos HTTP e do cookie do modo suporte. Nome de cabeçalho e de cookie não aceitam espaço: todo webhook de entrada respondia 500, porque a leitura do cabeçalho lançava erro, e o de saída nem saía, porque o `fetch` recusa o nome antes de enviar. Os nomes agora são `X-ChatAI-Event`, `X-ChatAI-Signature` e o cookie `chatai-impersonate`. Como o nome antigo nunca chegou a funcionar, nenhuma integração dependia dele.

  A anonimização de uma organização inteira (pedido LGPD de escopo `tenant`) paginava por deslocamento sobre os contatos ainda não anonimizados. Como cada lote saía do filtro, os lotes seguintes pulavam contatos: com 250, ficavam 100 sem anonimizar e a conta era marcada como anonimizada. Agora o laço usa cursor de id e alcança todos. O status `pending_review`, que os workers LGPD já gravavam e o banco recusava, passa a ser aceito (migration 0483).

- **Segurança — a Captação confere melhor quem manda e o que é cada envio** Ajustes na Captação, vindos da auditoria de segurança de 21/11/2026:

  - Quando a fonte tem segredo e o sistema não consegue lê-lo naquele momento, o envio agora é recusado com "tente de novo" (as lojas reenviam sozinhas) e aparece no histórico da fonte. Antes ele entrava sem conferir a assinatura.
  - Um aviso de venda só atualiza o negócio criado pela mesma fonte. Antes, um envio para outra fonte da mesma empresa podia mudar valor, link e etapa de um negócio que não era dela.
  - O `?plataforma=cartpanda` na URL, sozinho, não transforma mais um formulário em aviso de loja. A CartPanda com evento de venda, as outras lojas e o formato ChatAI com evento continuam valendo em todos os planos. Formulários, RD Station e Respondi seguem sendo do plano Impulso.
  - Um aviso cujo pedido já pertence a outra fonte da mesma empresa é recusado com uma resposta que a loja não reenvia, e aparece no histórico da fonte. Quando a Nuvemshop recria a fonte dela (porque a antiga foi apagada), os negócios da antiga passam para a nova. Se o banco falhar na hora de conferir, a resposta é "tente de novo". Aviso da CartPanda sem venda (pedido enviado, entregue) é ignorado em silêncio no Essencial, sem a loja desligar o webhook.
  - No formato do Wix sem número de pedido, um carrinho abandonado novo da mesma pessoa, depois de uma compra, vira um negócio novo, em vez de sumir.

- **O guardião do espanhol reprova t() sobre o que o operador digitou** A catraca de i18n passa a reprovar `t()` aplicado sobre dado que o operador
  digitou — parâmetro livre de função, não chave de tradução. Foi o defeito do
  PR 600: "Retorno" virando "Seguimiento". Dado de operador não é chave de
  dicionário, traduzi-lo muda o dado na tela.

  - 39 sítios reais (35 pares arquivo + expressão) congelados em
    `DADO_DO_OPERADOR_CONGELADO`, cada entrada com razão escrita; a lista só
    encolhe: entrada que deixa de casar com sítio é vermelho.
  - Literal, tabela de módulo e wrapper passa-adireto seguem passando: nenhuma
    tela legítima começa a reprovar.
  - Os cegos A e B da issue 603 ficam como próximo passo desta mesma entrega.

  Contribuição de @webtecnica (#1867).

- **Códigos de recuperação da verificação em duas etapas voltam a funcionar, guardados só pelo servidor** Os códigos de recuperação (os 10 códigos para entrar quando se perde o celular) eram gravados de um jeito que a tela de entrada nunca encontrava: nenhum funcionava. Agora são gravados e conferidos do mesmo jeito, com o segredo da instalação, e só o servidor lê e grava a tabela. Cadastrar uma segunda verificação também passa a pedir o código atual. A tela de Segurança avisa quem ficou sem códigos válidos.

- **Segurança — filtro de etiqueta e endereço de contato inválido não derrubam mais a rota** O teste de entradas estranhas (schemathesis) achou mais dois jeitos de a lista e a edição de contatos responderem "erro interno" (500):

  - filtrar contatos por uma etiqueta com aspas, vírgula ou chave: o filtro agora protege o texto da etiqueta;
  - pedir um contato por um endereço que não é um identificador válido: agora a resposta é "não encontrado" (404).

  Nada a fazer na atualização.

- **Incluir credencial só confirma depois que o servidor salvou** A inclusão de uma credencial agora informa que está salvando enquanto aguarda o servidor. A confirmação de gravação aparece somente após a resposta de sucesso; uma falha mantém o formulário aberto com os campos preenchidos.

- **Segunda rodada da auditoria de segurança — permissões, LGPD e telemetria** A segunda rodada da auditoria olhou telefonia SIP, telemetria, cópias derivadas das conversas, configuração do motor de IA, prompt do agente e LGPD, e fechou as portas que reproduziu:

  - **Quem só lê não muda mais o comportamento da IA.** A configuração do prompt (camadas de playbook, skills), a tabela de promessas, o texto de aviso da primeira mensagem, a memória do agente e as propostas de melhoria passaram a ser escritas só pelo servidor; follow-up, botões do número e números de telefone, só por gerente. Antes, um usuário com papel de leitor conseguia, falando direto com a API do banco, publicar texto que ia para o prompt de todo atendimento ou mandar mensagem pelo WhatsApp da empresa. Mensagens também: pelo login, só atendente para cima grava, e nunca em nome da IA ou da automação — nem transformando depois uma mensagem em automática ou devolvendo-a à fila de reenvio; e o texto só pode ser editado na mensagem que a própria equipe enviou — o que o cliente escreveu e o que a IA já mandou não se reescreve, não se reordena e não se cria pelo login (nem virando a conversa em grupo por um instante), porque é o histórico que o agente lê; avisos da Central, saúde do número, o estado do funil da IA e as demandas (cujo desfecho o agente lê como histórico) passaram a ser escritos só pelo servidor, e a linha do tempo do negócio só recebe registro de atendente para cima, em nome de si mesmo; a aprovação da proposta da IA só é registrada pelo botão de aprovar, atada à proposta que a pessoa viu.
  - **Contato: bloqueio, anonimização e fusão só pelo caminho certo.** Pelo login, só atendente para cima cria, edita ou apaga contato; e ninguém, nem o atendente, reabre pela API do banco um contato que pediu para sair, desfaz anonimização ou funde contatos — isso fica com as telas e rotas donas de cada ação, que registram o que fizeram. Devolver a conversa para a IA (o "só humano"), o consentimento e a origem do contato continuam com o atendente, e toda mudança dessas três coisas pelo login agora fica registrada na auditoria (quem mudou, de quê para quê). Pelo login também não se apaga mais o que o cliente disse nem o que a IA mandou — nem a conversa inteira, que levava as mensagens junto; excluir um contato continua funcionando.
  - **Barramento de eventos e recibos.** O registro de eventos (que guarda a prévia de cada mensagem) passou a ser lido só por gerente para cima — um atendente não lia mais pela tela, mas lia pela API, inclusive de conversa que não pode abrir. O recibo que evita envio em dobro (que guarda a resposta da operação) passou a ser só de quem o criou.
  - **O motor confere o que lê.** Padrões de regex e números do anti-repetição não vêm mais do banco sem limite (um padrão malicioso travava o worker de todas as empresas), fuso inválido no número cai no padrão em vez de parar todo envio, e versões de configuração só valem quando são da mesma organização.
  - **Visibilidade da conversa vale nas cópias.** Casos do agente, respostas ao chatbot, resumos e cópias de envio seguem a mesma regra da conversa (atendente que não vê a conversa não lê o caso dela); transcrição de ligação deixou de ser lida por leitor.
  - **Anonimizar (LGPD) alcança tudo.** Notas e estado do funil escritos pela IA, notas internas, respostas ao chatbot, prévia das mensagens no barramento de eventos e transcrição de ligação somem na anonimização, inclusive para quem já foi anonimizado antes; e o pedido de acesso aos dados passa a entregar essas mesmas informações.
  - **Telefonia.** Número discado só é cadastrado por gerente, o tronco SIP só aponta para o endpoint da própria empresa, o número de destino de uma ligação é validado, e a sessão de voz da IA respeita assinatura e suspensão como o atendimento por texto. O bloco do tronco que a tela gera passa a aceitar chamada de entrada só do IP do provedor (`identify_by=ip`), uma chamada que chega pelo tronco de uma empresa não cai em número de outra, e a transcrição da ligação volta a ser apagada na anonimização e entra no pedido de acesso aos dados.
  - **Telemetria da comunidade sem gravação de sessão.** Com o Sentry padrão, o navegador não envia mais replay de sessão (nem no erro); links de exportação, tokens em cabeçalhos, contextos do Next e navegação são redigidos antes de sair.

  Nada obrigatório na atualização: o `update.sh` aplica tudo. Recomendado para quem usa telefonia SIP com tronco próprio: copiar de novo o bloco em Configurações › Telefonia para o `pjsip.conf` (o antigo segue funcionando, mas sem a amarração por IP).

- **Segurança — texto com caractere nulo e método TRACE não derrubam mais a API** O teste de entradas estranhas (schemathesis) achou dois jeitos de fazer a API responder "erro interno" (500):

  - **Texto com caractere NULO ou Unicode incompleto** em qualquer formulário: o banco não guarda esses caracteres, e a gravação quebrava no meio. Agora a requisição é recusada logo na entrada, com uma mensagem (422). Webhooks e integrações por token não passam por essa guarda, para nenhum evento de fora se perder.
  - **Método TRACE** (usado só para sondar servidores): o Next.js responde 500 antes de qualquer rota. O Caddy da instalação agora responde 405 a TRACE, TRACK e CONNECT. Em VPS com outro proxy (Traefik da hospedagem), o 500 continua, mas sem vazar nenhum dado.

  A imagem do scheduler também passou a aplicar as atualizações de segurança do Alpine.

  Nada a fazer na atualização.

- **Segurança — eventos do funil só de quem pode, e o IP do clique sai na anonimização** Dois ajustes no banco, vindos da auditoria de segurança de 21/11/2026. O `update.sh` aplica os dois sozinho:

  - Um membro com papel de leitor podia registrar uma mudança de etapa, uma venda ganha ou um pedido da Nuvemshop que nunca aconteceram. Isso disparava conversão para o Google Ads, follow-up de etapa e webhook de saída. Agora só quem pode mexer no funil registra esses eventos, e a mudança de etapa precisa ser a etapa que está gravada no negócio. Os eventos que só o sistema produz (venda ganha ou perdida, aniversário, avisos da Nuvemshop) não são mais aceitos de quem está logado.
  - Desde a venda devolvida ao Pinterest, o link rastreável guardava o IP e o navegador de quem clicou. Agora, quando um contato é anonimizado, esses dois dados saem também. Quem já foi anonimizado é corrigido na atualização.

- **Foto ou áudio não chega duas vezes ao cliente quando a internet cai no meio do envio** Se a internet caía no meio do envio de uma foto (de resposta rápida ou anexada) e o atendente clicava "Enviar" de novo, o arquivo subia outra vez e o cliente podia receber a mesma foto duas vezes. Agora o arquivo que já subiu é reaproveitado, o segundo clique é reconhecido como "o mesmo envio" e o servidor não manda de novo. A tela também espera mais por envios com mídia antes de dar erro.

- **Correções escolhidas do produto original — pausa da IA, eco do WhatsApp, Publicar, produtos e mais** - Quando a pausa da IA por atendimento manual não é gravada, o sistema agora sabe e registra, em vez de dizer que pausou.
  - A própria mensagem enviada pelo CRM não pausa mais a IA quando a confirmação do WhatsApp chega no meio do caminho.
  - O botão Publicar do agente acende logo depois de Salvar rascunho, sem recarregar a página.
  - Editar só o preço de um produto não zera mais o estoque nem reativa produto desativado.
  - Conta do WhatsApp oficial: a credencial reserva do servidor vale só para o número dela.
  - Renomear agente para um nome que já existe mostra o aviso no próprio campo, em português.
  - No celular, a lista de produtos e a barra de busca cabem na tela; a coluna vazia do funil acompanha a rolagem; a barra de rolagem segue o tema claro/escuro.

- **Segurança — imagens do app e do worker sem npm/pnpm e com o sistema atualizado** A varredura do Trivy nas imagens achou falhas conhecidas (uma crítica, no `tar`) que **não eram do app**: vinham do npm que já vem na imagem do Node e do pnpm usado para instalar as dependências. Nenhum dos dois roda depois que a imagem está pronta.

  - As imagens do app e do worker deixam de levar npm, npx, corepack e pnpm.
  - O worker passa a ligar pelo `tsx` de `node_modules`, como o `pnpm exec tsx` já fazia.
  - As duas imagens aplicam as atualizações de segurança do sistema (Alpine) na construção.

  Nada a fazer na atualização: o `update.sh` puxa as imagens novas.

- **O Inbox diz por que a lista não carregou e não some com as conversas quando o servidor está lento** Quando a lista de conversas não consegue carregar, a tela agora diz o motivo: "a consulta excedeu o tempo limite", "o servidor não respondeu agora" ou "sua sessão expirou", em vez de "Erro inesperado". Avisa que as conversas continuam salvas e oferece "Tentar novamente" sem recarregar a página.

  Se uma atualização falha com a lista já na tela, as conversas ficam onde estão. As leituras passam a repetir também em 502 e 504; as escritas (enviar mensagem) continuam repetindo só quando o servidor diz que nada foi feito, para não duplicar mensagem.

  Trazido do produto original.

- **Segurança — três falhas confirmadas no banco e corrigidas** Três itens da auditoria de segurança de 21/11/2026 que dependiam de teste foram confirmados num banco de teste em 30/11 e corrigidos:

  - O endereço secreto de uma fonte da Captação (menu Webhooks › Receber dados) só pode ser lido por gerente ou administrador, como a própria tela já exigia. Antes, um usuário leitor conseguia lê-lo direto pela API do banco, e numa fonte de loja sem chave de assinatura esse endereço basta para enviar avisos de venda. Pelo MCP, quem está abaixo de gerente também deixa de receber o endereço.
  - "Permissões avançadas" (telefone oculto e interface por membro) só podem ser ligadas no plano Escala, também pela API do banco. Desligar continua livre.
  - Funil, chatbot, agente de IA, número de WhatsApp e membro da equipe não podem mais ser movidos de uma empresa para outra pela API do banco. Antes, isso permitia passar do limite do plano.

- **Ligação que ficou "tocando" é encerrada sozinha, e o radar só pede revisão de proposta de negócio aberto** - **Ligação presa tocando:** quando o fim de uma ligação se perdia (worker reiniciado, canal que caiu antes de atender), ela ficava "tocando" para sempre e o CRM mostrava o aviso de ligação chegando sem ninguém ligar. Agora uma rotina a cada 5 minutos encerra ligação em toque há mais de 5 minutos. Ligação em andamento não é tocada.
  - **Radar:** a lista "Propostas esperando revisão" deixou de mostrar proposta de negócio já ganho ou perdido, e continua mostrando a do negócio aberto mesmo em empresa com mais de 500 negócios abertos.

  Trazido do produto original.

- **Segurança — o código de verificação em duas etapas tem limite de tentativas no servidor** Quem tivesse a senha de alguém podia tentar os códigos de 6 dígitos sem parar, porque o limite de 3 tentativas ficava só no navegador. Agora o servidor conta as falhas por pessoa e por endereço: 3 erros por minuto e 15 por dia. Vale na tela do código ao entrar e na troca de senha. Trazido do produto original (alerta de segurança GHSA-vgq7-h88j-vqrq).

- **Segurança — links dos e-mails de convite e de LGPD não viram código, e o aviso de e-mail desligado não guarda dados do cliente** O link do convite de equipe e o do relatório LGPD passam a entrar no e-mail escapados, como o resto do texto: um endereço com aspas não consegue mais quebrar o e-mail. E quando o envio de e-mail está desligado, o aviso no log diz só o que falta configurar, sem o destinatário, o assunto ou o começo da mensagem.

- **Segurança — Next.js e bibliotecas atualizados para versões sem falhas conhecidas** A verificação de bibliotecas (`pnpm audit`, a mesma base que o Trivy usa) achou 93 falhas conhecidas nas dependências, 4 delas críticas — entre elas duas do Next.js (16.3.6) que permitiam a alguém de fora **executar código no servidor** pela otimização de imagens e pelo `use cache`.

  - Next.js sobe para a 16.4 (corrigida); também sobem o SDK do MCP, Nodemailer, Zod, Vite e Vitest, alinhados com o projeto original.
  - Bibliotecas indiretas (undici, hono, seroval, brace-expansion, ip-address, fast-uri e outras) ganham piso de versão sem falha conhecida.
  - Sobram 2 avisos moderados, só na etapa de construção (o plugin do Sentry), que não vão para o servidor.

  Nada a fazer na atualização: o `update.sh` puxa a imagem nova.

- **A nota interna chega na hora para quem pode ver a conversa, e deixa de aparecer para quem não pode** A nota interna (a escrita no modo **Nota interna**, que nunca vai para o cliente) passa a chegar **em tempo real** para os demais atendentes. Antes ela só aparecia para os outros quando alguém recarregava a página: o canal ficava aberto, mas a tabela não estava publicada, e nada avisava do erro.

  As notas também passam a seguir a **mesma regra de visibilidade da conversa**. Numa organização com "ver as conversas" em `own_and_unassigned` (o padrão), o atendente que não pode abrir uma conversa deixa de ler e de escrever notas nela, e quem perdeu a conversa numa passagem de atendimento deixa de ver as notas dela. Antes, qualquer atendente da organização conseguia ler todas. Viewer, manager e admin continuam vendo as notas de todas as conversas que já veem, e o administrador da plataforma continua vendo tudo.

  Não exige ação de quem instalou.

  Contribuição de @webtecnica (#1863).

- **Segurança — avisos da Nuvemshop sem assinatura não deixam rastro na auditoria de outra empresa** Os avisos da Nuvemshop (pedidos e os três pedidos de LGPD) agora conferem a assinatura antes de procurar a loja. Antes, um envio falso com o número de uma loja ligada gravava uma linha de "assinatura inválida" na auditoria da empresa dona dessa loja, e a resposta diferente mostrava se a loja estava ligada. Agora o envio falso é recusado sem gravar nada, com a mesma resposta para qualquer loja.

- **As chaves de IA podem ser cadastradas sem exigir uma coluna nova** A listagem e a confirmação do cadastro de chaves de IA usam as colunas seguras
  disponíveis nas instalações existentes. Se a chave foi gravada e o retorno não
  puder ser confirmado, a tela recebe a orientação de conferir a lista antes de
  tentar novamente, evitando anunciar um cadastro vazio ou repetir a gravação.
  Provedores personalizados continuam exigindo o endereço próprio; nenhum endereço
  é descartado nem substituído. Esta correção não altera o banco ou chaves existentes.

  O formulário de cadastro também orienta o navegador a não preencher o nome e a
  chave de API com credenciais de login salvas. A chave continua protegida e só é
  enviada quando a pessoa confirma em Salvar e validar.

- **Segurança — política de conteúdo (CSP) mínima em todas as telas** A varredura do ZAP apontou que as telas não mandavam o cabeçalho `Content-Security-Policy`. Agora mandam uma política mínima, que não depende do endereço da instalação:

  - `object-src 'none'`: o navegador não carrega `<object>`/`<embed>`;
  - `base-uri 'self'`: um `<base>` injetado não desvia links para outro site;
  - `frame-ancestors 'none'`: o app não pode ser aberto dentro de outro site (o mesmo que o `X-Frame-Options`, na forma dos navegadores novos).

  Nada a fazer na atualização.

- **O teste do agente identifica a conexão ausente do motor de IA** Quando a instalação ainda não tem conexão PostgreSQL configurada, o teste do
  agente apresenta uma orientação específica para corrigir a instalação. Falhas
  do teste continuam registradas, com remoção de URLs e segredos das mensagens de
  erro antes da gravação e do log.

- **O painel de provedores mostra o modelo usado para embeddings** O painel de Provedores mostra o modelo fixo de indexação e busca, em vez de anunciar o modelo padrão de conversa nesses dois pontos. O seletor de chave sem escolha explícita passa a indicar seleção automática, que pode usar a credencial da organização.

- **Segurança — três reforços depois da auditoria de 21/11** Três camadas a mais de proteção, sugeridas pelas revisões independentes dos consertos da auditoria de segurança de 21/11/2026:

  - O IP e o navegador de quem clicou num link rastreável e nunca mandou mensagem são apagados depois de 90 dias. A linha do clique, a campanha e a contagem de cliques por link continuam. Antes, esse par ficava guardado para sempre.
  - O mesmo aviso de "mudou de etapa" não pode mais ser repetido pela sessão de um usuário enquanto o negócio não muda de etapa de novo, e a data de entrada na etapa passou a ser gravada só pelo sistema. Reordenar um card dentro da mesma coluna continua aparecendo no histórico do negócio, mas não dispara mais regras de automação, follow-up de etapa nem webhook de "mudou de etapa".
  - A conversão de etapa do Google Ads, o follow-up de etapa (início e cancelamento), o aviso na Central e as regras de automação conferem no banco se o negócio está mesmo na etapa que o aviso diz antes de agir. Movimentos rápidos legítimos (passar por uma etapa e seguir para a próxima) continuam valendo.

- **A confirmação de acesso preserva o endereço local de desenvolvimento** Ao desenvolver usando 127.0.0.1, localhost ou ::1, a confirmação de acesso e os erros da entrada com Google permanecem no endereço aberto pelo navegador. Isso evita perder a sessão ao trocar o host durante o retorno. Em produção, continua valendo o endereço público configurado. Esta mudança não cria contas nem separa o banco usado pelo desenvolvimento do banco da instalação.

- **Segurança — o administrador da plataforma com verificação em duas etapas confirma o código também nas rotas da API** As rotas que o administrador da plataforma usa em qualquer empresa (o atalho de plataforma) não pediam o código de duas etapas: só a senha bastava. Agora quem tem a verificação ligada precisa ter confirmado o código na sessão.

- **Com rodízio ligado, a conversa espera a IA qualificar antes de ir para um atendente** Quem usa distribuição automática (rodízio) e tem um agente de IA atendendo o número via a conversa ser entregue a uma pessoa logo na primeira mensagem — e, com isso, a IA ficava calada antes de qualificar o cliente. Agora a fila espera: enquanto a IA está atendendo, a conversa não é distribuída. Quando a IA passa o atendimento para uma pessoa, a conversa entra na fila uma única vez e segue o rodízio normalmente. Quem não tem IA ligada no número não percebe diferença: a distribuição continua na primeira mensagem.

- **Segurança — avisos param ao sair da conta, busca de site sem desvio de DNS e conferência de WhatsApp com as regras da prospecção** Três consertos que fecham a auditoria de 18/11. **Sair da conta** agora cancela as notificações do navegador; **"Sair de todos os dispositivos"** e a troca de senha apagam as notificações de todos os aparelhos da pessoa (elas voltam sozinhas no navegador em que ela entrar de novo). A **verificação do site do prospecto** conecta exatamente no endereço que foi conferido, e um DNS que troca de resposta no meio não consegue mais levá-la a endereços internos da VPS. A **conferência "tem WhatsApp?"** da prospecção passa a usar só o número que a campanha escolheu (nunca o de atendimento), só na janela e nos dias da prospecção daquele número, e até 50 conferências por número por dia; campanha sem número escolhido, ou pausada, não confere nada.

- **Segurança — portas fechadas pela auditoria de novembro de 2026** Uma auditoria de segurança do CRM e da página de vendas encontrou portas que deixavam um membro fazer mais do que o papel e o plano dele permitem; todas as encontradas no código foram fechadas. O assistente de configuração inicial passa a ser só de quem administra a organização (um leitor conseguia emitir convite de administrador para si). Gerar novos códigos de recuperação exige a verificação em duas etapas da sessão. O que o agente de IA anota na memória da organização vira sugestão que um gestor aprova em IA › Memória, em vez de regra que vale na hora para todos os clientes. Organização suspensa pela plataforma fica fechada também na API e nos tokens, não só na tela. Acompanhamento de suporte não emite token de API. Cada recurso do plano passa a ser cobrado em todas as portas que o entregam (comandas, logo da marca própria, interface por membro, rodízio no chatbot, propostas pelo agente), e as cotas de agentes, chatbots e funis não são mais ultrapassadas por cliques simultâneos, pela Prospecção ou ao tirar um funil do arquivo. No banco (migration 0499): a trilha de auditoria não aceita mais linha vinda do navegador, a memória da IA, os vínculos de integração da loja e os ponteiros de mídia só são gravados pelo servidor, eventos de comando só nascem no servidor, assumir conversa exige poder vê-la, e o log de webhooks passa a ser lido a partir de gerente, sem o cabeçalho secreto da Hotmart. Os webhooks da Nuvemshop conferem a assinatura com o segredo do app no `.env` (o callback deixou de copiá-lo para a linha de cada organização), e a mesma loja não fica mais ligada a duas organizações. Quem tem a verificação em duas etapas cadastrada e ainda não a confirmou na sessão também não escreve mais nada direto no banco pela API do navegador (migration 0500) — a mesma recusa que as telas já davam. A fila de envios agendados do agente, o texto da mensagem de retomada, os registros de gasto de IA e de ritmo de envio e a fila de exclusão de arquivos passam a ser gravados só pelo servidor (migration 0501): um membro, até leitor, conseguia agendar pela API do navegador uma mensagem pelo WhatsApp da empresa, passar à frente da fila de outras empresas, zerar o gasto que o teto de IA mede e fazer a limpeza automática apagar arquivo de outra empresa ou o logo da instalação. A limpeza agora só apaga arquivo da própria empresa. Um administrador da plataforma de escopo só leitura deixa de escrever em empresas de que não é membro, e quem tem a verificação em duas etapas exigida pela plataforma precisa confirmá-la na sessão para escrever nelas. Aprovar a retomada de um negócio agenda a mensagem com os dados do atendimento que o agente exige para enviá-la — sem eles, o envio era descartado. Os códigos de recuperação da verificação em duas etapas só são lidos ou gravados com a verificação já confirmada na sessão (migration 0502): com só a senha, era possível gravar um código próprio e usá-lo para desligar a verificação. O QR de conexão do WhatsApp passa a ser mostrado só a quem pode conectar o canal (administrador), como o código de pareamento já era. Os arquivos da base de conhecimento e os relatórios de dados pessoais (LGPD) passam a ser acessados só pelo servidor (migration 0503): um membro, até leitor, conseguia baixar o relatório de qualquer titular ou trocar os arquivos que o agente consulta. A indexação também recusa arquivo que não seja da própria empresa. No construtor de chatbot: salvar um fluxo que está ligado passa pela mesma conferência de ligar (antes, um desenho incompleto ia direto para os clientes), ligar um rascunho confere os passos que o plano inclui, e o passo WebHook só aceita endereço https sem variável no servidor (com http:// o fluxo ligava e todo disparo falhava). O segredo que o relógio externo recebe (cron-job.org, GitHub Actions, Vercel Cron) deixou de assinar os links de exportação e o retorno das conexões com Google e loja: com ele, quem tinha só o agendador baixava a exportação de qualquer organização. A assinatura passa a vir de uma chave derivada da `SUPABASE_SERVICE_ROLE_KEY` (ou de `LINK_SIGNING_SECRET`, opcional) — nada a editar no `.env`. Link de exportação emitido antes da atualização deixa de abrir; gere outro pelo botão. Se o seu segredo de cron já esteve com terceiros, vale trocá-lo depois de atualizar. A volta das conexões com Google Ads e com a loja passa a fechar só no navegador que iniciou a conexão, e uma vez só — como a da Agenda já fazia: antes, o administrador de uma organização conseguia fazer outra pessoa aprovar o link dele e ficar com a conta de anúncios ou a loja dela. Quem estiver no meio de uma conexão durante a atualização refaz o clique em Conectar. Na chave de IA da instalação, quem escolhe provedor e modelo é a plataforma, também no painel de Provedores e no padrão da organização (antes valia só para o agente): sem credencial própria, o administrador da empresa não grava mais um modelo à escolha dele, e o motor ignora uma escolha antiga e usa o da plataforma (`PLATAFORMA_IA_PROVEDOR` e `PLATAFORMA_IA_MODELO`). Se a instalação não tiver a chave do provedor declarado ali, o atendimento não para: usa o modelo padrão do catálogo no provedor cuja chave existe e registra um aviso no log pedindo para conferir a variável. Regras de automação, rascunhos assistidos, prévias e consultas à IA passam a exigir assinatura ativa, como o atendimento já exigia. O endereço próprio de OpenRouter, DeepSeek e Requesty passa pela mesma conferência de destino dos outros provedores. O limite diário do chat de ajuda é reservado antes da chamada paga, e cliques simultâneos não o ultrapassam mais.

- **Senha nova longa demais agora explica o motivo** Ao criar uma senha nova muito longa (mais de 72 bytes — acento conta 2 e emoji conta 4), a tela dizia só "Não foi possível redefinir a senha". Agora ela recusa antes e diz que a senha passou do limite.

- **Argumentos privados das ações deixam de aparecer no terminal local** O servidor de desenvolvimento deixa de registrar argumentos de Server Functions,
  incluindo os campos privados do formulário de login. Os registros de requisições
  e a auditoria da aplicação continuam disponíveis. A mudança não altera a sessão,
  os cookies ou o funcionamento da autenticação e não exige configuração adicional.

- **Follow-up de silêncio para de mandar mensagem a cada poucos minutos para o mesmo contato** Um fluxo de follow-up disparado por silêncio (ex.: "Triagem parada") reinscrevia o mesmo contato a cada rodada do relógio (1×/min), assim que o envio anterior terminava — em vez de esperar o intervalo de silêncio configurado (ex.: 2 horas) entre uma tentativa e outra. Um contato que nunca respondia recebia uma mensagem nova a cada poucos minutos, indefinidamente — medido numa instalação real: 32 disparos em cerca de 9 horas para o mesmo número, risco real de o número ser marcado como spam pelo WhatsApp. Agora a varredura respeita o intervalo configurado entre o fim de uma tentativa e o início da próxima para o mesmo contato no mesmo fluxo. Ninguém precisa reconfigurar nada.

- **Ajustes de tela achados pelos testes automáticos** - **Configuração da instalação:** o grupo "E-mail" voltou a aparecer, com o atalho para a página de E-mail. Ele sumia porque o e-mail de suporte passou para "Ajuda e suporte" e o grupo ficava sem nenhum campo.
  - **Respostas rápidas:** o formulário de criar resposta agora rola. Em tela de notebook, o botão "Criar resposta rápida" ficava fora da tela, sem como alcançá-lo.
  - **Contraste:** o cinza dos textos secundários ficou um pouco mais escuro (de `#64748b` para `#5e6b80`) e passa na régua de leitura WCAG AA sobre o fundo claro.
  - **Nome da marca:** "ChatAI Online" no logo não é mais traduzido quando a tela está em espanhol nem pelo tradutor do navegador.
  - **Logo enviado pela tela:** com o nome "ChatAI Online" mantido, o logo subido em Marca não aparecia na barra lateral; agora aparece.
  - **Busca da Inbox:** em coluna estreita, a busca cobria o botão "Não lidos" e o clique caía nela. Os filtros agora descem para a linha de baixo quando não cabem.
  - **Menu lateral:** os itens ficaram um pouco mais baixos (32 px) para o menu inteiro caber numa tela de 900 px sem rolar.
  - **Leitor e suporte em somente leitura:** ao abrir uma conversa, o cabeçalho pedia setores, preferências e variáveis com exigência de "atendente" e recebia "sem permissão". A leitura dessas três informações agora vale para qualquer membro; gravar continua exigindo o papel de antes.

- **Textos que confundiam em Credenciais, Marca, Equipe e Etapas do funil** A tela de Credenciais deixa de dizer que a conta de IA é do cliente quando o plano já inclui a IA. A tela de Marca passa a explicar que a marca própria depende do plano, em vez de dizer ao administrador que ele não administra a empresa. A Equipe mostra os papéis em português. E o aviso de Etapas do funil aponta para o botão "Novo funil", em vez de dizer que só quem instalou cria funil.

- **Cobrança — troca de plano sem valor trocado no Asaas, e descida paga não se desfaz** Dois ajustes na troca de plano, vindos da auditoria de segurança de 21/11/2026:

  - Dois pedidos de troca, ou de desistência, feitos ao mesmo tempo (um clique duplo, por exemplo) podiam deixar o Asaas cobrando um valor e o CRM mostrando outro plano. Agora só um pedido por vez mexe no Asaas. O outro recebe "espere um instante e atualize a página".
  - Desistir de uma descida de plano depois que a renovação com o preço menor já foi paga, mesmo paga adiantada, devolvia o plano maior pelo preço menor. Agora a desistência é recusada, com a explicação na tela. Para voltar ao plano maior, é só pedir a subida.

- **Captação — negócio já ganho não volta para o carrinho** Um aviso de carrinho abandonado da mesma pessoa e produto podia levar de volta para "Carrinho abandonado" um negócio que já estava ganho, e o funil o reabria. Isso acontecia sobretudo no Wix, que manda a compra sem número de pedido. Agora um negócio ganho só muda com avisos de depois da venda: reembolso, chargeback e eventos de assinatura. A explicação do Wix na tela da fonte passa a pedir também o `id_do_pedido`.

