---
impacto: nada_mudou
secao: corrigido
titulo: Correções de segurança da auditoria — cobrança pelo agente, conta bancária e configuração de IA
---

O agente não gera mais link de pagamento por um valor menor que o valor do negócio
registrado pela equipe — pedido de desconto passa para uma pessoa —, e o valor cobrado
não substitui mais o valor do negócio. A conferência de pagamento passou a contar só o
pagamento daquela cobrança, mesmo que o banco devolva outros. E a chave do assistente do
dono deixa de funcionar na hora em que quem a criou perde o acesso completo ao painel.

A auditoria também fechou mais três pontos. Pela API do banco de dados, um administrador
de empresa conseguia gravar e publicar uma versão do agente com outro modelo de IA, que
rodava na chave da instalação: agora agente e versão só são gravados pelo servidor,
depois da trava da plataforma. Só o administrador da própria empresa conecta ou troca o
banco e os links de produto. E o cliente que já pagou o link mais novo não é mais passado
ao agente de recuperação por causa de um link antigo que ficou sem pagar.
