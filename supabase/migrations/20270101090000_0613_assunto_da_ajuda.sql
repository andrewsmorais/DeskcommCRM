-- 0613 · O ASSUNTO ESCOLHIDO NO CHAT DE AJUDA
--
-- O botão Ajuda ganhou portas de entrada (estratégia, criar agente, marketing, dúvida, erro,
-- elogio). A coluna guarda qual foi, para o dono separar erro e elogio de dúvida. Vocabulário
-- no TypeScript (`lib/ajuda/assuntos.ts`), sem CHECK: linha antiga fica nula.
alter table public.ajuda_mensagens add column if not exists assunto text;
comment on column public.ajuda_mensagens.assunto is
  'A porta escolhida no chat de ajuda (lib/ajuda/assuntos.ts). Nula = a pessoa só escreveu.';
