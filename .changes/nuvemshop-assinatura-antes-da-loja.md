---
impacto: nada_mudou
secao: corrigido
titulo: Segurança — avisos da Nuvemshop sem assinatura não deixam rastro na auditoria de outra empresa
---

Os avisos da Nuvemshop (pedidos e os três pedidos de LGPD) agora conferem a assinatura antes de procurar a loja. Antes, um envio falso com o número de uma loja ligada gravava uma linha de "assinatura inválida" na auditoria da empresa dona dessa loja, e a resposta diferente mostrava se a loja estava ligada. Agora o envio falso é recusado sem gravar nada, com a mesma resposta para qualquer loja.
