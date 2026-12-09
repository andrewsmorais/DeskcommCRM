---
impacto: nada_mudou
secao: corrigido
titulo: O QR code do WhatsApp volta a aparecer para número novo
---

O WhatsApp passou a recusar a conexão do WAHA quando ele se apresentava com
a versão antiga do WhatsApp Web embutida na imagem, e o QR code de um número
novo ficava carregando para sempre. Agora o WAHA busca a versão atual do
WhatsApp Web toda vez que liga. A atualização aplica isso sozinha e reinicia
o WAHA uma vez; os números já conectados continuam conectados. Quem precisar
fixar uma versão pode definir WAHA_NOWEB_WA_VERSION no .env.
