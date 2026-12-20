-- 0600 — Métricas do Hermes com filtro de data e hora (pedido do dono, 19/12/2026:
-- "quero que o Hermes tenha total leitura de todas as métricas do sistema ...
-- tudo com filtros de data, hora").
--
-- Três funções de LEITURA agregada, só para o `service_role` (quem chama é o
-- servidor MCP do dono, `lib/admin/mcp-do-dono.ts`, depois de validar a chave
-- `dskp_`). Nenhuma devolve texto de conversa, nome de contato ou telefone de
-- cliente final: só contagens e somas.
--
--   · fn_admin_serie            — linha do tempo por hora, dia, semana ou mês;
--   · fn_admin_metricas_ia_periodo — gasto de IA num período exato;
--   · fn_admin_metricas_uso     — o que aconteceu dentro das empresas no período.
--
-- Todo período é [p_desde, p_ate): o início entra, o fim não. Empresa marcada
-- `excluir_das_metricas` fica fora, a menos que p_incluir_teste.
--
-- Mais um índice: `messages (created_at)`. Contar mensagens de todas as empresas
-- num intervalo não tinha índice que servisse (os de `messages` começam por
-- conversa ou por organização), e a varredura seria da tabela inteira.

create index if not exists idx_messages_created_at on public.messages (created_at);

create or replace function public.fn_admin_serie(
  p_desde timestamptz,
  p_ate timestamptz,
  p_agrupar_por text default 'dia',
  p_fuso text default 'America/Sao_Paulo',
  p_incluir_teste boolean default false
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_fuso text := coalesce(nullif(p_fuso, ''), 'America/Sao_Paulo');
  v_unidade text;
  v_passo interval;
  v_baldes numeric;
  v_resultado jsonb;
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_fuso) then
    v_fuso := 'America/Sao_Paulo';
  end if;
  case coalesce(p_agrupar_por, 'dia')
    when 'hora' then v_unidade := 'hour'; v_passo := interval '1 hour';
    when 'dia' then v_unidade := 'day'; v_passo := interval '1 day';
    when 'semana' then v_unidade := 'week'; v_passo := interval '1 week';
    when 'mes' then v_unidade := 'month'; v_passo := interval '1 month';
    else return jsonb_build_object('erro', 'agrupamento_invalido');
  end case;
  if p_desde is null or p_ate is null or p_ate <= p_desde then
    return jsonb_build_object('erro', 'periodo_invalido');
  end if;
  if p_ate - p_desde > interval '1100 days' then
    return jsonb_build_object('erro', 'periodo_grande_demais');
  end if;
  v_baldes := extract(epoch from (p_ate - p_desde)) / extract(epoch from v_passo);
  if v_baldes > 1000 then
    return jsonb_build_object('erro', 'pontos_demais', 'maximo', 1000);
  end if;

  with orgs as (
    select o.id from public.organizations o
     where p_incluir_teste or not coalesce((o.settings ->> 'excluir_das_metricas')::boolean, false)
  ),
  baldes as (
    select generate_series(
             date_trunc(v_unidade, p_desde at time zone v_fuso),
             date_trunc(v_unidade, (p_ate - interval '1 microsecond') at time zone v_fuso),
             v_passo) as inicio
  ),
  eventos as (
    select 'cadastros' as k, o.created_at as em, 1::numeric as v
      from public.organizations o join orgs on orgs.id = o.id
     where o.created_at >= p_desde and o.created_at < p_ate
    union all
    select 'assinaturas', s.created_at, 1
      from public.subscriptions s join orgs on orgs.id = s.organization_id
     where s.created_at >= p_desde and s.created_at < p_ate
    union all
    select 'cancelamentos', s.canceled_at, 1
      from public.subscriptions s join orgs on orgs.id = s.organization_id
     where s.canceled_at >= p_desde and s.canceled_at < p_ate
    union all
    select 'reembolsos', e.created_at, 1
      from public.event_log e join orgs on orgs.id = e.organization_id
     where e.event_type = 'reembolso.confirmado' and e.created_at >= p_desde and e.created_at < p_ate
    union all
    select 'ia_chamadas', l.created_at, 1
      from public.llm_calls l join orgs on orgs.id = l.organization_id
     where l.created_at >= p_desde and l.created_at < p_ate
    union all
    select 'ia_usd_cents', l.created_at, coalesce(l.cost_cents, 0)
      from public.llm_calls l join orgs on orgs.id = l.organization_id
     where l.created_at >= p_desde and l.created_at < p_ate
    union all
    select case when m.direction = 'inbound' then 'mensagens_recebidas' else 'mensagens_enviadas' end,
           m.created_at, 1
      from public.messages m join orgs on orgs.id = m.organization_id
     where m.created_at >= p_desde and m.created_at < p_ate
    union all
    select 'perguntas_da_ajuda', a.created_at, 1
      from public.ajuda_mensagens a join orgs on orgs.id = a.organization_id
     where a.created_at >= p_desde and a.created_at < p_ate
  ),
  agregado as (
    select date_trunc(v_unidade, em at time zone v_fuso) as b, k, sum(v) as v
      from eventos group by 1, 2
  ),
  chaves as (
    select unnest(array['cadastros', 'assinaturas', 'cancelamentos', 'reembolsos', 'ia_chamadas',
                        'ia_usd_cents', 'mensagens_recebidas', 'mensagens_enviadas', 'perguntas_da_ajuda']) as k
  )
  select jsonb_build_object(
    'fuso', v_fuso,
    'agrupado_por', coalesce(p_agrupar_por, 'dia'),
    'totais', (select jsonb_object_agg(c.k, coalesce((select sum(a.v) from agregado a where a.k = c.k), 0)) from chaves c),
    'serie', coalesce((
      select jsonb_agg(
               jsonb_build_object('inicio', to_char(bl.inicio, 'YYYY-MM-DD"T"HH24:MI'))
               || (select jsonb_object_agg(c.k, coalesce(a.v, 0))
                     from chaves c left join agregado a on a.k = c.k and a.b = bl.inicio)
               order by bl.inicio)
        from baldes bl), '[]'::jsonb))
    into v_resultado;
  return v_resultado;
end;
$$;

revoke execute on function public.fn_admin_serie(timestamptz, timestamptz, text, text, boolean) from public, anon, authenticated;
grant execute on function public.fn_admin_serie(timestamptz, timestamptz, text, text, boolean) to service_role;

create or replace function public.fn_admin_metricas_ia_periodo(
  p_desde timestamptz,
  p_ate timestamptz,
  p_incluir_teste boolean default false
)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with l as (
    select l.*, o.display_name as empresa
      from public.llm_calls l
      join public.organizations o on o.id = l.organization_id
     where l.created_at >= p_desde and l.created_at < p_ate
       and (p_incluir_teste or not coalesce((o.settings ->> 'excluir_das_metricas')::boolean, false))
  )
  select jsonb_build_object(
    'chamadas', (select count(*) from l),
    'custo_usd_cents', coalesce((select sum(cost_cents) from l), 0),
    'chamadas_sem_preco', (select count(*) from l where cost_cents is null),
    'chamadas_com_erro', (select count(*) from l where error_code is not null or status = 'erro'),
    'tokens_entrada', coalesce((select sum(input_tokens) from l), 0),
    'tokens_saida', coalesce((select sum(output_tokens) from l), 0),
    'tokens_cache', coalesce((select sum(cache_read_tokens) from l), 0),
    'por_modelo', coalesce((select jsonb_agg(x order by (x ->> 'custo_usd_cents')::numeric desc) from (
        select jsonb_build_object('modelo', model, 'chamadas', count(*), 'custo_usd_cents', coalesce(sum(cost_cents), 0)) x
          from l group by model) t), '[]'::jsonb),
    'por_finalidade', coalesce((select jsonb_agg(x order by (x ->> 'custo_usd_cents')::numeric desc) from (
        select jsonb_build_object('finalidade', purpose, 'chamadas', count(*), 'custo_usd_cents', coalesce(sum(cost_cents), 0)) x
          from l group by purpose) t), '[]'::jsonb),
    'por_empresa', coalesce((select jsonb_agg(x order by (x ->> 'custo_usd_cents')::numeric desc) from (
        select jsonb_build_object('organization_id', organization_id, 'empresa', max(empresa),
                                  'chamadas', count(*), 'custo_usd_cents', coalesce(sum(cost_cents), 0)) x
          from l group by organization_id
         order by coalesce(sum(cost_cents), 0) desc limit 20) t), '[]'::jsonb)
  )
  where p_desde is not null and p_ate is not null and p_ate > p_desde;
$$;

revoke execute on function public.fn_admin_metricas_ia_periodo(timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.fn_admin_metricas_ia_periodo(timestamptz, timestamptz, boolean) to service_role;

create or replace function public.fn_admin_metricas_uso(
  p_desde timestamptz,
  p_ate timestamptz,
  p_incluir_teste boolean default false
)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with orgs as (
    select o.id from public.organizations o
     where p_incluir_teste or not coalesce((o.settings ->> 'excluir_das_metricas')::boolean, false)
  ),
  m as (
    select m.organization_id, m.direction, m.sent_via
      from public.messages m join orgs on orgs.id = m.organization_id
     where m.created_at >= p_desde and m.created_at < p_ate
  ),
  leads as (
    select l.status, l.value_cents, l.created_at, l.closed_at
      from public.crm_leads l join orgs on orgs.id = l.organization_id
     where (l.created_at >= p_desde and l.created_at < p_ate)
        or (l.closed_at >= p_desde and l.closed_at < p_ate)
  ),
  ajuda as (
    select a.escalou from public.ajuda_mensagens a join orgs on orgs.id = a.organization_id
     where a.created_at >= p_desde and a.created_at < p_ate
  )
  select jsonb_build_object(
    'empresas_com_conversa', (select count(distinct organization_id) from m where direction = 'inbound'),
    'mensagens_recebidas', (select count(*) from m where direction = 'inbound'),
    'mensagens_enviadas', (select count(*) from m where direction = 'outbound'),
    'mensagens_enviadas_pela_ia', (select count(*) from m where direction = 'outbound' and sent_via = 'ai'),
    'mensagens_enviadas_por_pessoas', (select count(*) from m where direction = 'outbound' and sent_via in ('user', 'crm', 'external_device')),
    'contatos_novos', (select count(*) from public.contacts c join orgs on orgs.id = c.organization_id
                         where c.created_at >= p_desde and c.created_at < p_ate),
    'conversas_novas', (select count(*) from public.conversations c join orgs on orgs.id = c.organization_id
                          where c.created_at >= p_desde and c.created_at < p_ate and not coalesce(c.is_group, false)),
    'leads_novos', (select count(*) from leads where created_at >= p_desde and created_at < p_ate),
    'leads_ganhos', (select count(*) from leads where status = 'won' and closed_at >= p_desde and closed_at < p_ate),
    'leads_perdidos', (select count(*) from leads where status = 'lost' and closed_at >= p_desde and closed_at < p_ate),
    'valor_ganho_cents', coalesce((select sum(value_cents) from leads
                                     where status = 'won' and closed_at >= p_desde and closed_at < p_ate), 0),
    'casos_abertos', (select count(*) from public.agent_cases c join orgs on orgs.id = c.organization_id
                        where c.opened_at >= p_desde and c.opened_at < p_ate),
    'casos_fechados', (select count(*) from public.agent_cases c join orgs on orgs.id = c.organization_id
                         where c.closed_at >= p_desde and c.closed_at < p_ate),
    'casos_esperando_agora', (select count(*) from public.agent_cases c join orgs on orgs.id = c.organization_id
                                where c.status in ('awaiting_human', 'awaiting_lead')),
    'perguntas_da_ajuda', (select count(*) from ajuda),
    'perguntas_da_ajuda_que_pediram_humano', (select count(*) from ajuda where escalou),
    'numeros_whatsapp_conectados_agora', (select count(*) from public.channel_sessions cs join orgs on orgs.id = cs.organization_id
                                            where cs.status = 'WORKING'),
    'agentes_publicados_agora', (select count(*) from public.ai_agents a join orgs on orgs.id = a.organization_id
                                   where a.published_version_id is not null and a.archived_at is null)
  )
  where p_desde is not null and p_ate is not null and p_ate > p_desde;
$$;

revoke execute on function public.fn_admin_metricas_uso(timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.fn_admin_metricas_uso(timestamptz, timestamptz, boolean) to service_role;
