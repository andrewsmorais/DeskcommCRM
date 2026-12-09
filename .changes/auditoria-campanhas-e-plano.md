---
impacto: nada_mudou
secao: corrigido
titulo: Campanhas paradas de uma empresa não travam mais as campanhas das outras
---

Uma auditoria de segurança achou dois defeitos, e os dois foram corrigidos.

O primeiro: o envio de campanhas olhava sempre as mesmas 30 campanhas mais
antigas da instalação. Quando essas 30 estavam paradas (empresa sem o recurso de
campanhas, semana inteira desligada ou número desconectado), as campanhas das
outras empresas ficavam "em andamento" sem enviar nada. Agora cada rodada passa
para o fim da fila as campanhas que já olhou. Também deixou de ser possível
salvar uma campanha com todos os dias da semana desligados, e pausar ou cancelar
uma campanha passou a funcionar mesmo sem o recurso de campanhas.

O segundo: ao ativar o plano sob medida, uma assinatura do Asaas ainda pendente
ou suspensa não pedia confirmação e continuava cobrando o cliente. Agora toda
cobrança que ainda está ativa no Asaas pede confirmação e é cancelada antes da
troca. A atualização não pede ação manual.
