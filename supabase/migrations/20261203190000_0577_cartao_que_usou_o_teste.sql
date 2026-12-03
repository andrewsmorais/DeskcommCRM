-- 0577 — Um cartão, um teste grátis (decisão do dono em 03/12/2026).
--
-- O teste de 7 dias era conferido só pelo CPF/CNPJ: o mesmo cartão, com
-- documentos diferentes, ganhava um teste novo a cada cadastro. Esta tabela
-- guarda a IMPRESSÃO de cada cartão que já recebeu o teste — um HMAC-SHA256 do
-- número calculado pela página de vendas com segredo do servidor. O número do
-- cartão NUNCA chega ao banco, e a impressão não permite recuperá-lo.
--
-- Quem escreve e lê é só o servidor da página de vendas (service_role), na
-- rota `create-payment`: a linha é reservada ANTES de criar a assinatura com
-- teste (a chave primária decide a corrida entre duas compras com o mesmo
-- cartão) e apagada se a assinatura não chegar a ser criada.
--
-- `organization_id` vira nulo quando a organização é apagada, e a linha FICA:
-- apagar a empresa não devolve o direito ao teste. Não é tabela de tenant (não
-- é lida por ninguém de dentro do CRM), por isso não tem policy: RLS ligada e
-- nenhum acesso para anon/authenticated, como `asaas_customers`.
--
-- Idempotente.

create table if not exists public.cartoes_que_usaram_teste (
  impressao text primary key
    check (impressao ~ '^[0-9a-f]{64}$'),
  organization_id uuid references public.organizations(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.cartoes_que_usaram_teste is
  'Impressão (HMAC-SHA256, nunca o número) de cada cartão que já recebeu os 7 dias grátis. Só a página de vendas escreve, pelo service_role. Ver migration 0577.';

alter table public.cartoes_que_usaram_teste enable row level security;
revoke all on public.cartoes_que_usaram_teste from public, anon, authenticated;
grant select, insert, delete on public.cartoes_que_usaram_teste to service_role;
