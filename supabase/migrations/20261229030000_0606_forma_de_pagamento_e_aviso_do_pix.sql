-- Forma de pagamento da assinatura (Pix ou cartão) e o e-mail de aviso de
-- vencimento do Pix (decisão do dono, 29/12/2026). A coluna é escrita pela
-- página de vendas (contratação e webhook do Asaas). Idempotente.
alter table public.subscriptions add column if not exists billing_type text;
alter table public.subscriptions drop constraint if exists subscriptions_billing_type_check;
alter table public.subscriptions
  add constraint subscriptions_billing_type_check check (billing_type in ('PIX','CREDIT_CARD'));
comment on column public.subscriptions.billing_type is
  'Como a recorrência é paga no Asaas. Nulo em assinatura anterior a 0606.';

alter table public.transactional_email_log
  drop constraint if exists transactional_email_log_tipo_check;
alter table public.transactional_email_log
  add constraint transactional_email_log_tipo_check check (tipo in (
    'boas_vindas','plano_contratado','plano_melhorado','plano_reduzido','reembolso',
    'escala_ativo','baseline','cancelamento','troca_agendada','troca_aguardando_pagamento',
    'lembrete_vencimento'
  ));
