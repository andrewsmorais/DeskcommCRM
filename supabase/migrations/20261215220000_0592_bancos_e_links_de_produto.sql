-- 0592 — Cobrança pelo agente: Mercado Pago, InfinitePay e links de produto
--
-- Três mudanças, todas aditivas:
--
-- 1. Os CHECKs de banco (0589) passam a aceitar 'mercadopago' e 'infinitepay'.
--    Os adaptadores moram em lib/pagamentos/{mercadopago,infinitepay}.ts.
--
-- 2. `payment_connections.selected_at`: a empresa pode ter mais de um banco
--    conectado; o link novo do agente sai do escolhido por último. As cobranças
--    antigas seguem conferidas no banco delas. Backfill: quem já tinha conexão
--    (só o Asaas existia) fica escolhido desde o `updated_at`.
--
-- 3. `payment_product_links`: Kiwify, Cakto, Hotmart e Kirvano NÃO criam link
--    com valor livre pela API (Kiwify não tem rota de checkout; Cakto só cobra
--    oferta cadastrada e exige CPF; Hotmart e Kirvano vendem produto de preço
--    fixo). Então a empresa cola o link de checkout de cada produto, e o agente
--    manda o link certo. A confirmação do pagamento vem pelo aviso de venda que
--    JÁ EXISTE em Conexões (lib/webhooks/plataformas-de-venda.ts).
--
-- Server-side only, como as tabelas da 0589: RLS ligada sem policy, grants
-- revogados de anon/authenticated. Nenhuma função nova.
--
-- Idempotente: pode ser reaplicada.

alter table public.payment_connections
  drop constraint if exists payment_connections_provider_conhecido;
alter table public.payment_connections
  add constraint payment_connections_provider_conhecido
  check (provider in ('asaas', 'mercadopago', 'infinitepay'));

alter table public.payment_charges
  drop constraint if exists payment_charges_provider_conhecido;
alter table public.payment_charges
  add constraint payment_charges_provider_conhecido
  check (provider in ('asaas', 'mercadopago', 'infinitepay'));

alter table public.payment_connections
  add column if not exists selected_at timestamptz;
update public.payment_connections
   set selected_at = updated_at
 where selected_at is null;

comment on column public.payment_connections.selected_at is
  'Quando a organização escolheu este banco para o agente cobrar. O mais recente vale (lib/pagamentos/conexao.ts, conexaoDoAgente).';

create table if not exists public.payment_product_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  platform text not null,
  name text not null,
  price_cents bigint not null,
  checkout_url text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_product_links_plataforma_conhecida
    check (platform in ('kiwify', 'cakto', 'hotmart', 'kirvano')),
  constraint payment_product_links_nome_valido check (char_length(btrim(name)) between 2 and 120),
  constraint payment_product_links_preco_positivo check (price_cents > 0),
  constraint payment_product_links_link_https check (checkout_url ~ '^https://')
);

comment on table public.payment_product_links is
  'Links de checkout de produtos (Kiwify, Cakto, Hotmart, Kirvano) que o agente envia. Server-side only: RLS ligada sem policies e grants revogados de anon/authenticated.';

create unique index if not exists payment_product_links_org_link_uk
  on public.payment_product_links (organization_id, checkout_url);
create index if not exists payment_product_links_org_idx
  on public.payment_product_links (organization_id, name);

alter table public.payment_product_links enable row level security;
revoke all on public.payment_product_links from anon, authenticated;
grant select, insert, update, delete on public.payment_product_links to service_role;
