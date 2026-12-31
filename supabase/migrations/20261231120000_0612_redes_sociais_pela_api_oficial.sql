-- manifest: Instagram, Messenger, TikTok e Telegram ligados direto na API oficial de cada rede; comentário em publicação começa fluxo do chatbot.
--
-- 0612 — Instagram, Messenger, TikTok e Telegram pela API oficial (31/12/2026)
--
-- Até aqui o Instagram só entrava por um intermediário pago (`zernio_social`). As quatro
-- redes passam a ser providers próprios, com as MESMAS quatro colunas: a conta, o
-- acesso cifrado, a renovação cifrada (TikTok) e o vencimento do acesso.
--
-- `rede_comentarios` guarda o comentário que aciona um fluxo. A Meta deixa mandar UMA
-- mensagem direta por comentário, em até 7 dias; `direto_enviado_em` é a trava disso.
--
-- Constraints trocadas dentro de `do`: se o `add` falhar, a de antes continua de pé.
-- Alargamento puro, sem backfill. O bloco final repete o da 0611: coluna nova em
-- channel_sessions nasce ilegível para o login, e os dois tokens novos continuam assim.
-- Idempotente.

alter table public.channel_sessions
  add column if not exists rede_conta_id text,
  add column if not exists rede_token_encrypted bytea,
  add column if not exists rede_renovacao_encrypted bytea,
  add column if not exists rede_token_expira_em timestamptz;

do $$
begin
  alter table public.channel_sessions drop constraint if exists channel_sessions_provider_check;
  alter table public.channel_sessions add constraint channel_sessions_provider_check
    check (provider = any (array['waha'::text, 'meta_cloud'::text, 'zernio'::text, 'wacalls'::text, 'zernio_social'::text, 'datafy'::text, 'webchat'::text, 'instagram'::text, 'facebook'::text, 'tiktok'::text, 'telegram'::text]));
  alter table public.channel_sessions drop constraint if exists channel_sessions_provider_ref_check;
  alter table public.channel_sessions add constraint channel_sessions_provider_ref_check check (
    (provider = 'waha'       and waha_session_name    is not null) or
    (provider = 'meta_cloud' and meta_phone_number_id is not null) or
    (provider in ('zernio', 'zernio_social') and zernio_account_id is not null) or
    (provider = 'wacalls'    and wacalls_session_id    is not null) or
    (provider = 'datafy'     and datafy_phone_number_id is not null) or
    (provider = 'webchat'    and webchat_key           is not null) or
    (provider in ('instagram', 'facebook', 'tiktok', 'telegram') and rede_conta_id is not null)
  );
  alter table public.conversations drop constraint if exists conversations_channel_check;
  alter table public.conversations add constraint conversations_channel_check
    check (channel in ('whatsapp', 'instagram', 'facebook', 'webchat', 'tiktok', 'telegram'));
  alter table public.webhook_events_log drop constraint if exists webhook_events_log_provider_check;
  alter table public.webhook_events_log add constraint webhook_events_log_provider_check
    check (provider in ('waha', 'nuvemshop', 'generic', 'meta_cloud', 'zernio', 'datafy',
                        'instagram', 'facebook', 'tiktok', 'telegram'));
end $$;

comment on column public.channel_sessions.rede_conta_id is
  'Conta nas redes ligadas direto na API oficial (providers instagram, facebook, tiktok e telegram): id da conta profissional, da Página, open_id ou id do robô. É o sessionRef e a chave do webhook. Migration 0612.';
comment on column public.channel_sessions.rede_token_encrypted is
  'Acesso da conta, cifrado por fn_encrypt_oauth. Nunca volta para a tela nem para o log. Migration 0612.';

create unique index if not exists channel_sessions_rede_conta_ativa_unique
  on public.channel_sessions (provider, rede_conta_id)
  where rede_conta_id is not null and archived_at is null;

create table if not exists public.rede_comentarios (
  id                  uuid        not null default gen_random_uuid() primary key,
  organization_id     uuid        not null references public.organizations(id) on delete cascade,
  channel_session_id  uuid        not null references public.channel_sessions(id) on delete cascade,
  comentario_id       text        not null,
  publicacao_id       text,
  autor_id            text        not null,
  contact_id          uuid        references public.contacts(id) on delete set null,
  conversation_id     uuid        references public.conversations(id) on delete set null,
  flow_id             uuid        references public.chatbot_flows(id) on delete set null,
  respondido_em       timestamptz,
  direto_enviado_em   timestamptz,
  created_at          timestamptz not null default now(),
  unique (organization_id, comentario_id)
);
comment on table public.rede_comentarios is
  'Comentários em publicações que acionaram (ou não) um fluxo. Guarda o direito à ÚNICA mensagem direta que a Meta permite por comentário (direto_enviado_em) e evita repetir o fluxo para a mesma pessoa na mesma publicação. Migration 0612.';
create index if not exists idx_rede_comentarios_direto
  on public.rede_comentarios (organization_id, conversation_id, created_at desc)
  where direto_enviado_em is null;
create unique index if not exists rede_comentarios_um_fluxo_por_publicacao
  on public.rede_comentarios (organization_id, flow_id, publicacao_id, autor_id)
  where flow_id is not null;
create index if not exists idx_rede_comentarios_canal on public.rede_comentarios (channel_session_id);
create index if not exists idx_rede_comentarios_contato on public.rede_comentarios (contact_id);
create index if not exists idx_rede_comentarios_fluxo on public.rede_comentarios (flow_id);

alter table public.rede_comentarios enable row level security;
drop policy if exists tenant_isolation_rede_comentarios_select on public.rede_comentarios;
create policy tenant_isolation_rede_comentarios_select on public.rede_comentarios
  for select to authenticated
  using (organization_id in (select public.fn_user_org_ids()));
revoke all on public.rede_comentarios from anon, authenticated;
grant select on public.rede_comentarios to authenticated;
grant all on public.rede_comentarios to service_role;

-- Anonimizar o contato (LGPD) limpa também o rastro do comentário.
-- A identidade na rede (e no chat do site) é a pessoa: sai junto com o telefone. Sem ela,
-- quem voltar a escrever vira contato novo, como já é no WhatsApp.
create or replace function public.fn_redigir_identidade_social() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.social_identity := null;
  return new;
end $$;
revoke execute on function public.fn_redigir_identidade_social() from public, anon, authenticated;
grant execute on function public.fn_redigir_identidade_social() to service_role;
create or replace function public.fn_redigir_rede_comentarios() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- O id da conversa na rede também é o da pessoa.
  if old.social_identity is not null then
    update public.conversations set provider_conversation_id = null
     where organization_id = new.organization_id and contact_id = new.id;
  end if;
  -- O id do comentário leva ao texto e ao perfil na própria rede: sai junto com o autor.
  update public.rede_comentarios
     set autor_id = 'anonimizado:' || id,
         comentario_id = 'anonimizado:' || id,
         direto_enviado_em = coalesce(direto_enviado_em, now())
   where organization_id = new.organization_id and contact_id = new.id;
  return new;
end $$;
revoke execute on function public.fn_redigir_rede_comentarios() from public, anon, authenticated;
grant execute on function public.fn_redigir_rede_comentarios() to service_role;
drop trigger if exists trg_redigir_identidade_social on public.contacts;
create trigger trg_redigir_identidade_social before update of is_anonymized on public.contacts
  for each row when (new.is_anonymized is true and old.is_anonymized is distinct from true)
  execute function public.fn_redigir_identidade_social();
drop trigger if exists trg_redigir_rede_comentarios on public.contacts;
create trigger trg_redigir_rede_comentarios after update of is_anonymized on public.contacts
  for each row when (new.is_anonymized is true and old.is_anonymized is distinct from true)
  execute function public.fn_redigir_rede_comentarios();

do $$
declare v_colunas text;
begin
  select string_agg(format('%I', attname), ', ' order by attnum) into v_colunas
    from pg_attribute
   where attrelid = 'public.channel_sessions'::regclass
     and attnum > 0 and not attisdropped
     and attname not in ('webhook_path_token', 'webhook_secret_encrypted',
                         'zernio_token_encrypted', 'datafy_token_encrypted',
                         'rede_token_encrypted', 'rede_renovacao_encrypted');
  revoke select on public.channel_sessions from anon, authenticated;
  execute format('grant select (%s) on public.channel_sessions to authenticated', v_colunas);
end $$;

notify pgrst, 'reload schema';
