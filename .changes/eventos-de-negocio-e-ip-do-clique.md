---
impacto: nada_mudou
secao: corrigido
titulo: Segurança — eventos do funil só de quem pode, e o IP do clique sai na anonimização
---

Dois ajustes no banco, vindos da auditoria de segurança de 21/11/2026. O `update.sh` aplica os dois sozinho:

- Um membro com papel de leitor podia registrar uma mudança de etapa, uma venda ganha ou um pedido da Nuvemshop que nunca aconteceram. Isso disparava conversão para o Google Ads, follow-up de etapa e webhook de saída. Agora só quem pode mexer no funil registra esses eventos, e a mudança de etapa precisa ser a etapa que está gravada no negócio. Os eventos que só o sistema produz (venda ganha ou perdida, aniversário, avisos da Nuvemshop) não são mais aceitos de quem está logado.
- Desde a venda devolvida ao Pinterest, o link rastreável guardava o IP e o navegador de quem clicou. Agora, quando um contato é anonimizado, esses dois dados saem também. Quem já foi anonimizado é corrigido na atualização.
