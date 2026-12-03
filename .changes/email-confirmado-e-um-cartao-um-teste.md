---
impacto: capacidade_nova
secao: adicionado
titulo: Conta criada pela página de vendas confirma o e-mail, e cada cartão ganha um teste grátis só uma vez
---

A conta criada pelo checkout da página de vendas passa a nascer com o e-mail
a confirmar: o CRM mostra a tela "Confirme seu e-mail", manda um link pelo
e-mail da instalação (Resend ou SMTP) e só libera a entrada depois que o link
é aberto. Contas de convite, de cadastro pela tela e o dono da instalação não
mudam. Para quem vende pela página, o envio de e-mails da instalação precisa
estar ligado; sem ele, a tela avisa que o envio não está configurado.

A tabela nova `cartoes_que_usaram_teste` guarda a impressão (nunca o número)
de cada cartão que recebeu os 7 dias grátis: o mesmo cartão com outro CPF/CNPJ
paga a primeira mensalidade na hora. A atualização aplica a tabela sozinha.
