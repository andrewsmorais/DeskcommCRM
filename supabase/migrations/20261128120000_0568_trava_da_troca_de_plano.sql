-- Trava curta da troca de plano (auditoria de segurança de 21/11/2026).
--
-- `POST`/`DELETE /api/v1/billing/trocar-plano` mudam o valor da recorrência no
-- Asaas ANTES de gravar a troca no banco, e desfazem no Asaas quando o banco
-- recusa. Com dois pedidos ao mesmo tempo, os dois mudavam o Asaas e o
-- "desfazer" do perdedor — feito com o valor que ele leu antes — sobrescrevia o
-- do vencedor: a recorrência ficava cobrando um valor e o banco dizendo outro
-- (reproduzido na auditoria: 8990 contra 34990).
--
-- O `updated_at` não serve de trava sozinho: o gatilho
-- `update_subscriptions_updated_at` o reescreve com `now()` em todo UPDATE, então
-- um pedido que lê a linha DEPOIS da reivindicação de outro passa na conferência.
-- Esta coluna é a trava: quem vai mexer no Asaas grava aqui um prazo curto, com
-- a condição de que esteja vazio ou vencido; a gravação final a limpa. Um
-- processo que morre no meio não prende a assinatura: o prazo vence sozinho.
--
-- Idempotente; nenhuma linha existente muda.
alter table public.subscriptions
  add column if not exists troca_em_curso_ate timestamptz;

comment on column public.subscriptions.troca_em_curso_ate is
  'Trava curta da troca de plano: enquanto no futuro, outro pedido de troca ou desistência é recusado (409) antes de mexer no Asaas. Vazio ou vencido = livre. Ver app/api/v1/billing/trocar-plano/route.ts.';
