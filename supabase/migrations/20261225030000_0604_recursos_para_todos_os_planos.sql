-- Recursos para todos os planos (decisão do dono, 25/12/2026): distribuição por
-- número e por time e permissões avançadas saem do Escala para o Essencial. As
-- travas do banco acompanham o catálogo (`lib/billing/catalogo.ts`), que passa a
-- exigir só um plano ('essencial'). Idempotente.

create or replace function public.fn_permissoes_avancadas_pelo_plano()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if public.fn_is_platform_admin() then
    return new;
  end if;
  if (coalesce(new.ocultar_telefone, false)
        and (tg_op = 'INSERT' or not coalesce(old.ocultar_telefone, false)))
     or (new.interface_settings is distinct from '{"preset":"completa"}'::jsonb
        and (tg_op = 'INSERT' or new.interface_settings is distinct from old.interface_settings)) then
    if not public.fn_minha_org_alcanca_plano(new.organization_id, 'essencial') then
      raise exception 'plano_sem_recurso:permissoes_avancadas' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.fn_permissoes_avancadas_pelo_plano() from public, anon;

create or replace function public.fn_set_channel_routing(p_org uuid,p_channel uuid,p_users uuid[],p_reset boolean default false)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_policy_id uuid; requested_count integer; found_count integer;
begin
 if auth.uid() is null or not public.fn_role_at_least(p_org,'manager') or not public.fn_support_write_allowed(p_org)
 then raise exception 'routing_forbidden' using errcode='42501';end if;
 if not public.fn_session_mfa_proven() then raise exception 'routing_mfa_required' using errcode='42501';end if;
 -- Responsáveis por número é "Distribuição por número e por time" (todos os planos). Voltar
 -- ao padrão (p_reset) vale em qualquer plano: quem desceu precisa conseguir sair.
 if not p_reset and not public.fn_plano_alcanca(p_org, 'essencial') then
  raise exception 'routing_plan_required' using errcode='42501';end if;
 if p_users is null or cardinality(p_users)>1000 or array_position(p_users,null) is not null then
  raise exception 'routing_invalid_members' using errcode='22023';end if;
 -- Leitores de claim usam SHARE nesta identidade, inclusive na ausência de policy.
 perform 1 from public.channel_sessions where organization_id=p_org and id=p_channel and archived_at is null for update;
 if not found then raise exception 'routing_channel_not_found' using errcode='P0002';end if;
 if p_reset then
  delete from public.channel_routing_policies where organization_id=p_org and channel_session_id=p_channel;
 else
  select count(distinct x) into requested_count from unnest(p_users) x;
  perform 1 from public.user_organizations where organization_id=p_org and user_id=any(p_users)
   and revoked_at is null and role in('agent','manager','admin') order by user_id for share;
  get diagnostics found_count=row_count;
  if found_count<>requested_count then raise exception 'routing_invalid_members' using errcode='22023';end if;
  insert into public.channel_routing_policies(organization_id,channel_session_id) values(p_org,p_channel)
   on conflict(organization_id,channel_session_id) do update set updated_at=now() returning id into v_policy_id;
  delete from public.channel_routing_responsibles where organization_id=p_org and channel_routing_responsibles.policy_id=v_policy_id;
  insert into public.channel_routing_responsibles(organization_id,policy_id,user_id)
   select p_org,v_policy_id,x from(select distinct unnest(p_users) x) users;
 end if;
 perform public.fn_wake_channel_routing(p_org,p_channel);
 return jsonb_build_object('channel_session_id',p_channel,'policy_id',v_policy_id,
  'mode',case when p_reset then 'legacy_unconfigured' when cardinality(p_users)=0 then 'restricted_empty' else 'restricted' end,
  'user_ids',case when p_reset then '[]'::jsonb else to_jsonb(p_users) end);
end;
$$;

revoke all on function public.fn_set_channel_routing(uuid,uuid,uuid[],boolean) from public,anon;
grant execute on function public.fn_set_channel_routing(uuid,uuid,uuid[],boolean) to authenticated;

create or replace function public.fn_set_channel_distribution_mode(p_org uuid, p_channel uuid, p_mode text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.fn_role_at_least(p_org, 'manager') or not public.fn_support_write_allowed(p_org)
  then raise exception 'routing_forbidden' using errcode = '42501'; end if;
  if not public.fn_session_mfa_proven() then raise exception 'routing_mfa_required' using errcode = '42501'; end if;
  -- O jeito POR NÚMERO é "Distribuição por número e por time" (todos os planos). Voltar a
  -- seguir a organização (p_mode nulo) vale em qualquer plano.
  if p_mode is not null and not public.fn_plano_alcanca(p_org, 'essencial') then
    raise exception 'routing_plan_required' using errcode = '42501';
  end if;
  if p_mode is not null and p_mode not in ('manual', 'round_robin', 'least_load') then
    raise exception 'routing_invalid_mode' using errcode = '22023';
  end if;
  update public.channel_sessions set routing_mode = p_mode
   where organization_id = p_org and id = p_channel and archived_at is null;
  if not found then raise exception 'routing_channel_not_found' using errcode = 'P0002'; end if;
  perform public.fn_wake_channel_routing(p_org, p_channel);
  return jsonb_build_object('channel_session_id', p_channel, 'routing_mode', p_mode);
end;
$$;

revoke execute on function public.fn_set_channel_distribution_mode(uuid, uuid, text) from public, anon;
grant execute on function public.fn_set_channel_distribution_mode(uuid, uuid, text) to authenticated;

update public.plans set
  features = '["Tudo do Essencial","4 números de WhatsApp","2 agentes de IA","2 chatbots","CRM com 4 funis","Chatbot avançado","Follow-up automático","Agente que organiza o CRM sozinho","IA que responde em grupos","Automações com e-mail, foto e aviso à equipe","Comandas e propostas","Skills e processos para agentes de IA","API e Webhooks"]'::jsonb
where slug = 'impulso';

update public.plans set
  features = '["Tudo do Impulso","6 números de WhatsApp","3 agentes de IA","3 chatbots","CRM com 6 funis","6 usuários na equipe"]'::jsonb
where slug = 'escala';

update public.plans set
  features = '["2 números de WhatsApp","1 agente de IA","1 chatbot","CRM com 2 funis","Agendamento pela IA e pelo chatbot","Agenda com Google Meet e aviso no seu WhatsApp","Chatbot completo com modelos prontos","Recuperação de carrinho e Pix das lojas (Shopify, Yampi, Kiwify…)","Respostas rápidas com foto e áudio","Caixa de entrada compartilhada e chat da equipe","Radar de conversas e painel ao vivo","Base de conhecimento para a IA","IA que entende áudio e foto","IA passa a conversa para o atendente","Chat no site e aplicativo no celular","Relatórios completos e metas","Distribuição de leads automática, por número e por time","Permissões avançadas e telefone oculto","Logs e auditoria"]'::jsonb
where slug = 'essencial';

notify pgrst, 'reload schema';
