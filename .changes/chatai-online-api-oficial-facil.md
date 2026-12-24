---
impacto: capacidade_nova
secao: adicionado
titulo: Botão "Conectar com a Meta" para ligar a API oficial do WhatsApp sem copiar código
---

Em Conexões › API Oficial (Meta) há o botão "Conectar com a Meta": abre a janela da
própria Meta, a pessoa entra com o Facebook, escolhe ou cria a conta do WhatsApp
Business e o número, e o canal volta ligado, com o webhook registrado sozinho. O botão
aparece quando quem administra a instalação preenche, em Admin › API Oficial (Meta), o
ID do app e o ID da configuração do cadastro incorporado (ou `META_APP_ID` e
`META_EMBEDDED_SIGNUP_CONFIG_ID` no `.env`), além da chave secreta que já existia. A
API oficial passa a ser extra cobrado à parte (`api_oficial`, ligado em Admin ›
Organizações): sem ele, conectar o número oficial, pelo botão ou à mão, é recusado e a
tela mostra o aviso de contratar. A conexão manual continua igual para quem tem o extra. O banco ganha duas colunas pela migration 0602, aplicada
pelo `update.sh`; sem esses valores nada muda.
