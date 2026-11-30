---
impacto: nada_mudou
secao: corrigido
titulo: Segurança — três reforços depois da auditoria de 21/11
---

Três camadas a mais de proteção, sugeridas pelas revisões independentes dos consertos da auditoria de segurança de 21/11/2026:

- O IP e o navegador de quem clicou num link rastreável e nunca mandou mensagem são apagados depois de 90 dias. A linha do clique, a campanha e a contagem de cliques por link continuam. Antes, esse par ficava guardado para sempre.
- O mesmo aviso de "mudou de etapa" não pode mais ser repetido pela sessão de um usuário enquanto o negócio não muda de etapa de novo, e a data de entrada na etapa passou a ser gravada só pelo sistema. Reordenar um card dentro da mesma coluna continua aparecendo no histórico do negócio, mas não dispara mais regras de automação, follow-up de etapa nem webhook de "mudou de etapa".
- A conversão de etapa do Google Ads, o follow-up de etapa (início e cancelamento), o aviso na Central e as regras de automação conferem no banco se o negócio está mesmo na etapa que o aviso diz antes de agir. Movimentos rápidos legítimos (passar por uma etapa e seguir para a próxima) continuam valendo.
