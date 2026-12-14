---
impacto: nada_mudou
secao: corrigido
titulo: Configuração de IA fora do alcance do cliente e link de confirmação de e-mail mais seguro
---

Três correções da auditoria de segurança de 14/12/2026. O gerente e o
administrador da empresa cliente não recebem mais o provedor, o modelo, os
preços, o teto nem o gasto de IA: as rotas de leitura respondem 403 para quem
não é dono da plataforma, e o cartão do agente, o histórico de versões e a
janela de publicar não mostram mais provedor e modelo. O link de confirmação de
e-mail passa a ser assinado com uma chave própria, e não mais com a chave do
agendador: links enviados antes da atualização deixam de valer uma vez, e o
botão "reenviar" manda outro. E, quando o dono do e-mail entra com o Google numa
conta criada pelo checkout (antes ou depois de confirmar o e-mail), a senha
escolhida no checkout é trocada, e as outras sessões, os tokens de API e os
fatores de dois passos criados antes caem. Quem comprou pelo checkout e depois
passa a entrar com o Google entra pelo Google ou por "esqueci a senha". A tela
Execuções também deixa de mostrar provedor, modelo, tokens e custo a quem não é
dono da plataforma. A atualização aplica a mudança no banco sozinha e não pede
ação manual.
