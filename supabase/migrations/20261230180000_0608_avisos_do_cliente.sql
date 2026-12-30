-- Os avisos que dependem do tempo (`lib/emails-transacionais/avisos-do-cliente.ts`):
-- Pix não pago, e-mail não confirmado, WhatsApp não conectado, teste acabando,
-- pagamento recebido e pagamento em atraso. Pedido do dono, 30/12/2026. Idempotente.
alter table public.transactional_email_log
  drop constraint if exists transactional_email_log_tipo_check;
alter table public.transactional_email_log
  add constraint transactional_email_log_tipo_check check (tipo in (
    'boas_vindas','plano_contratado','plano_melhorado','plano_reduzido','reembolso',
    'escala_ativo','baseline','cancelamento','troca_agendada','troca_aguardando_pagamento',
    'lembrete_vencimento','confirmar_email','pix_pendente','whatsapp_nao_conectado',
    'teste_acabando','pagamento_recebido','pagamento_atrasado'
  ));
