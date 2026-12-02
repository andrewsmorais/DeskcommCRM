---
impacto: nada_mudou
secao: corrigido
titulo: A atualização não para mais por regras de um módulo que não está instalado
---

Numa instalação sem o módulo de honorários, a atualização aplicava o banco
inteiro, mas parava no fim com o aviso "REGRAS DE ISOLAMENTO AUSENTES" e deixava
o CRM fora do ar. As oito regras apontadas pertencem às tabelas de honorários,
que só passam a existir quando o administrador instala o módulo; o banco estava
íntegro e o aviso era falso. A conferência agora ignora as regras criadas dentro
do corpo de funções, que só valem quando a função é chamada, e continua cobrando
todas as outras. Não há ação manual para o operador.
