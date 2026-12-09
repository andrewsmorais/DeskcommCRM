-- 0578 — Métricas de clientes do painel do dono: situação de cada empresa,
-- filtros por período e plano, e a lista de contato para remarketing.
--
-- Pedido do dono do ChatAI Online (09/12/2026): quantas empresas estão em teste,
-- pagando, atrasadas, canceladas e reembolsadas; quantas em cada plano; quanto
-- cada uma gasta de IA; e o nome, o e-mail e o telefone de quem saiu, para
-- remarketing. Os dados já existiam (assinatura, aviso de reembolso no
-- `event_log`, telefone do checkout em `auth.users.raw_user_meta_data`); faltava
-- a leitura.
--
-- A SITUAÇÃO segue a mesma régua de `lib/billing.ts` (assinatura vale enquanto
-- `current_period_end` está no futuro), para o painel não contar como "pagando"
-- quem o produto já bloqueou:
--   teste          trialing, período no futuro
--   teste_vencido  trialing, período vencido ou sem data
--   pagando        active, período no futuro
--   atrasado       past_due, ou active com o período vencido
--   pendente       pending (pagamento não concluído)
--   suspenso       suspended (estorno ou contestação sem aviso de reembolso)
--   cancelado      canceled
--   reembolsado    há `reembolso.confirmado` no event_log da organização
--   sem_assinatura nenhuma linha em subscriptions
--
-- Dado pessoal (LGPD): a função só é executável pelo `service_role` e só a tela
-- do super-admin a chama; a exportação em planilha é auditada pela rota.
-- Idempotente: `create or replace` + o mesmo bloco de revoke/grant.

create or replace function public.fn_admin_metricas_clientes(
  p_desde timestamptz,
  p_ate timestamptz,
  p_plano text default null,
  p_situacao text default null,
  p_incluir_teste boolean default false,
  p_limite integer default 500
)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with orgs as (
    select o.id, o.display_name as name, o.created_at
      from public.organizations o
     where p_incluir_teste or not coalesce((o.settings ->> 'excluir_das_metricas')::boolean, false)
  ),
  reembolso as (
    select e.organization_id, max(e.created_at) as em
      from public.event_log e
     where e.event_type = 'reembolso.confirmado'
     group by e.organization_id
  ),
  dono as (
    -- O primeiro administrador da empresa é o contato (quem comprou no checkout).
    select distinct on (uo.organization_id)
           uo.organization_id, u.email,
           coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') as nome,
           nullif(regexp_replace(coalesce(u.raw_user_meta_data ->> 'phone', ''), '\D', '', 'g'), '') as telefone
      from public.user_organizations uo
      join auth.users u on u.id = uo.user_id
     where uo.revoked_at is null and uo.role = 'admin'
     order by uo.organization_id, uo.created_at
  ),
  ia as (
    select l.organization_id, coalesce(sum(l.cost_cents), 0) as usd_cents
      from public.llm_calls l
     where l.created_at >= p_desde and l.created_at < p_ate
     group by l.organization_id
  ),
  base as (
    select o.id as organization_id,
           o.name as empresa,
           o.created_at as entrou_em,
           coalesce(pl.slug, s.plan_type, 'sem_plano') as plano,
           case
             when r.organization_id is not null then 'reembolsado'
             when s.id is null then 'sem_assinatura'
             when s.status = 'trialing' and s.current_period_end > now() then 'teste'
             when s.status = 'trialing' then 'teste_vencido'
             when s.status = 'active' and s.current_period_end > now() then 'pagando'
             when s.status in ('active', 'past_due') then 'atrasado'
             when s.status = 'pending' then 'pendente'
             when s.status = 'suspended' then 'suspenso'
             when s.status = 'canceled' then 'cancelado'
             else 'pendente'
           end as situacao,
           -- Valor do mês: o contratado (já com os seats) dividido pelo ciclo;
           -- sem ele, o preço de tabela do plano.
           round(case
             when s.contracted_amount_cents is not null then
               s.contracted_amount_cents / case
                 when s.billing_cycle in ('yearly', 'annual', 'anual') then 12.0
                 when s.billing_cycle in ('quarterly', 'trimestral') then 3.0
                 else 1.0 end
             else coalesce(s.seats, 1) * case
               when s.billing_cycle in ('yearly', 'annual', 'anual') then coalesce(pl.price_yearly, 0) / 12.0
               when s.billing_cycle in ('quarterly', 'trimestral') then coalesce(pl.price_quarterly, 0) / 3.0
               else coalesce(pl.price_monthly, 0) end
           end)::bigint as mensal_cents,
           s.created_at as assinou_em,
           s.canceled_at as cancelou_em,
           r.em as reembolsado_em,
           d.nome, d.email, d.telefone,
           coalesce(ia.usd_cents, 0) as ia_usd_cents
      from orgs o
      left join public.subscriptions s on s.organization_id = o.id
      left join public.plans pl on pl.id = s.plan_id
      left join reembolso r on r.organization_id = o.id
      left join dono d on d.organization_id = o.id
      left join ia on ia.organization_id = o.id
  ),
  do_plano as (
    select * from base where p_plano is null or plano = p_plano
  ),
  -- A data que conta para o período depende da situação pedida: quem saiu,
  -- pela data da saída; o resto, pela data em que a empresa entrou.
  lista as (
    select * from do_plano b
     where (p_situacao is null or b.situacao = p_situacao)
       and case
             when p_situacao = 'cancelado' then coalesce(b.cancelou_em, b.entrou_em)
             when p_situacao = 'reembolsado' then b.reembolsado_em
             else b.entrou_em
           end between p_desde and p_ate
  )
  select jsonb_build_object(
    'resumo_atual', (
      select jsonb_build_object(
        'total', count(*),
        'teste', count(*) filter (where situacao = 'teste'),
        'teste_vencido', count(*) filter (where situacao = 'teste_vencido'),
        'pagando', count(*) filter (where situacao = 'pagando'),
        'atrasado', count(*) filter (where situacao = 'atrasado'),
        'pendente', count(*) filter (where situacao = 'pendente'),
        'suspenso', count(*) filter (where situacao = 'suspenso'),
        'cancelado', count(*) filter (where situacao = 'cancelado'),
        'reembolsado', count(*) filter (where situacao = 'reembolsado'),
        'sem_assinatura', count(*) filter (where situacao = 'sem_assinatura'),
        'mrr_cents', coalesce(sum(mensal_cents) filter (where situacao = 'pagando'), 0))
        from do_plano),
    'no_periodo', (
      select jsonb_build_object(
        'cadastros', count(*) filter (where entrou_em between p_desde and p_ate),
        'assinaturas', count(*) filter (where assinou_em between p_desde and p_ate),
        'cancelamentos', count(*) filter (where cancelou_em between p_desde and p_ate),
        'reembolsos', count(*) filter (where reembolsado_em between p_desde and p_ate),
        'ia_usd_cents', coalesce(sum(ia_usd_cents), 0))
        from do_plano),
    'por_plano', coalesce((
      select jsonb_agg(x order by x ->> 'plano') from (
        select jsonb_build_object(
          'plano', plano,
          'total', count(*),
          'teste', count(*) filter (where situacao = 'teste'),
          'pagando', count(*) filter (where situacao = 'pagando'),
          'atrasado', count(*) filter (where situacao = 'atrasado'),
          'cancelado', count(*) filter (where situacao = 'cancelado'),
          'reembolsado', count(*) filter (where situacao = 'reembolsado'),
          'mrr_cents', coalesce(sum(mensal_cents) filter (where situacao = 'pagando'), 0)) x
          from base group by plano) t), '[]'::jsonb),
    'clientes', coalesce((
      select jsonb_agg(to_jsonb(c) - 'assinou_em' order by c.entrou_em desc) from (
        select * from lista order by entrou_em desc
         limit least(greatest(coalesce(p_limite, 500), 1), 5000)) c), '[]'::jsonb),
    'clientes_total', (select count(*) from lista)
  );
$$;

revoke all on function public.fn_admin_metricas_clientes(timestamptz, timestamptz, text, text, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.fn_admin_metricas_clientes(timestamptz, timestamptz, text, text, boolean, integer)
  to service_role;

-- Quem está usando o sistema (pedido do dono, 09/12/2026: "quantas pessoas estão
-- online"). Não há presença no produto; a melhor régua disponível é a sessão do
-- Supabase Auth: com a tela aberta, o navegador renova o token a cada hora, e a
-- renovação atualiza `auth.sessions.refreshed_at`/`updated_at`. "Agora" = sessão
-- renovada na última hora. Lida por SQL dinâmico porque as colunas de horário
-- dependem da versão do Auth (e não existem no banco de teste): sem elas, nulo.
create or replace function public.fn_admin_usuarios_ativos(p_incluir_teste boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_coluna text;
  v_resultado jsonb;
begin
  select string_agg(format('a.%I', column_name), ', ' order by column_name desc)
    into v_coluna
    from information_schema.columns
   where table_schema = 'auth' and table_name = 'sessions'
     and column_name in ('refreshed_at', 'updated_at');
  if v_coluna is null then
    return jsonb_build_object('agora', null, 'hoje', null, 'semana', null);
  end if;
  execute format($q$
    with visto as (
      select a.user_id, max(coalesce(%s)) as em
        from auth.sessions a
       where exists (
               select 1 from public.user_organizations uo
                 join public.organizations o on o.id = uo.organization_id
                where uo.user_id = a.user_id and uo.revoked_at is null
                  and ($1 or not coalesce((o.settings ->> 'excluir_das_metricas')::boolean, false)))
       group by a.user_id)
    select jsonb_build_object(
      'agora', count(*) filter (where em > now() - interval '1 hour'),
      'hoje', count(*) filter (where em > now() - interval '24 hours'),
      'semana', count(*) filter (where em > now() - interval '7 days'))
      from visto$q$, v_coluna)
    into v_resultado using p_incluir_teste;
  return v_resultado;
end;
$$;

revoke all on function public.fn_admin_usuarios_ativos(boolean) from public, anon, authenticated;
grant execute on function public.fn_admin_usuarios_ativos(boolean) to service_role;
