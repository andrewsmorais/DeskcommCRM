-- 0589 — Cobrança pelo agente: conexão com o banco do cliente e as cobranças.
--
-- Desenho em docs/superpowers/specs/2026-12-15-cobranca-pelo-agente-design.md.
--
-- Duas tabelas SÓ DE SERVIDOR, o mesmo desenho de `ad_insights_connections`
-- (0214): RLS ligada com ZERO policies e grants revogados de anon/authenticated.
-- A anon key vai para o browser; tabela sem policy e sem grant não é servida
-- pelo PostgREST de jeito nenhum. A tela lê com o service role, filtrando a
-- organização no servidor, depois de conferir o papel.
--
--   payment_connections — a chave da API do banco (cifrada por fn_encrypt_oauth),
--     o token do endereço do aviso, o token que o banco manda no cabeçalho do
--     aviso (cifrado), o teto por cobrança e o agente de recuperação.
--   payment_charges — cada cobrança criada pelo agente, ligada a contato,
--     negócio, conversa e agente. A cobrança sobrevive ao contato/negócio
--     apagado (FK `on delete set null`): o dinheiro recebido não some da tela.
--
-- Idempotente: pode ser reaplicada.

create table if not exists public.payment_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null,
  environment text not null default 'production',
  api_key_encrypted bytea not null,
  api_key_last4 text,
  webhook_path_token text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  webhook_auth_encrypted bytea,
  provider_webhook_id text,
  status text not null default 'active',
  status_reason text,
  max_amount_cents bigint,
  recovery_agent_id uuid references public.ai_agents(id) on delete set null,
  recovery_after_minutes integer not null default 300,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint payment_connections_provider_conhecido check (provider in ('asaas')),
  constraint payment_connections_environment_conhecido check (environment in ('sandbox', 'production')),
  constraint payment_connections_status_conhecido check (status in ('active', 'error')),
  constraint payment_connections_teto_positivo check (max_amount_cents is null or max_amount_cents > 0),
  constraint payment_connections_espera_valida check (recovery_after_minutes between 30 and 10080)
);

comment on table public.payment_connections is
  'Banco do cliente conectado para o agente cobrar (Asaas primeiro). Server-side only: RLS ligada sem policies e grants revogados de anon/authenticated. A chave nunca volta ao browser.';

delete from public.payment_connections a
  using public.payment_connections b
 where a.organization_id = b.organization_id
   and a.provider = b.provider
   and a.updated_at < b.updated_at;

create unique index if not exists payment_connections_org_provider_uk
  on public.payment_connections (organization_id, provider);
create unique index if not exists payment_connections_path_token_uk
  on public.payment_connections (webhook_path_token);

create table if not exists public.payment_charges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  connection_id uuid references public.payment_connections(id) on delete set null,
  provider text not null,
  provider_checkout_id text,
  provider_payment_id text,
  link text,
  amount_cents bigint not null,
  currency text not null default 'BRL',
  description text not null,
  contact_id uuid references public.contacts(id) on delete set null,
  lead_id uuid references public.crm_leads(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  agent_id uuid references public.ai_agents(id) on delete set null,
  status text not null default 'pending',
  paid_at timestamptz,
  expires_at timestamptz,
  last_checked_at timestamptz,
  recovery_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_charges_provider_conhecido check (provider in ('asaas')),
  constraint payment_charges_status_conhecido
    check (status in ('pending', 'paid', 'expired', 'canceled', 'refunded')),
  constraint payment_charges_valor_positivo check (amount_cents > 0),
  constraint payment_charges_moeda_iso check (currency ~ '^[A-Z]{3}$'),
  constraint payment_charges_paga_tem_data check (status <> 'paid' or paid_at is not null)
);

comment on table public.payment_charges is
  'Cobranças criadas pelo agente de IA no banco do cliente. Server-side only, como payment_connections.';

create unique index if not exists payment_charges_checkout_uk
  on public.payment_charges (organization_id, provider, provider_checkout_id)
  where provider_checkout_id is not null;
create index if not exists payment_charges_pendentes_idx
  on public.payment_charges (created_at)
  where status = 'pending';
create index if not exists payment_charges_org_recentes_idx
  on public.payment_charges (organization_id, created_at desc);
create index if not exists payment_charges_contato_idx
  on public.payment_charges (organization_id, contact_id);

alter table public.payment_connections enable row level security;
alter table public.payment_charges enable row level security;
revoke all on public.payment_connections from anon, authenticated;
revoke all on public.payment_charges from anon, authenticated;
grant select, insert, update, delete on public.payment_connections to service_role;
grant select, insert, update, delete on public.payment_charges to service_role;

drop trigger if exists trg_payment_connections_updated_at on public.payment_connections;
create trigger trg_payment_connections_updated_at
  before update on public.payment_connections
  for each row execute function public.fn_set_updated_at();
drop trigger if exists trg_payment_charges_updated_at on public.payment_charges;
create trigger trg_payment_charges_updated_at
  before update on public.payment_charges
  for each row execute function public.fn_set_updated_at();

notify pgrst, 'reload schema';
