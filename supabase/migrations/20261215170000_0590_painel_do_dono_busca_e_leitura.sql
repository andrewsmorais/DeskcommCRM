-- 0590 · Painel do dono: busca de pessoa, histórico da empresa e a porta só de
-- leitura para o assistente do dono (pedido do dono, 15/12/2026).
--
-- O que o dono pediu: achar uma pessoa por nome, e-mail, telefone ou CPF/CNPJ
-- e ver o histórico inteiro dela (assinatura, trocas de plano, cancelamento,
-- reembolso, uso), e consultar os mesmos números pelo Telegram, por um
-- assistente que só LÊ.
--
-- Onde mora cada dado (DIRC — nada é copiado):
--   · o documento é `organizations.cnpj` (CPF ou CNPJ de quem comprou — 0507);
--   · nome, e-mail e telefone de quem comprou vivem em `auth.users` do
--     primeiro administrador, a mesma régua de `fn_admin_metricas_clientes`;
--   · o nome e e-mail do pagador no Asaas, em `asaas_customers`;
--   · o histórico de cobrança, em `event_log` (`reembolso.confirmado`,
--     `assinatura.*`, `plano.*`) e em `api_audit_log` (`billing.*`).
--
-- Três peças:
--   1. `fn_admin_situacao` — a classificação da situação de uma assinatura.
--      É a MESMA regra do CASE de `fn_admin_metricas_clientes` (0578); um
--      invariante (tests/invariants/painel-do-dono-busca-e-leitura.test.ts)
--      confere que as duas devolvem a mesma situação para as mesmas empresas.
--   2. `fn_admin_buscar_pessoa` e `fn_admin_historico_da_empresa` — só o
--      `service_role` executa; quem chama (a tela de /admin e a porta de
--      leitura) já provou ser dono da plataforma, e AUDITA cada consulta.
--   3. `platform_read_tokens` — a chave da porta de leitura. Guarda só o hash
--      SHA-256 (o texto aparece uma vez, na criação). Não é tabela de
--      organização: é da instalação, como `platform_admins`. RLS ligada sem
--      policy e grants revogados de anon/authenticated: só o servidor lê.
--
-- Idempotente.

-- ---- 1 · a situação de uma assinatura ----
create or replace function public.fn_admin_situacao(
  p_tem_assinatura boolean,
  p_status text,
  p_fim timestamptz,
  p_reembolsado boolean
)
returns text
language sql stable set search_path = ''
as $$
  select case
    when p_reembolsado then 'reembolsado'
    when not p_tem_assinatura then 'sem_assinatura'
    when p_status = 'trialing' and p_fim > now() then 'teste'
    when p_status = 'trialing' then 'teste_vencido'
    when p_status = 'active' and p_fim > now() then 'pagando'
    when p_status in ('active', 'past_due') then 'atrasado'
    when p_status = 'pending' then 'pendente'
    when p_status = 'suspended' then 'suspenso'
    when p_status = 'canceled' then 'cancelado'
    else 'pendente'
  end;
$$;

revoke execute on function public.fn_admin_situacao(boolean, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.fn_admin_situacao(boolean, text, timestamptz, boolean) to service_role;

-- ---- 2a · busca de pessoa ----
-- Termo com menos de 3 caracteres não busca nada (devolve lista vazia): evita
-- que uma letra solta liste a base inteira. Os curingas do LIKE (% e _) que
-- vierem no termo são escapados — o termo é texto, nunca padrão.
create or replace function public.fn_admin_buscar_pessoa(p_termo text, p_limite integer default 20)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with pad as (
    select '%' || replace(replace(replace(lower(btrim(p_termo)), '\', '\\'), '%', '\%'), '_', '\_') || '%' as como,
           regexp_replace(coalesce(p_termo, ''), '\D', '', 'g') as digitos
     where length(btrim(coalesce(p_termo, ''))) >= 3
  ),
  membros as (
    select uo.organization_id, uo.role, uo.created_at,
           lower(u.email) as email,
           coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') as nome,
           nullif(regexp_replace(coalesce(u.raw_user_meta_data ->> 'phone', ''), '\D', '', 'g'), '') as telefone
      from public.user_organizations uo
      join auth.users u on u.id = uo.user_id
     where uo.revoked_at is null
  ),
  achados as (
    select o.id as organization_id, 'empresa'::text as onde
      from public.organizations o, pad
     where lower(o.display_name) like pad.como escape '\'
        or lower(o.legal_name) like pad.como escape '\'
    union
    select o.id, 'documento'
      from public.organizations o, pad
     where length(pad.digitos) >= 5
       and regexp_replace(coalesce(o.cnpj, ''), '\D', '', 'g') like '%' || pad.digitos || '%'
    union
    select m.organization_id, case when m.email like pad.como escape '\' then 'email'
                                   when lower(coalesce(m.nome, '')) like pad.como escape '\' then 'nome'
                                   else 'telefone' end
      from membros m, pad
     where m.email like pad.como escape '\'
        or lower(coalesce(m.nome, '')) like pad.como escape '\'
        or (length(pad.digitos) >= 8 and coalesce(m.telefone, '') like '%' || pad.digitos || '%')
    union
    select c.organization_id, 'pagador_asaas'
      from public.asaas_customers c, pad
     where lower(coalesce(c.name, '')) like pad.como escape '\'
        or lower(coalesce(c.email, '')) like pad.como escape '\'
  ),
  dono as (
    select distinct on (m.organization_id) m.organization_id, m.nome, m.email, m.telefone
      from membros m
     where m.role = 'admin'
     order by m.organization_id, m.created_at
  ),
  reembolso as (
    select distinct e.organization_id
      from public.event_log e
     where e.event_type = 'reembolso.confirmado'
       and e.organization_id in (select organization_id from achados)
  ),
  linhas as (
    select o.id as organization_id,
           o.display_name as empresa,
           o.legal_name as razao_social,
           o.cnpj as documento,
           o.created_at as entrou_em,
           coalesce(pl.slug, s.plan_type, 'sem_plano') as plano,
           public.fn_admin_situacao(s.id is not null, s.status, s.current_period_end, r.organization_id is not null) as situacao,
           d.nome, d.email, d.telefone,
           (select array_agg(distinct a2.onde order by a2.onde) from achados a2 where a2.organization_id = o.id) as onde
      from public.organizations o
      left join public.subscriptions s on s.organization_id = o.id
      left join public.plans pl on pl.id = s.plan_id
      left join reembolso r on r.organization_id = o.id
      left join dono d on d.organization_id = o.id
     where o.id in (select organization_id from achados)
  )
  select jsonb_build_object(
    'total', (select count(*) from linhas),
    'resultados', coalesce((
      select jsonb_agg(to_jsonb(l) order by l.entrou_em desc)
        from (select * from linhas order by entrou_em desc
               limit least(greatest(coalesce(p_limite, 20), 1), 100)) l), '[]'::jsonb)
  );
$$;

revoke execute on function public.fn_admin_buscar_pessoa(text, integer) from public, anon, authenticated;
grant execute on function public.fn_admin_buscar_pessoa(text, integer) to service_role;

-- ---- 2b · o histórico de uma empresa ----
-- Não leva texto de conversa nem de mensagem: só contagens. O dono decidiu
-- (15/12/2026) que o conteúdo das conversas dos clientes fica fora.
create or replace function public.fn_admin_historico_da_empresa(p_org uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with o as (
    select * from public.organizations where id = p_org
  ),
  s as (
    select s.*, pl.slug as plano_slug, pl.name as plano_nome
      from public.subscriptions s
      left join public.plans pl on pl.id = s.plan_id
     where s.organization_id = p_org
     limit 1
  ),
  reemb as (
    select max(created_at) as em from public.event_log
     where organization_id = p_org and event_type = 'reembolso.confirmado'
  )
  select case when not exists (select 1 from o) then null else jsonb_build_object(
    'empresa', (select jsonb_build_object(
        'organization_id', o.id,
        'empresa', o.display_name,
        'razao_social', o.legal_name,
        'documento', o.cnpj,
        'status', o.status,
        'entrou_em', o.created_at,
        'configurou_em', o.onboarded_at,
        'suspensa_em', o.suspended_at,
        'empresa_de_teste', coalesce((o.settings ->> 'excluir_das_metricas')::boolean, false))
      from o),
    'assinatura', (select jsonb_build_object(
        'situacao', public.fn_admin_situacao(true, s.status, s.current_period_end, (select em from reemb) is not null),
        'status', s.status,
        'plano', coalesce(s.plano_slug, s.plan_type, 'sem_plano'),
        'plano_nome', s.plano_nome,
        'ciclo', s.billing_cycle,
        'atendentes', s.seats,
        'valor_contratado_cents', s.contracted_amount_cents,
        'periodo_inicio', s.current_period_start,
        'periodo_fim', s.current_period_end,
        'assinou_em', s.created_at,
        'cancelou_em', s.canceled_at,
        'reembolsado_em', (select em from reemb),
        'troca_para', s.troca_plano,
        'troca_tipo', s.troca_tipo,
        'troca_efetiva_em', s.troca_efetiva_em,
        'asaas_assinatura', s.asaas_subscription_id)
      from s),
    'situacao_sem_assinatura', case when exists (select 1 from s) then null
      else public.fn_admin_situacao(false, null, null, (select em from reemb) is not null) end,
    'pessoas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'nome', coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
          'email', u.email,
          'telefone', nullif(regexp_replace(coalesce(u.raw_user_meta_data ->> 'phone', ''), '\D', '', 'g'), ''),
          'papel', uo.role,
          'entrou_em', uo.created_at,
          -- via to_jsonb: o Auth de teste (e versões antigas) pode não ter a coluna
          'ultimo_acesso', to_jsonb(u) ->> 'last_sign_in_at',
          'removido_em', uo.revoked_at)
        order by uo.created_at)
        from (select * from public.user_organizations where organization_id = p_org
               order by created_at limit 50) uo
        join auth.users u on u.id = uo.user_id), '[]'::jsonb),
    'linha_do_tempo', coalesce((
      select jsonb_agg(jsonb_build_object('quando', t.quando, 'tipo', t.tipo, 'origem', t.origem)
                       order by t.quando desc)
        from (
          select * from (
            select e.created_at as quando, e.event_type as tipo, 'evento'::text as origem
              from public.event_log e
             where e.organization_id = p_org
               and (e.event_type like 'assinatura.%' or e.event_type like 'reembolso.%'
                    or e.event_type like 'plano.%' or e.event_type like 'pagamento.%')
            union all
            select a.created_at, a.action, 'auditoria'
              from public.api_audit_log a
             where a.organization_id = p_org and a.action like 'billing.%'
          ) u
          order by u.quando desc
          limit 100) t), '[]'::jsonb),
    'uso', jsonb_build_object(
      'contatos', (select count(*) from public.contacts where organization_id = p_org),
      'agentes_de_ia', (select count(*) from public.ai_agents where organization_id = p_org),
      'numeros_de_whatsapp', (select count(*) from public.channel_sessions where organization_id = p_org),
      'conversas_ultimos_30_dias', (select count(*) from public.conversations
                                     where organization_id = p_org and created_at > now() - interval '30 days'),
      'ia_por_mes', coalesce((
        select jsonb_agg(jsonb_build_object('mes', mes, 'usd_cents', usd) order by mes)
          from (select to_char(date_trunc('month', l.created_at), 'YYYY-MM') as mes,
                       coalesce(sum(l.cost_cents), 0)::bigint as usd
                  from public.llm_calls l
                 where l.organization_id = p_org
                   and l.created_at >= date_trunc('month', now()) - interval '5 months'
                 group by 1) m), '[]'::jsonb)),
    'clientes_no_asaas', coalesce((
      select jsonb_agg(distinct x) from (
        select asaas_customer_id as x from public.asaas_customers where organization_id = p_org
        union
        select asaas_customer_id from s where asaas_customer_id is not null) c), '[]'::jsonb)
  ) end;
$$;

revoke execute on function public.fn_admin_historico_da_empresa(uuid) from public, anon, authenticated;
grant execute on function public.fn_admin_historico_da_empresa(uuid) to service_role;

-- ---- 3 · a chave da porta de leitura ----
create table if not exists public.platform_read_tokens (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix text not null check (char_length(token_prefix) between 4 and 20),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null
);

comment on table public.platform_read_tokens is
  'Chave da porta SÓ DE LEITURA do painel do dono (assistente do dono, 0590). Guarda só o hash SHA-256. Da instalação, não de organização: só o servidor lê.';

alter table public.platform_read_tokens enable row level security;
revoke all on table public.platform_read_tokens from anon, authenticated;
