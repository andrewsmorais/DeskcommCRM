---
impacto: nada_mudou
secao: corrigido
titulo: Segurança — a Captação confere melhor quem manda e o que é cada envio
---

Ajustes na Captação, vindos da auditoria de segurança de 21/11/2026:

- Quando a fonte tem segredo e o sistema não consegue lê-lo naquele momento, o envio agora é recusado com "tente de novo" (as lojas reenviam sozinhas) e aparece no histórico da fonte. Antes ele entrava sem conferir a assinatura.
- Um aviso de venda só atualiza o negócio criado pela mesma fonte. Antes, um envio para outra fonte da mesma empresa podia mudar valor, link e etapa de um negócio que não era dela.
- O `?plataforma=cartpanda` na URL, sozinho, não transforma mais um formulário em aviso de loja. A CartPanda com evento de venda, as outras lojas e o formato ChatAI com evento continuam valendo em todos os planos. Formulários, RD Station e Respondi seguem sendo do plano Impulso.
- Um aviso cujo pedido já pertence a outra fonte da mesma empresa é recusado com uma resposta que a loja não reenvia, e aparece no histórico da fonte. Quando a Nuvemshop recria a fonte dela (porque a antiga foi apagada), os negócios da antiga passam para a nova. Se o banco falhar na hora de conferir, a resposta é "tente de novo". Aviso da CartPanda sem venda (pedido enviado, entregue) é ignorado em silêncio no Essencial, sem a loja desligar o webhook.
- No formato do Wix sem número de pedido, um carrinho abandonado novo da mesma pessoa, depois de uma compra, vira um negócio novo, em vez de sumir.
