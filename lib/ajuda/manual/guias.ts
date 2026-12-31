import type { Guia } from "./tipos";

/**
 * Guias do assistente de ajuda que atravessam telas. Cada afirmação foi
 * conferida no código (telas em `app/`, passos em `lib/chatbot/passos.ts`,
 * recursos em `lib/billing/catalogo.ts`, módulos em `lib/instalacao/`).
 *
 * Números de limites e preços NÃO entram aqui: o prompt os recebe do catálogo
 * de planos (`lib/billing/catalogo.ts`) na hora de montar.
 */
const PASSOS_POR_LOJA = `   - **Shopify:** Configurações › Notificações › Webhooks › Criar webhook, formato JSON, um para cada evento: checkout criado, checkout atualizado, pedido criado, pagamento do pedido e pedido cancelado.
   - **Yampi:** Configurações › Webhooks › Novo webhook: pedido criado, pedido aprovado, pagamento recusado, carrinho abandonado e status do pedido atualizado.
   - **WooCommerce:** WooCommerce › Configurações › Avançado › Webhooks: um para Pedido criado e outro para Pedido atualizado. Não avisa carrinho abandonado.
   - **CartPanda:** Configurações › Notificações › Webhooks, com ?plataforma=cartpanda no fim do endereço. Não usa chave.
   - **Wix:** Automações › Criar automação, ação "Enviar solicitação HTTP" (POST) com os campos que a tela de Webhooks lista em "Como conectar no seu caso".
   - **Kiwify:** Apps › Webhooks › Criar webhook. Cole o endereço copiado, copie o Token que ela mostra para o campo “Chave de assinatura da loja” e marque: boleto gerado, Pix gerado, carrinho abandonado, compra recusada e compra aprovada.
   - **Cakto:** em Webhooks, crie um novo com o endereço copiado, copie a chave secreta que ela mostra para o campo “Chave de assinatura da loja” e marque os eventos de Pix e boleto gerados, carrinho abandonado, compra recusada e compra aprovada.
   - **Hotmart:** Ferramentas › Webhook › Cadastrar webhook, com o endereço copiado. Marque compra aprovada, aguardando pagamento e abandono de carrinho. O Hottok, na aba Autenticação, vai no campo “Chave de assinatura da loja”.
   - **Kirvano:** Integrações › Webhooks › Criar Webhook, com o endereço copiado. No campo Token, escreva uma senha só para isto e coloque a mesma no campo “Chave de assinatura da loja”. Marque Pix gerado, carrinho abandonado, compra aprovada, compra recusada e reembolso.
   - **Nuvemshop:** não usa este endereço. Abra a tela **Nuvemshop** (pela busca do sistema ou pelo link em "Como conectar no seu caso") e cole o endereço da loja e o código. Para gerar o código, no painel da Nuvemshop: Aplicativos › Aplicativos sob medida › Criar aplicativo sob medida, dê permissão de Pedidos, salve, abra o aplicativo, clique em Revelar e em Copiar token. O plano Começo da Nuvemshop não tem essa opção.`;

export const GUIAS: Guia[] = [
  {
    id: "primeiros-passos",
    titulo: "Primeiros passos: a ordem recomendada depois de criar a conta",
    conteudo: `Ao entrar pela primeira vez, o sistema abre um passo a passo (o onboarding). Se a pessoa já saiu dele, as mesmas peças existem no menu. A ordem que o passo a passo segue:

1. **Seu negócio** — nome do negócio, o que vocês fazem e onde atendem (fuso horário).
2. **O telefone dele** — conectar o WhatsApp. Deixe o celular na mão: a conexão é feita lendo um QR code (WhatsApp no celular > Aparelhos conectados > Conectar um aparelho). Depois fica em **Conexões**.
3. **Treine seu funcionário** — cria o agente de IA: nome ("Como ele vai se chamar"), "O jeito dele falar" (Próximo e caloroso, Objetivo e cordial ou Curto e prático) e "As regras da casa (opcional)". Dá para mudar tudo depois em **Agentes**.
4. **Onde ele organiza seus clientes** — o funil: colunas por onde cada cliente anda (ex.: novo, conversando, fechado). Depois fica em **Funis**.
5. **Veja ele atender** — um ensaio: você escreve como se fosse um cliente e vê a resposta. Nada é enviado pelo WhatsApp.
6. **Quem trabalha com ele** — convidar a equipe por e-mail e escolher o que cada pessoa pode fazer. Pode pular e fazer depois em **Equipe**.

Cada passo pode ser pulado e retomado depois.

**Depois do passo a passo (o que mais ajuda):**
- Abra **Conhecimento** e suba preço, horários, endereço e perguntas frequentes (veja o guia da base de conhecimento). Sem isso o agente não conhece o negócio.
- Abra **Agentes**, entre no agente e melhore **As instruções dele** (veja o guia de como escrever o prompt).
- Confira se o agente está **publicado** e ligado a um **Número conectado**. Rascunho salva, mas não atende.
- Se quiser respostas automáticas sem IA (menu de opções, perguntas repetidas), use **Chatbots** (veja o guia agente ou chatbot).
- Faça um teste de verdade: mande uma mensagem de outro celular para o número conectado.

**Regra de quantidade:** um número para cada agente ou chatbot, e um funil para cada número. Quantos de cada você pode ter depende do plano.`,
  },
  {
    id: "agente-ou-chatbot",
    titulo: "Agente de IA ou chatbot: qual usar?",
    conteudo: `**Agente de IA** (menu Agente de IA > **Agentes**)
- Conversa livremente, como uma pessoa: entende o que o cliente escreveu, responde com base nas instruções e no que está em **Conhecimento**, marca horário na agenda e movimenta o cliente no funil.
- Usa inteligência artificial. O uso entra no consumo de IA da conta (veja **Uso e orçamento**).
- Bom para: vender, tirar dúvidas variadas, qualificar, agendar.

**Chatbot** (menu Agente de IA > **Chatbots**)
- É um fluxo de passos que você monta num editor visual (um quadro onde se arrastam e ligam caixinhas). O cliente segue o caminho que você desenhou.
- Não usa IA em nenhum ponto e não tem custo de IA.
- Bom para: menu de opções, perguntas que se repetem, triagem, horário de funcionamento, coletar nome e e-mail antes de passar para a equipe.

**Passos que existem no editor** (clique em "Adicionar passo"):
- Início: Iniciar por um canal (escolhe o número de WhatsApp e se começa em toda conversa nova ou só com palavra-chave), Iniciar manualmente.
- Condição: Horários (com feriados nacionais e os dias que a empresa fecha), Dias da semana, Mensagem contém, Etiquetas, Primeira conversa?, Setor da conversa, Etapa do funil, Valor, entre outros.
- Ação: Enviar mensagem (os links do texto são conferidos), Enviar oferta (com data de validade; depois dela, segue por outro caminho), Enviar mídia, Enviar produto (do Catálogo), Enviar localização, Enviar contato, Reagendar horário, Cancelar agendamento, Enviar link de pagamento (link e Pix numa mensagem arrumada; não confere se foi pago), Enviar template (modelo aprovado, só em número oficial da Meta), Pedir para escolher (opções numeradas), Pedir para digitar (guarda a resposta; confere e-mail, telefone, CPF, CNPJ, número, data ou hora), Enviar formulário (várias perguntas em sequência), Agendar horário (as perguntas, o formulário e a agenda aceitam prazo: sem resposta a tempo, seguem por outro caminho), Guardar em variável, Negócio no funil, Transferir para a equipe (a equipe toda ou um setor), Transferir p/ atendente (um fixo, rodízio, quem tem menos conversas ou quem atendeu antes), Transferir p/ agentes de IA, Editar etiquetas, Campo do contato, Criar uma nota, Pedir para avaliar, Notificar atendente, Fluxo de espera.
- Finalização: Finalizar conversa. Utilitários: Bloco de notas.

**Como montar:** em **Chatbots**, crie um novo (nome e descrição), monte os passos, clique em **Salvar**, teste no botão **Testar** e ligue a chave **Ligado**. Só assim ele responde no WhatsApp.

**Nos planos:** passos avançados (WebHook, Definir condição, Aguardar intervalo, Aguardar até — num horário ou numa data, como a véspera da consulta —, Guardar em variável, Acionar outro fluxo e outros) aparecem marcados com o plano Impulso no editor. Os follow-ups ficam numa seção própria no fim da lista de passos, em todos os planos: o card “Iniciar follow-up” e um atalho para cada follow-up da empresa.

**Dica de uso:** um número com o agente de IA (vendas, conversa livre) e outro com o chatbot (suporte e perguntas repetidas). Assim o que é repetitivo não gasta IA e o agente cuida do que precisa de conversa. Um chatbot também pode passar a conversa para uma pessoa da equipe ou para o agente de IA do número.`,
  },
  {
    id: "escrever-prompt-do-agente",
    titulo: "Como escrever o prompt (as instruções) do agente de IA",
    conteudo: `O prompt fica em **Agentes** > (abra o agente) > aba **Configuração** > campo **As instruções dele** (até 20.000 caracteres). Depois: **Salvar rascunho**, aba **Teste** para ensaiar e **Publicar**. Veja o contador ao lado do campo. Prompt curto e claro funciona melhor do que um texto enorme.

**O sistema já faz sozinho, NÃO escreva:** se apresentar como assistente virtual, não inventar preço, respeitar quem pede para parar, não mandar mensagem de madrugada, não confirmar horário sem olhar a agenda. Também não escreva nomes de sistema ou jargão ("lead", "etapa", "webhook") nem marcadores como {{nome}}: o sistema não os troca.

**Ao ajudar a pessoa a escrever:** pergunte uma coisa por vez (o que o negócio vende, como fala com o cliente, o que pode e não pode prometer, quando chamar uma pessoa), preencha o modelo abaixo com as respostas dela e mostre o texto pronto para colar. Nunca invente preço, prazo, endereço ou política: se a pessoa não disse, deixe de fora ou pergunte.

**Modelo para preencher** (troque tudo que está entre colchetes; apague o que não se aplica):

# Quem você é
Você atende os clientes de [nome do negócio], que [o que o negócio faz, em uma frase]. Seu nome é [nome do agente]. [Tom: caloroso e próximo / objetivo e cordial / curto e direto].

# O que você faz primeiro
Antes de oferecer qualquer coisa, entenda, uma pergunta por vez: [2 a 4 perguntas do seu negócio].

# Como você decide o próximo passo
- Se o cliente quer [comprar / marcar / contratar]: [o que fazer: oferecer horários, explicar como comprar, enviar o link].
- Se tem dúvida: responda consultando os materiais; se não achar a resposta lá, diga que uma pessoa da equipe confirma.
- Se pede algo que não fazemos: diga com educação e chame uma pessoa da equipe.

# Preços e condições
Responda preço, prazo e política só com o que está nos materiais. Se não estiver lá, não estime: diga que uma pessoa confirma.

# Limites
Você não [o que nunca promete: desconto, resultado, diagnóstico...]. Chame uma pessoa da equipe quando [situações: reclamação, pedido fora do comum, cliente pede para falar com gente].

# Agendamento
Quando o cliente quiser marcar, ofereça os horários livres e confirme nome completo e telefone. Só diga que está marcado depois de marcar na agenda.

# Estilo
Mensagens curtas, uma pergunta por vez, sem termos técnicos. [Emoji: não / com moderação].

**Exemplos curtos por nicho (a linha de identidade e a primeira pergunta):**
- Clínica: "Você atende os pacientes da Clínica [nome], que oferece [especialidades]. Fale com calma e acolhimento." Pergunte: é consulta ou retorno, para quem, particular ou convênio. Limite: não dá diagnóstico nem orienta sobre sintoma; sintoma grave, chame a equipe na hora.
- Loja: "Você atende os clientes da [loja], que vende [produtos]." Pergunte: o que procura, tamanho ou modelo, para quando. Limite: não confirma estoque nem desconto sem consultar os materiais.
- Serviços: "Você atende quem pede orçamento na [empresa], que faz [serviços]." Pergunte: o que precisa, onde, para quando. Limite: não fecha valor nem prazo; a equipe envia o orçamento.
- Imobiliária: "Você atende os interessados da [imobiliária], em [região]." Pergunte: comprar ou alugar, região, faixa de valor, quartos. Limite: não promete aprovação de financiamento; corretor faz visita e proposta.
- Curso: "Você atende interessados no curso [nome], que ensina [o quê] para [quem]." Pergunte: objetivo, nível atual, tempo disponível. Limite: não promete resultado nem muda condições.

**Evite:** mandar passar "tudo que não souber" para uma pessoa pelo nome (o agente passa a dizer "vou confirmar com fulano" em vez de usar a agenda); copiar preços para dentro do prompt (ficam desatualizados, coloque em **Conhecimento**).`,
  },
  {
    id: "base-de-conhecimento",
    titulo: "Base de conhecimento: o que o agente consulta antes de responder",
    conteudo: `A tela é **Conhecimento** (menu Agente de IA). O agente consulta esse material antes de responder sobre o seu negócio, em vez de inventar. Quem altera precisa ser gerente ou administrador.

**O que colocar (comece pelo que mais se repete):**
- Preços e tabelas (serviços, produtos, planos, parcelamento).
- Horário de funcionamento, endereço, como chegar, estacionamento.
- Perguntas frequentes com a resposta pronta.
- Política de troca, cancelamento, garantia, formas de pagamento, prazos de entrega.
- Como funciona o atendimento ou o serviço, passo a passo; documentos necessários.

**Como subir:** clique em **Adicionar material**, escolha "Que tipo de material é", dê um **Nome do material** (único, para encontrar depois) e confirme em **Adicionar ao acervo**. Os tipos:
- **Perguntas e respostas** — o formato que o agente usa melhor. Cole o texto assim, uma pergunta e uma resposta por item, separados por uma linha em branco:
  ## Pergunta: Qual o horário de funcionamento?
  ## Resposta: De segunda a sexta, das 9h às 18h.
- **Documento** — envie um arquivo (PDF, Markdown, CSV ou texto, até 20 MB) ou cole o texto. PDF só de imagem (escaneado) não funciona: use um com texto selecionável. Planilha Excel: salve como CSV antes.
- **Catálogo de produtos** e **Conversas anteriores** entram sozinhos (da loja integrada e de atendimentos marcados como aproveitáveis); não se digita nada aqui.

**Boas práticas:**
- Um assunto por material (um para preços, um para horários e endereço, um de perguntas frequentes).
- Escreva como falaria com o cliente, frases completas, com valores e condições claros.
- Depois de adicionar, o material fica "preparando"; em instantes o agente já sabe. Se a tela avisar que falta chave para preparar, fale com a equipe.
- Mudou um preço? Adicione o material novo e arquive o antigo (**arquivados**), para não ficar informação velha.
- Cada agente usa os materiais que forem escolhidos na versão publicada dele; confira em **Agentes** se o material está selecionado.
- Teste: pergunte no teste do agente algo que está no material e veja se responde certo.`,
  },
  {
    id: "follow-up-e-roteadores",
    titulo: "Follow-ups e roteadores: o que são e quando usar",
    conteudo: `**Follow-up** (menu Agente de IA > **Follow-ups**)
- São fluxos automáticos para retomar a conversa com quem esfriou, para nenhum cliente morrer no silêncio. O gatilho pode ser silêncio do cliente, mudança de etapa no funil, resposta do contato, entre outros.
- Só fala com quem já conversou com a empresa.
- Ao criar, a tela oferece "Começar de um modelo" (modelos prontos); o fluxo nasce como rascunho e só funciona depois de **publicado**.
- Para valer para os clientes, o agente também precisa estar publicado com a opção "Habilitar gatilhos automáticos de follow-up" ligada (aba **Configuração** do agente) e com o fluxo escolhido ali.
- Se o cliente responder, a conversa volta para quem atende.
- Exemplos de uso: lembrar quem pediu orçamento e sumiu, recuperar quem não pagou, reagendar quem faltou.
- Disponível a partir do plano Impulso. Nos planos que não têm, a tela avisa e indica o plano.

**Roteador** (menu Agente de IA > **Roteadores**)
- Entende o que o cliente quer e entrega a conversa para o agente certo, ligado a um número de WhatsApp. Só faz sentido quando há mais de um agente no mesmo número (ex.: um de vendas e outro de pós-venda).
- Cada agente tem as intenções que atende, com frases de exemplo do que o cliente diz ("quero marcar", "cadê meu pedido"). Há também um agente padrão para quando nada combina.
- Com um agente só, não precisa de roteador.

**Resumo para decidir:**
- Um agente, um número: não precisa de roteador. Para retomar quem esfriou, use follow-up (pelo agente de IA, a partir do Impulso; pelo chatbot, em todos os planos).
- Dois agentes no mesmo número: use roteador.
- Mensagens repetidas e sem IA: use chatbot (veja o guia agente ou chatbot).`,
  },
  {
    id: "conectar-loja",
    titulo: "Conectar a loja e recuperar vendas pelo WhatsApp",
    conteudo: `Funciona em todos os planos. Passo a passo:
1. **Etapas no funil.** O aviso da loja move o cliente pelo nome da etapa: **Carrinho abandonado**, **Aguardando pagamento** e **Pago** (ou **Pedido pago**; sem ela, a venda paga vai para a etapa de ganho). O botão do passo 5 cria as que faltam.
2. **Endereço.** Menu **Webhooks** > aba "Receber dados" > "Nova fonte": escolha o funil e a etapa de entrada e copie o "Endereço da fonte".
3. **Na loja.** Cole o endereço na área de webhooks da plataforma:
${PASSOS_POR_LOJA}
4. **Chave.** Quando a loja mostrar uma chave ou token, cole em "Chave de assinatura da loja" e salve.
5. **Mensagens.** Na mesma fonte, clique em "Ativar recuperação de vendas". O sistema cria as etapas que faltam e três mensagens prontas: lembrete de carrinho (30 minutos depois), lembrete de Pix ou boleto (15 minutos depois) e "pagamento confirmado" para quem pagou. Leia os textos e clique em "Ligar as mensagens". Para mudar um texto, abra o fluxo em **Follow-ups**. O lembrete para sozinho quando a compra entra, e quem responde volta para o atendimento.
6. **Conferir.** Faça um pedido de teste na loja e veja em "Últimos recebimentos" se chegou.

**Nuvemshop:** a conexão própria depende de a administração da plataforma ativar o aplicativo; se a tela disser "Integração não configurada", fale com a equipe.
Pergunte à pessoa qual loja ela usa e passe só o passo daquela loja. Mande devagar e só para quem comprou ou tentou comprar: o número por QR code pode ser bloqueado.`,
  },
  {
    id: "botao-na-loja",
    titulo: "Colocar o botão de WhatsApp (Precisa de ajuda?) na loja",
    conteudo: `1. Menu **Conexões** > aba **Chat no site** > "Botão de WhatsApp para a sua loja".
2. Digite o número do WhatsApp conectado no sistema (com DDD), o texto do botão e, se quiser, a mensagem que o cliente já envia.
3. Clique em "Copiar código".
4. Cole na loja: na Shopify, em Loja virtual > Temas > Editar código > theme.liquid, antes de </body>. No WordPress, num bloco de HTML no rodapé. Em outras lojas, no campo de código do rodapé.
5. Abra a loja e clique no botão. Quem responde é o agente publicado naquele número.`,
  },
  {
    id: "planos",
    titulo: "Planos: como funcionam",
    conteudo: `Os planos são **Essencial**, **Impulso** e **Escala**. O preço é por plano (não por atendente) e cada plano define quantos números de WhatsApp, agentes de IA, chatbots, funis e usuários a conta pode ter, e quais recursos estão liberados. Os números exatos de cada plano aparecem na tabela de planos que acompanha estas instruções: use sempre aquela tabela, nunca de memória. A regra geral é: um número para cada agente ou chatbot, e um funil para cada número.

**Como contratar (os três planos):**
- A contratação é no site chataionline.io, na seção de preços. O pagamento é pelo Asaas, com Pix ou cartão.
- Depois do pagamento, o plano é liberado sozinho, com tudo o que o card promete. Vale para o Essencial, o Impulso e o Escala.
- O teste grátis de 7 dias vale para quem paga com cartão: a primeira cobrança só sai no fim do teste. No Pix não há teste, e o plano começa quando o pagamento cai. Quando o teste vence sem pagamento, o uso do sistema é bloqueado até a assinatura ser paga; o pedido de pagamento pendente aparece na tela de plano (Billing).
- Há reembolso integral nos primeiros 7 dias.

**Trocar de plano:** em Configurações › Plano e cobrança, o administrador sobe ou desce entre os três. Subir cobra só a diferença proporcional aos dias que faltam e libera assim que o pagamento cai. Descer vale no fim do período já pago; até lá nada muda. Nos dois casos chega um e-mail explicando o que acontece e quando, e outro quando a troca vale.

**Extras cobrados à parte:** prospecção automática, ligações por IA (e Cold Call) e respostas da IA em nota de voz não fazem parte de nenhum plano. Quem quiser fala com o suporte, que ativa o extra na conta.

**Recursos por plano (resumo do catálogo):**
- Desde o Essencial: agendamentos, chatbot com os passos básicos, follow-up pelo chatbot, respostas rápidas com foto e áudio, chat no site e aplicativo no celular.
- Desde o Impulso: follow-up automático, chatbot avançado (webhook, condições, aguardar, outro fluxo), agente que organiza o CRM sozinho, IA que responde em grupos, automações com IA, e-mail, mídia, aviso à equipe e negócio ganho ou perdido, comandas e propostas, processos avançados e skills para IA, API e webhooks.
- Em todos os planos: distribuição de leads (automática, por número e por time), permissões avançadas (inclui esconder o telefone do cliente de alguns atendentes), logs e auditoria e relatórios completos.
- Só no Escala: integrações avançadas para IA, marca própria e o Jev (segundo agente que confere as respostas).
- Campanhas em massa também constam como recurso do Impulso em diante, mas dependem do módulo de disparo estar ligado (veja o guia do que o sistema não faz).

**Quando a pessoa bate num limite ou numa tela bloqueada:** a tela diz que o recurso é de outro plano. Explique qual plano libera e mande trocar em Configurações › Plano e cobrança (ou ver os planos em chataionline.io). Para um extra cobrado à parte, falar com o suporte. Quem mexe em plano e pagamento é o administrador da conta (tela de plano, em Configurações). Você não altera plano nem cobrança.`,
  },
  {
    id: "automatizar-por-empresa",
    titulo: "O que automatizar em cada tipo de empresa",
    conteudo: `A ordem que funciona em qualquer empresa: 1) conectar o número; 2) subir preços, horários e perguntas frequentes em **Conhecimento**; 3) criar e publicar o agente; 4) montar o funil; 5) testar de outro celular; 6) só então liberar a IA para o público em **Conexões** › "Configurar acesso da IA". Automatize uma coisa por vez, começando pela que mais toma tempo.

**Loja virtual (roupa, acessório, cosmético, eletrônico, produto digital)**
- Comece por: recuperar carrinho abandonado e Pix não pago (veja o guia de conectar a loja).
- Agente: tira dúvida de produto, tamanho, prazo e troca, e manda o link de compra ou de pagamento.
- Funil: Novo, Escolhendo, Carrinho abandonado, Aguardando pagamento, Pago, Pós-venda.
- Follow-up: quem perguntou e sumiu; pedir avaliação depois da entrega.

**Barbearia, salão e estética**
- Comece por: **Agenda** com os horários de cada profissional e o agente marcando sozinho.
- Funil: Novo, Quer marcar, Agendado, Atendido, Voltar em 30 dias.
- Automação: lembrete antes do horário, reagendamento de quem faltou, convite para voltar.

**Clínica e consultório**
- Comece por: agendamento e perguntas de convênio, preparo e endereço.
- Agente: não dá diagnóstico nem orienta sobre sintoma; caso grave vai para a equipe na hora.
- Funil: Novo, Triagem, Agendado, Compareceu, Retorno.
- Automação: confirmação de consulta e lembrete de retorno.

**Restaurante, padaria e delivery**
- Comece por: cardápio, taxa e área de entrega em **Conhecimento**, e o banco ligado em **Pagamentos**.
- Agente: tira o pedido na conversa, confirma o endereço e manda o link de pagamento. Quem passa o pedido para a cozinha é a equipe, avisada pela mudança de etapa no funil.
- Funil: Novo, Montando pedido, Aguardando pagamento, Em preparo, Entregue.

**Prestador de serviço (reforma, limpeza, manutenção, assistência técnica)**
- Comece por: chatbot ou agente que coleta o que precisa, bairro, fotos e urgência.
- Funil: Pedido, Orçamento enviado, Aprovado, Em execução, Concluído.
- Automação: **Propostas** para o orçamento e follow-up para quem não respondeu.

**Imobiliária e corretor**
- Comece por: qualificar (comprar ou alugar, região, faixa de valor, quartos) e marcar a visita.
- Funil: Novo, Qualificado, Visita marcada, Proposta, Fechado.
- Automação: distribuir os interessados entre os corretores.

**Curso, infoproduto e afiliado**
- Comece por: Hotmart, Kiwify, Cakto ou Kirvano ligadas, com recuperação de Pix, boleto e cartão recusado.
- Agente: responde para quem é, conteúdo, garantia e acesso; não promete resultado.
- Funil: Interessado, Checkout aberto, Aguardando pagamento, Aluno, Renovação.

**Escritório (contabilidade, advocacia) e agência**
- Comece por: triagem do assunto e envio para o setor ou a pessoa certa.
- Agente: agenda a reunião e pede os documentos; não dá parecer nem promete resultado.
- Automação: cobrança de documento pendente e aviso ao responsável.

**Academia, escola e quem cobra mensalidade**
- Comece por: aula experimental na agenda e cobrança pelo banco ligado em **Pagamentos**.
- Funil: Interessado, Experimental marcada, Matriculado, Em risco, Cancelado.

**Precisam do plano Impulso ou maior:** follow-up do agente, Propostas, Comandas e automações com IA, e-mail e aviso à equipe. O follow-up pelo chatbot existe em todos.

**Vários números ou várias lojas:** um número e um funil para cada operação, com um agente em cada um. Confira quantos cabem no plano.`,
  },
  {
    id: "quando-algo-nao-funciona",
    titulo: "Quando algo não funciona: o que conferir, em ordem",
    conteudo: `**A IA não responde**
1. **Conexões**: o número está "Conectado"? Se caiu, clique em "Reconectar".
2. No mesmo cartão, o selo da IA: "em modo de teste" só responde aos telefones de teste; "pausada" não responde a ninguém. Mude em "Configurar acesso da IA".
3. **Agentes**: o agente está publicado (não rascunho), ligado e com este número escolhido?
4. A conversa está com uma pessoa da equipe? Quando alguém assume, a IA para naquela conversa até ser devolvida.
5. O contato está bloqueado porque pediu para parar?
6. **Uso e orçamento**: o limite de gasto de IA acabou?

**A IA responde errado ou inventa:** a informação está em **Conhecimento**? O material está escolhido na versão publicada do agente? As instruções se contradizem? Corrija, teste na aba Teste e publique de novo.

**A mensagem não sai:** número desconectado, fora do horário de envio, contato bloqueado, ou limite de "Proteção de envio". No Instagram, no Messenger e no TikTok, a conversa fecha 24 horas depois da última mensagem da pessoa.

**O chatbot não começa:** está com a chave Ligado? O passo inicial aponta para o número certo? A palavra-chave é a que o cliente escreveu? Já existe conversa aberta, e ele só começa em conversa nova?

**A loja não manda nada:** o endereço foi colado inteiro? O evento certo está marcado na loja? A "Chave de assinatura da loja" é a mesma? Faça um pedido de teste e olhe "Últimos recebimentos" em **Webhooks**.

**Não acho uma tela:** ela pode depender do papel na equipe, do plano ou de um recurso desligado. A busca do sistema (Ctrl+K) encontra as que não ficam no menu.`,
  },
  {
    id: "o-que-o-sistema-nao-faz",
    titulo: "O que o sistema não faz (limites que evitam frustração)",
    conteudo: `**WhatsApp por QR code.** A conexão normal do número é por QR code, lendo com o celular. Esse tipo de conexão não é a API oficial da Meta, e por isso o WhatsApp pode bloquear um número que seja usado de forma abusiva (mandar mensagem para quem não pediu, em volume). O sistema tem proteções de envio (ritmo, janela de horário, aquecimento), mas elas não eliminam o risco. Se o cliente perguntar pela API oficial: ela é contratada à parte, com o suporte. Depois de ativada, é a aba "API Oficial (Meta)" em Conexões. Se ali aparecer o botão "Conectar com a Meta", ele mesmo conecta: aperta o botão, entra com o Facebook, escolhe ou cria a conta do WhatsApp Business e o número, e termina todos os passos da janela. Se o botão não aparecer, a plataforma ainda não ligou esse cadastro; encaminhe para a equipe.

**Disparo em massa e campanhas estão desligados por padrão.** É uma decisão de proteção do número: o produto é de atendimento, ou seja, responder quem chamou. Com o módulo desligado, as telas Campanhas e Prospecção não aparecem. O follow-up continua, porque fala só com quem já conversou com a empresa. Se o cliente quer fazer campanha, diga que é um módulo que a administração da plataforma precisa ligar e que isso aumenta o risco de bloqueio do número.

**Este assistente de ajuda** explica como usar o sistema, ajuda a escrever textos (como o prompt do agente) e orienta o passo a passo. Para gerente e administrador, ele vê um resumo das configurações (conexões, agentes, chatbots, lojas, falhas de envio). Ele **não vê conversas nem contatos** e **não faz alterações**: quem clica, cola e salva é o próprio cliente.

**Chave de IA.** A chave de IA é da plataforma: o cliente não precisa contratar nem colar uma chave própria. O uso de IA entra no consumo da conta (**Uso e orçamento**).

**O agente de IA:**
- Só atende depois de **publicado** e com um **Número conectado**.
- Não substitui a equipe em tudo: pode passar a conversa para uma pessoa (configuração "Passar para uma pessoa").
- Respeita quem pede para parar de receber mensagens e não manda mensagem fora do horário permitido; isso é automático, não tem interruptor.
- Só fala o que está nas instruções e na base de conhecimento. Preço e política que não foram cadastrados ele não inventa.

**Plano.** Alguns recursos só existem a partir do Impulso ou do Escala (veja o guia de planos).`,
  },
];
