---
impacto: nada_mudou
secao: corrigido
titulo: Atualizar pelo terminal não dispara mais uma volta de versão no meio do caminho
---

O `update.sh` rodado à mão passa a segurar a mesma trava que o agente de
atualização automática usa. Antes, enquanto o CRM ficava parado aplicando o
banco, o agente via o site sem responder e mandava voltar para a versão
anterior ao mesmo tempo; as duas atualizações mexiam no banco juntas e a
atualização parava acusando regra de isolamento ausente. Agora, se já houver
uma atualização rodando, o `update.sh` espera até um minuto e, se ela não
terminar, para sem mexer em nada e diz o porquê. A atualização pelo botão da
tela segue funcionando. Não há ação manual nesta entrega.
