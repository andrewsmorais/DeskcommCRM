# Menu de cliques: o agente abre o chatbot no meio da conversa

Decisão do dono em 20/12/2026. Serve a qualquer comércio (barbearia, manicure,
clínica, loja), não só ao exemplo da barbearia.

## O que o dono pediu

1. Na mesma conversa, o **agente de IA** conversa e, na hora certa, **abre um menu**.
2. O menu é **só de cliques**: o cliente não precisa escrever.
3. Cada opção leva a um destino: **continuar com um agente** (vendas, suporte),
   **passar para uma pessoa**, **agendar** (profissional → horário → confirmação)
   ou **seguir um passo a passo** dentro do próprio chatbot, sem o agente.
4. Sempre dá para voltar ao menu.
5. O dono monta tudo pela tela, sem programar.
6. A agenda é a do nosso sistema. A ligação com o sistema de agenda de cada
   cliente fica para depois, caso a caso.

## O que já existia (medido no código em 20/12)

O **Chatbot Builder** (`lib/chatbot/`, tela `Agentes de IA › Chatbots`) já tem
quase tudo:

| Pedido | Passo do chatbot que já faz |
|---|---|
| Menu de opções | "Pedir para escolher" (até 10 opções, uma saída por opção) |
| Escolher profissional | "Pedir para escolher" com um caminho por profissional |
| Horário livre e marcação | "Agendar horário" (agenda e responsável por passo, confere de novo ao marcar) |
| Continuar com o agente X | "Transferir p/ agentes de IA" com agente escolhido |
| Pessoa atender | "Transferir p/ equipe" e "Transferir p/ atendente" |
| Voltar ao menu / submenu | "Acionar outro fluxo" (pode chamar o próprio fluxo) |

E, quando um fluxo está esperando resposta, o chatbot responde **antes** da IA
(`drain.ts`): o agente fica calado até o fluxo acabar ou devolver a conversa.

Correção do que foi dito na conversa: os "fluxos de atendimento"
(`lib/followup/atendimento.ts`) e os follow-ups NÃO são o chatbot. A primeira
leitura foi feita neles, e por isso parecia faltar muito mais.

## O que falta, e é o que esta entrega constrói

### 1. O agente abrir o menu (passo novo "Iniciar pelo agente de IA")

- Passo de início novo no chatbot, com um campo **"Quando o agente deve abrir"**
  (ex.: "quando o cliente quiser marcar um horário").
- O agente ganha a ferramenta `open_chatbot_menu`. Ela só lista os chatbots
  **ligados** que têm esse início, cada um com o "quando abrir" escrito pelo dono.
- Ao chamar, o sistema dá a partida no fluxo pela mesma porta do "Iniciar
  manualmente" (`chatbot.inicio_requested`). O menu leva a própria pergunta,
  então o agente não escreve mais nada naquele turno.
- Grupo, contato bloqueado, conversa com atendente e prévia não abrem menu.

### 2. Só clicar: a enquete do WhatsApp

- Número da API oficial da Meta: as opções já viram botões (não muda).
- Número por QR Code (WAHA, motor NOWEB): botão e lista não existem nesse
  motor. O clique possível é a **enquete**. A documentação do WAHA diz que o
  NOWEB envia enquete e recebe o voto pelo evento `poll.vote`.
- "Pedir para escolher", "Agendar horário" e "Reagendar horário" ganham a opção
  **"Mostrar como enquete"**. Desligada por padrão: fluxo que já existe não muda.
- **Plano B automático:** se a enquete falhar no envio, ou se a pergunta passar
  do tamanho que a enquete aceita, sai o texto numerado de sempre.
- O voto chega como uma mensagem do cliente com o texto da opção. O chatbot já
  reconhece opção pelo texto, então o resto do caminho não muda, e a equipe vê
  na conversa o que o cliente escolheu.
- `poll.vote` entra no `WHATSAPP_HOOK_EVENTS` dos três composes (mesmo caminho
  das reações em 15/11): chega a quem já instalou pelo `update.sh`.

### 3. Troca de agente sem roteador (Opção B)

Já resolvida pelo que existe: o "Transferir p/ agentes de IA" com agente
escolhido vale até o fim do atendimento e fica ACIMA do roteador
(`resolve-turn-agent.ts`, degrau 0b). Não exige roteador.

## O que NÃO entra agora

- Ligar com o sistema de agenda do cliente (MCP/API): depois da conversa com o
  dono da barbearia.
- Modelos prontos por tipo de negócio: próxima etapa, depois desta provada.
- Aviso automático "nenhum voto chegou": depende de medir o voto num número real.

## O que ainda precisa de prova real

O voto da enquete chegar num número de WhatsApp de verdade, na versão do WAHA
da VPS. A documentação promete; o teste com número de teste confirma.
