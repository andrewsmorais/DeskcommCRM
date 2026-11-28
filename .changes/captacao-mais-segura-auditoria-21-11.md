---
impacto: nada_mudou
secao: corrigido
titulo: Segurança — a Captação confere melhor quem manda e o que é cada envio
---

Três ajustes na Captação, vindos da auditoria de segurança de 21/11/2026:

- Quando a fonte tem segredo e o sistema não consegue lê-lo naquele momento, o envio agora é recusado com "tente de novo" (as lojas reenviam sozinhas) e aparece no histórico da fonte. Antes ele entrava sem conferir a assinatura.
- Um aviso de venda só atualiza o negócio criado pela mesma fonte. Antes, um envio para outra fonte da mesma empresa podia mudar valor, link e etapa de um negócio que não era dela.
- O `?plataforma=cartpanda` na URL, sozinho, não transforma mais um formulário em aviso de loja. A CartPanda com evento de venda, as outras lojas e o formato ChatAI com evento continuam valendo em todos os planos. Formulários, RD Station e Respondi seguem sendo do plano Impulso.
