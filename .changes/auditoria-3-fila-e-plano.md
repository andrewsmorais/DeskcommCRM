---
impacto: nada_mudou
secao: corrigido
titulo: Fila das campanhas com uma vaga por número e plano sob medida sem cobrança duplicada
---

Duas correções da auditoria de segurança de 11/12/2026. A fila das campanhas
passa a dar uma vaga por número: uma empresa com muitas campanhas em andamento
no mesmo número não atrasa mais as campanhas das outras empresas. E ativar o
plano sob medida da mesma empresa em duas abas ao mesmo tempo não cria mais uma
cobrança extra no Asaas: a segunda tentativa é recusada com um aviso para
recarregar a página, sem criar nada. A atualização aplica a mudança no banco
sozinha e não pede ação manual.
