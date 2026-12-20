---
impacto: capacidade_nova
secao: adicionado
titulo: O agente de IA abre um menu do chatbot no meio da conversa
---
O chatbot ganhou o passo de início "Iniciar pelo agente de IA". Nele, você escreve quando o agente deve abrir o fluxo (por exemplo, "quando o cliente quiser marcar um horário"). O agente conversa normalmente e, nessa hora, abre o menu: o cliente escolhe o profissional, marca o horário, fala com vendas ou com o suporte. Enquanto o menu espera a resposta, quem responde é o chatbot. Para devolver a conversa ao agente, use "Transferir p/ agentes de IA".

Os passos "Pedir para escolher", "Agendar horário" e "Reagendar horário" ganharam a opção "Mostrar como enquete". Em número conectado por QR Code, as opções saem como enquete do WhatsApp e o cliente só toca. Se a enquete não puder sair, as opções vão numeradas, como antes. A opção vem desligada: os fluxos que já existem não mudam. Tocar numa opção da enquete nunca conta como pedido para parar de receber mensagens, mesmo que a opção se chame "Cancelar" ou "Sair". O toque só vale enquanto o chatbot espera a resposta. Para receber o voto da enquete, a atualização acrescenta o evento `poll.vote` à conexão do WhatsApp. A atualização faz isso sozinha, sem você editar arquivo nenhum.
