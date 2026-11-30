---
impacto: nada_mudou
secao: corrigido
titulo: Segurança — três falhas confirmadas no banco e corrigidas
---

Três itens da auditoria de segurança de 21/11/2026 que dependiam de teste foram confirmados num banco de teste em 30/11 e corrigidos:

- O endereço secreto de uma fonte da Captação (menu Webhooks › Receber dados) só pode ser lido por gerente ou administrador, como a própria tela já exigia. Antes, um usuário leitor conseguia lê-lo direto pela API do banco, e numa fonte de loja sem chave de assinatura esse endereço basta para enviar avisos de venda. Pelo MCP, quem está abaixo de gerente também deixa de receber o endereço.
- "Permissões avançadas" (telefone oculto e interface por membro) só podem ser ligadas no plano Escala, também pela API do banco. Desligar continua livre.
- Funil, chatbot, agente de IA, número de WhatsApp e membro da equipe não podem mais ser movidos de uma empresa para outra pela API do banco. Antes, isso permitia passar do limite do plano.
