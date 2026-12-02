---
impacto: nada_mudou
secao: corrigido
titulo: O agendador de tarefas voltou a subir
---

Um comentário com aspas na lista de tarefas automáticas, que entrou em 19/11/2026, fazia o agendador (`scheduler`) parar logo ao subir: em quem atualizasse, follow-ups, campanhas, avisos e limpezas deixariam de rodar. O comentário foi corrigido e um teste agora executa o script de verdade e confere que todas as tarefas são gravadas. Não é preciso fazer nada na VPS além da atualização normal.
