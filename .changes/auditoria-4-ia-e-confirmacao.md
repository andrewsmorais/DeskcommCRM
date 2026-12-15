---
impacto: nada_mudou
secao: corrigido
titulo: Configuração de IA fora do alcance do cliente, links assinados com chave própria e conta do checkout protegida
---

Correções da auditoria de segurança de 14/12/2026. Quem não é dono da
plataforma não recebe mais provedor, modelo, chave, preços, teto, limites, tokens
nem custo de IA: nem na tela (cartão e editor do agente, histórico, janela de
publicar, Execuções, Evolução, execuções e teste do agente, roteador e "O que o
agente sabe"), nem pela API. O link de confirmação de e-mail, o convite de equipe
e os códigos de recuperação passam a usar chaves próprias, e não mais a chave do
agendador: links de confirmação e convites enviados antes da atualização deixam
de valer uma vez (o botão de reenviar ou de copiar o link gera outro), e os
códigos de recuperação já emitidos continuam valendo. Quando o dono do e-mail
entra com o Google numa conta criada pelo checkout, a senha escolhida no
checkout é trocada, e as outras sessões, os tokens de API, os fatores de dois
passos e os convites pendentes criados antes caem; a primeira tela é a Equipe,
com o aviso de conferir quem está lá. Uma sessão encerrada deixa de ler o banco
na hora, em vez de seguir valendo por até uma hora. E o banco deixa de entregar
a telemetria, o teto e as chaves de IA a quem não é dono da plataforma, mesmo
lido diretamente. A atualização aplica as
mudanças no banco sozinha e não pede ação manual.
