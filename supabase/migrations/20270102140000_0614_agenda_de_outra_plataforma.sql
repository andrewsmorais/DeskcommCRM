-- 0614 — A AGENDA DE OUTRA PLATAFORMA (pedido do dono, 02/01/2027).
--
-- O cliente que já usa outro sistema de agendamento continua com ele: o CRM lê de lá o
-- que está ocupado (link iCal, API ou aviso por webhook) e manda para lá o que o agente
-- marca, remarca e cancela. Três tabelas só do servidor, a troca atômica do espelho, e as
-- duas funções de ocupação externa (0260) passando a incluir esta fonte.
-- Idempotente: pode ser reaplicada.

create table if not exists public.agenda_externa_conexoes (
  id                uuid        not null default gen_random_uuid() primary key,
  organization_id   uuid        not null references public.organizations(id) on delete cascade,
  owner_user_id     uuid        references auth.users(id) on delete cascade,
  nome              text        not null,
  ativa             boolean     not null default true,
  leitura_modo      text        not null default 'nenhuma',
  leitura           jsonb       not null default '{}'::jsonb,
  escrita           jsonb,
  chave_enc         text,
  chave_cabecalho   text        not null default 'Authorization',
  aviso_token       text        not null unique,
  situacao          text        not null default 'connecting',
  falhas            integer     not null default 0,
  ultimo_erro       text,
  ultima_tentativa_at timestamptz,
  last_sync_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint agenda_externa_conexoes_modo_check check (leitura_modo in ('nenhuma', 'ical', 'api', 'webhook')),
  constraint agenda_externa_conexoes_situacao_check check (situacao in ('connecting', 'healthy', 'error'))
);
comment on table public.agenda_externa_conexoes is
  'A plataforma de agendamento que o cliente já usa: de onde ler o que está ocupado (link iCal, API ou aviso) e para onde mandar o que é marcado aqui. owner_user_id nulo = vale para todos. Só o servidor lê (tem chave e link privado). Migration 0614.';
create index if not exists idx_agenda_externa_conexoes_org
  on public.agenda_externa_conexoes (organization_id) where ativa;
create index if not exists idx_agenda_externa_conexoes_dono
  on public.agenda_externa_conexoes (owner_user_id);

create table if not exists public.agenda_externa_ocupacoes (
  id                uuid        not null default gen_random_uuid() primary key,
  organization_id   uuid        not null references public.organizations(id) on delete cascade,
  conexao_id        uuid        not null references public.agenda_externa_conexoes(id) on delete cascade,
  external_id       text        not null,
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  created_at        timestamptz not null default now(),
  constraint agenda_externa_ocupacoes_periodo_check check (ends_at > starts_at),
  unique (conexao_id, external_id)
);
comment on table public.agenda_externa_ocupacoes is
  'Espelho do que está ocupado na plataforma do cliente: só início e fim, nunca nome nem título. Migration 0614.';
create index if not exists idx_agenda_externa_ocupacoes_periodo
  on public.agenda_externa_ocupacoes (organization_id, conexao_id, starts_at);

create table if not exists public.agenda_externa_vinculos (
  id                uuid        not null default gen_random_uuid() primary key,
  organization_id   uuid        not null references public.organizations(id) on delete cascade,
  conexao_id        uuid        not null references public.agenda_externa_conexoes(id) on delete cascade,
  appointment_id    uuid        not null references public.calendar_appointments(id) on delete cascade,
  external_id       text,
  situacao          text        not null default 'tentar',
  enviado_inicio    timestamptz,
  enviado_fim       timestamptz,
  tentativas        integer     not null default 0,
  ultimo_erro       text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint agenda_externa_vinculos_situacao_check
    check (situacao in ('tentar', 'enviando', 'enviado', 'falhou', 'cancelado')),
  unique (conexao_id, appointment_id)
);
comment on table public.agenda_externa_vinculos is
  'Cada compromisso daqui mandado à plataforma do cliente: o id de lá e o horário que lá está, para remarcar e cancelar. Migration 0614.';
create index if not exists idx_agenda_externa_vinculos_org
  on public.agenda_externa_vinculos (organization_id, situacao);
create index if not exists idx_agenda_externa_vinculos_compromisso
  on public.agenda_externa_vinculos (appointment_id);

alter table public.agenda_externa_conexoes  enable row level security;
alter table public.agenda_externa_ocupacoes enable row level security;
alter table public.agenda_externa_vinculos  enable row level security;

-- Nenhuma das três é lida pelo navegador: a conexão guarda link privado e chave. A
-- policy existe como segunda camada; quem fecha a porta é o GRANT ausente.
drop policy if exists tenant_isolation_agenda_externa_conexoes_select on public.agenda_externa_conexoes;
create policy tenant_isolation_agenda_externa_conexoes_select on public.agenda_externa_conexoes
  for select to authenticated using (organization_id in (select public.fn_user_org_ids()));
drop policy if exists tenant_isolation_agenda_externa_ocupacoes_select on public.agenda_externa_ocupacoes;
create policy tenant_isolation_agenda_externa_ocupacoes_select on public.agenda_externa_ocupacoes
  for select to authenticated using (organization_id in (select public.fn_user_org_ids()));
drop policy if exists tenant_isolation_agenda_externa_vinculos_select on public.agenda_externa_vinculos;
create policy tenant_isolation_agenda_externa_vinculos_select on public.agenda_externa_vinculos
  for select to authenticated using (organization_id in (select public.fn_user_org_ids()));

revoke all on public.agenda_externa_conexoes  from anon, authenticated;
revoke all on public.agenda_externa_ocupacoes from anon, authenticated;
revoke all on public.agenda_externa_vinculos  from anon, authenticated;
grant all on public.agenda_externa_conexoes  to service_role;
grant all on public.agenda_externa_ocupacoes to service_role;
grant all on public.agenda_externa_vinculos  to service_role;

-- Troca o espelho de uma conexão de uma vez: sem transação, uma queda entre o apagar e
-- o gravar deixaria a agenda "livre" e o agente marcaria por cima.
create or replace function public.fn_agenda_externa_trocar(p_org uuid, p_conexao uuid, p_itens jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare v_total integer;
begin
  delete from public.agenda_externa_ocupacoes where organization_id = p_org and conexao_id = p_conexao;
  insert into public.agenda_externa_ocupacoes (organization_id, conexao_id, external_id, starts_at, ends_at)
  select p_org, p_conexao, i->>'id', (i->>'inicio')::timestamptz, (i->>'fim')::timestamptz
    from jsonb_array_elements(p_itens) i
  on conflict (conexao_id, external_id) do nothing;
  get diagnostics v_total = row_count;
  update public.agenda_externa_conexoes
     set situacao = 'healthy', falhas = 0, ultimo_erro = null, last_sync_at = now(), updated_at = now()
   where id = p_conexao and organization_id = p_org;
  return v_total;
end;
$$;
revoke execute on function public.fn_agenda_externa_trocar(uuid, uuid, jsonb) from public, anon, authenticated;
grant  execute on function public.fn_agenda_externa_trocar(uuid, uuid, jsonb) to service_role;

-- O que está diferente lá e aqui: o que ficou para tentar de novo e o que mudou sem
-- evento (pedido que expirou sozinho). No banco, porque "enviado e igual" é a maioria.
create or replace function public.fn_agenda_externa_pendentes(p_org uuid default null)
returns table (organization_id uuid, appointment_id uuid)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct v.organization_id, v.appointment_id
    from public.agenda_externa_vinculos v
    join public.agenda_externa_conexoes x on x.id = v.conexao_id and x.ativa and x.escrita is not null
    join public.calendar_appointments a on a.id = v.appointment_id
   where (p_org is null or v.organization_id = p_org)
     and a.ends_at > now()
     and (v.situacao = 'tentar'
          or (v.situacao = 'enviado'
              and (a.status = 'cancelled'
                   or v.enviado_inicio is distinct from a.starts_at
                   or v.enviado_fim is distinct from a.ends_at)))
   limit 300;
$$;
revoke execute on function public.fn_agenda_externa_pendentes(uuid) from public, anon, authenticated;
grant  execute on function public.fn_agenda_externa_pendentes(uuid) to service_role;

-- A MESMA pergunta de sempre ("o que de fora ocupa este dono?") passa a incluir a
-- plataforma do cliente. Estender a função, e não criar outra, é o que faz a grade, o
-- encaixe, o agente, o chatbot e a tela respeitarem sem cada um lembrar.
-- O nosso próprio compromisso volta no espelho depois de mandado: ele sai daqui, senão
-- ocuparia a agenda dos colegas e impediria remarcar para perto dele mesmo.
create or replace function public.fn_agenda_ocupacao_google_do_dono(
  p_org uuid,
  p_owner uuid,
  p_de timestamptz,
  p_ate timestamptz
)
returns table (
  starts_at timestamptz,
  ends_at timestamptz,
  transparency text,
  status text,
  connection_status text
)
language sql
stable
security definer
set search_path = public
as $$
  select e.starts_at, e.ends_at, e.transparency, e.status, c.status
    from public.calendar_selected_external_events e
    join public.calendar_connections c
      on c.organization_id = e.organization_id
     and c.id = e.connection_id
   where (auth.uid() is null
          or p_org in (select public.fn_user_org_ids())
          or public.fn_is_platform_admin())
     and e.organization_id = p_org
     and c.user_id = p_owner
     -- Cruzamento ESTRITO, a régua de `colide`: encostar não é ocupar.
     and e.starts_at < p_ate
     and e.ends_at > p_de
  union all
  select o.starts_at, o.ends_at, 'opaque'::text, 'confirmed'::text, x.situacao
    from public.agenda_externa_ocupacoes o
    join public.agenda_externa_conexoes x
      on x.id = o.conexao_id and x.organization_id = o.organization_id
   where (auth.uid() is null
          or p_org in (select public.fn_user_org_ids())
          or public.fn_is_platform_admin())
     and o.organization_id = p_org
     and x.ativa
     and x.leitura_modo <> 'nenhuma'
     and (x.owner_user_id is null or x.owner_user_id = p_owner)
     and o.starts_at < p_ate
     and o.ends_at > p_de
     and not exists (
       select 1
         from public.agenda_externa_vinculos v
         join public.calendar_appointments a on a.id = v.appointment_id
        where v.conexao_id = o.conexao_id
          and v.situacao <> 'falhou'
          and (v.external_id = o.external_id
               or (a.starts_at = o.starts_at and a.ends_at = o.ends_at
                   and a.status not in ('cancelled', 'no_show')))
     );
$$;

create or replace function public.fn_agenda_conexoes_google_do_dono(
  p_org uuid,
  p_owner uuid
)
returns table (
  status text,
  last_sync_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select c.status, c.last_sync_at
    from public.calendar_connections c
   where (auth.uid() is null
          or p_org in (select public.fn_user_org_ids())
          or public.fn_is_platform_admin())
     and c.organization_id = p_org
     and c.user_id = p_owner
  union all
  select x.situacao, x.last_sync_at
    from public.agenda_externa_conexoes x
   where (auth.uid() is null
          or p_org in (select public.fn_user_org_ids())
          or public.fn_is_platform_admin())
     and x.organization_id = p_org
     and x.ativa
     and x.leitura_modo <> 'nenhuma'
     and (x.owner_user_id is null or x.owner_user_id = p_owner);
$$;
revoke execute on function public.fn_agenda_ocupacao_google_do_dono(uuid, uuid, timestamptz, timestamptz) from public, anon;
grant  execute on function public.fn_agenda_ocupacao_google_do_dono(uuid, uuid, timestamptz, timestamptz) to authenticated, service_role;
revoke execute on function public.fn_agenda_conexoes_google_do_dono(uuid, uuid) from public, anon;
grant  execute on function public.fn_agenda_conexoes_google_do_dono(uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
