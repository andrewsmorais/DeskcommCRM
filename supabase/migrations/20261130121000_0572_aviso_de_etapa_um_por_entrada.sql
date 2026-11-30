-- Um aviso de mudanca de etapa por entrada na etapa (reforco da auditoria de
-- seguranca de 21/11/2026).
--
-- A 0570 passou a exigir, de quem chama `emit_event` logado, papel de atendente
-- e a etapa GRAVADA no `lead.stage_changed`. Faltava a repeticao: com o negocio
-- parado na etapa X, a sessao reemitia o mesmo aviso quantas vezes quisesse, e
-- cada copia rearmava o follow-up da etapa, as regras de automacao e o webhook
-- de saida. Mesma regra dos agendamentos (0554): um aviso por mudanca. O aviso
-- ja existente desde `crm_leads.stage_changed_at` (carimbado pelo gatilho
-- `trg_stamp_stage_changed_at` quando a etapa muda) recusa o segundo com
-- `business_event_replayed` (42501). O servidor (service role) e os gatilhos
-- seguem como antes.
--
-- A rota de arrasto (`/leads/[id]/move`) deixou de emitir o aviso quando o card
-- so muda de posicao dentro da mesma etapa: nada mudou de etapa, e o aviso
-- rearmava as mesmas coisas.
--
-- Corpo = o da 0570 (ultimo instalado) mais o bloco novo. `create or replace`;
-- idempotente.

CREATE OR REPLACE FUNCTION public.emit_event(p_event_type text, p_entity_kind text, p_entity_id uuid, p_payload jsonb DEFAULT '{}'::jsonb, p_metadata jsonb DEFAULT '{}'::jsonb, p_organization_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_org_id uuid;
  v_event_id uuid;
  v_contact uuid;
  v_origin jsonb;
  v_situacao text;
  v_revisao_desde timestamptz;
  v_etapa_gravada uuid;
  v_mudou_em timestamptz;
begin
  -- message.received nasce somente do INSERT inbound interno. Um chamador
  -- público não pode reapresentar uma mensagem existente como evento novo.
  -- `ai.case_opened`/`ai.case_closed` entram pela mesma razão (0279): o caso é
  -- do motor, e um evento de caso forjado por login move o funil e acorda o
  -- agente em nome de uma decisão que ninguém tomou.
  if auth.uid() is not null and p_event_type in (
    'message.received','appointment.outcome_confirmed',
    'ai.case_opened','ai.case_closed'
  ) then
    raise exception 'reserved_message_received' using errcode='42501';
  end if;
  -- Eventos de COMANDO são do servidor (0499). Os drenos tratam toda linha
  -- pendente destes tipos como ordem autorizada — despachar o agente, iniciar
  -- ou retomar chatbot, buscar mídia, notificar menção — e quem os produz de
  -- verdade é sempre a service role. Vindos de login (até um leitor), eram
  -- uma porta para acordar o agente, puxar mídia de URL escolhida e travar o
  -- dreno compartilhado.
  if auth.uid() is not null and (
    p_event_type like '%\_requested' escape '\'
    or p_event_type = 'user.mentioned'
  ) then
    raise exception 'reserved_command_event' using errcode='42501';
  end if;
  -- Eventos que mandam E-MAIL DE COBRANÇA ao cliente também são do servidor
  -- (0564). Quem os produz de verdade é sempre a service role: o cadastro
  -- (`conta.criada`), o gatilho de `subscriptions` (`plano.alterado`), a rota
  -- da troca (`plano.troca_pedida`), o webhook do Asaas na página de vendas
  -- (`reembolso.confirmado`) e o cancelamento (`assinatura.cancelada`). Vindo
  -- de login, um leitor emitia `reembolso.confirmado` com o valor que quisesse
  -- e recebia da plataforma um e-mail de "reembolso de R$ X confirmado" — uma
  -- prova forjada (auditoria de planos de 19/11, achado 17b).
  if auth.uid() is not null and p_event_type in (
    'conta.criada','plano.alterado','plano.troca_pedida',
    'reembolso.confirmado','assinatura.cancelada'
  ) then
    raise exception 'reserved_billing_event' using errcode='42501';
  end if;
  -- Estes campos autorizam efeitos operacionais; não são payload público.
  if auth.uid() is not null and (
    coalesce(p_payload,'{}'::jsonb) ?| array['service_origin','service_boundary']
    or coalesce(p_metadata,'{}'::jsonb) ?| array['service_origin','service_boundary']
  ) then raise exception 'reserved_service_origin' using errcode='42501'; end if;
  v_org_id := coalesce(p_organization_id, (public.fn_support_context()->>'organization_id')::uuid);
  if v_org_id is null then
    select organization_id into v_org_id
      from public.user_organizations
      where user_id = auth.uid() and revoked_at is null
      limit 1;
  end if;
  if v_org_id is null then
    raise exception 'emit_event: organization_id obrigatorio';
  end if;

  if auth.uid() is not null
     and not public.fn_role_at_least(v_org_id, 'viewer') then
    raise exception 'caller_not_authorized_for_org'
      using hint = 'emit_event: caller must be an active member of the organization';
  end if;

  if not public.fn_support_write_allowed(v_org_id) then raise exception 'support_readonly' using errcode='42501'; end if;

  -- OS EVENTOS DE AGENDAMENTO SÃO AVISO DE UMA MUDANÇA QUE ACONTECEU (0554).
  -- O consumidor da 0551 transforma cada linha `appointment.created`,
  -- `.rescheduled` e `.cancelled` numa mensagem do WhatsApp da empresa para o
  -- dono, e o motor de regras trata as mesmas linhas como gatilho. Antes daqui
  -- qualquer membro logado — até um leitor, que não pode mexer em agendamento —
  -- emitia essas linhas à vontade: mandava ao dono um "cancelado" falso de um
  -- horário de pé, sumia com o aviso verdadeiro represado e gastava o teto
  -- diário do número. Para quem chama logado, a linha só nasce quando:
  --   * a pessoa pode mexer em agendamento (atendente para cima);
  --   * aponta um agendamento DESTA organização, o mesmo no payload e na
  --     entidade, com o autor que a rota grava para pessoa (`user`);
  --   * a situação GRAVADA confere com o evento (cancelado só se cancelado;
  --     marcado/remarcado só se pendente ou confirmado);
  --   * é a primeira desse tipo desde a última mudança do agendamento — uma
  --     notícia por mudança, não uma por chamada.
  -- O servidor (service role: IA, MCP, Google) segue como antes.
  if auth.uid() is not null and p_event_type in (
    'appointment.created','appointment.rescheduled','appointment.cancelled'
  ) then
    if not public.fn_role_at_least(v_org_id, 'agent') then
      raise exception 'appointment_event_forbidden' using errcode='42501';
    end if;
    if p_entity_kind is distinct from 'calendar_appointment'
       or p_entity_id is null
       or (coalesce(p_payload,'{}'::jsonb) ? 'appointment_id'
           and (p_payload->>'appointment_id') is distinct from p_entity_id::text)
       or coalesce(p_payload->>'autor', 'user') <> 'user' then
      raise exception 'appointment_event_mismatch' using errcode='42501';
    end if;
    select a.status, a.revision_started_at into v_situacao, v_revisao_desde
      from public.calendar_appointments a
     where a.organization_id = v_org_id and a.id = p_entity_id;
    if not found
       or (p_event_type = 'appointment.cancelled' and v_situacao <> 'cancelled')
       or (p_event_type <> 'appointment.cancelled' and v_situacao not in ('pending','confirmed')) then
      raise exception 'appointment_event_mismatch' using errcode='42501';
    end if;
    if exists (
      select 1 from public.event_log e
       where e.entity_kind = 'calendar_appointment'
         and e.entity_id = p_entity_id
         and e.organization_id = v_org_id
         and e.event_type = p_event_type
         and e.created_at >= v_revisao_desde
    ) then
      raise exception 'appointment_event_replayed' using errcode='42501';
    end if;
  end if;

  -- OS EVENTOS DE NEGOCIO SAO AVISO DO QUE ACONTECEU (0570, auditoria de
  -- 21/11/2026). Ate aqui um membro logado — ate um leitor — emitia
  -- `lead.stage_changed`, `lead.won` ou `nuvemshop.order_paid` a vontade, e os
  -- consumidores agiam pelo payload: conversao enviada ao Google Ads, follow-up
  -- de etapa iniciado, webhook assinado para fora. Para quem chama logado:
  --   * os tipos que SO o servidor produz (o gatilho de fechamento, os crons,
  --     a ponte da Nuvemshop) sao recusados;
  --   * `lead.created/.stage_changed/.tag_added` e `contact.tag_added` exigem
  --     atendente para cima e uma entidade DESTA organizacao, e
  --     `lead.stage_changed` exige que a etapa do payload seja a etapa GRAVADA.
  --     As rotas da tela emitem logo depois do proprio UPDATE, entao passam.
  -- O servidor (service role) segue como antes.
  --
  -- SO A CHAMADA DIRETA. Dentro de gatilho (`pg_trigger_depth() > 0`) o
  -- `auth.uid()` ainda e o da sessao, mas o evento NASCE de uma escrita que a
  -- RLS ja autorizou: ganhar um negocio pela tela faz o UPDATE com a sessao do
  -- atendente, e `fn_emit_event_on_lead_change` emite o `lead.won` dela. Sem
  -- esta condicao, ninguem ganhava nem perdia negocio pela tela.
  if auth.uid() is not null and pg_trigger_depth() = 0 and (
    p_event_type in (
      'lead.won','lead.lost','contact.birthday','lead.date_field_due',
      'lead.silent_for','lead.stage_stale','voice_call.missed','message.group_received'
    )
    or p_event_type like 'nuvemshop.%'
  ) then
    raise exception 'reserved_server_event' using errcode='42501';
  end if;
  if auth.uid() is not null and pg_trigger_depth() = 0 and p_event_type in (
    'lead.created','lead.stage_changed','lead.tag_added','contact.tag_added','message.failed'
  ) then
    if not public.fn_role_at_least(v_org_id, 'agent') then
      raise exception 'business_event_forbidden' using errcode='42501';
    end if;
    if p_event_type = 'message.failed' then
      -- A falha de envio que a tela avisa vem logo depois de a linha virar
      -- `failed`; um aviso de falha de mensagem que nao falhou e invencao.
      if p_entity_kind is distinct from 'message'
         or p_entity_id is null
         or not exists (select 1 from public.messages m
                         where m.organization_id = v_org_id and m.id = p_entity_id
                           and m.status = 'failed') then
        raise exception 'business_event_mismatch' using errcode='42501';
      end if;
    elsif p_event_type = 'contact.tag_added' then
      if p_entity_kind is distinct from 'contact'
         or p_entity_id is null
         or not exists (select 1 from public.contacts c
                         where c.organization_id = v_org_id and c.id = p_entity_id) then
        raise exception 'business_event_mismatch' using errcode='42501';
      end if;
    else
      if p_entity_kind is distinct from 'crm_lead' or p_entity_id is null then
        raise exception 'business_event_mismatch' using errcode='42501';
      end if;
      select l.stage_id, l.stage_changed_at into v_etapa_gravada, v_mudou_em
        from public.crm_leads l
       where l.organization_id = v_org_id and l.id = p_entity_id;
      if not found
         or (p_event_type = 'lead.stage_changed'
             and (p_payload->>'to_stage_id') is distinct from v_etapa_gravada::text) then
        raise exception 'business_event_mismatch' using errcode='42501';
      end if;
      -- UM AVISO POR ENTRADA NA ETAPA (0572). A etapa do payload ser a gravada
      -- nao bastava: a sessao repetia o mesmo `lead.stage_changed` quantas vezes
      -- quisesse, e cada copia rearmava follow-up, regra de automacao e webhook
      -- de saida. Mesma regra dos agendamentos (0554): se ja existe aviso desta
      -- entrada — desde a ultima mudanca de etapa (`stage_changed_at`, carimbado
      -- por gatilho) —, o segundo e recusado. Arrastar o card de volta para a
      -- etapa e uma entrada nova e passa.
      if p_event_type = 'lead.stage_changed' and exists (
        select 1 from public.event_log e
         where e.organization_id = v_org_id
           and e.entity_kind = 'crm_lead'
           and e.entity_id = p_entity_id
           and e.event_type = 'lead.stage_changed'
           and (e.payload->>'to_stage_id') = v_etapa_gravada::text
           and e.created_at >= coalesce(v_mudou_em, '-infinity'::timestamptz)
      ) then
        raise exception 'business_event_replayed' using errcode='42501';
      end if;
    end if;
  end if;

  -- A ORIGEM E RESERVADA AO SERVIDOR — ENTAO O SERVIDOR TEM DE ESCREVE-LA.
  --
  -- O bloco acima recusa `service_origin` vindo de chamador autenticado (42501,
  -- e com razao: e o campo que AUTORIZA efeito operacional, nao payload
  -- publico). So que ninguem o escrevia no lugar dele. Efeito medido: quem move
  -- o negocio pela IA carimba a origem no servidor (`agent-stage-sync`,
  -- `appointment-stage-move`, `handoff-stage-move`) e o follow-up nasce; quem
  -- move PELO QUADRO — o operador, pela rota HTTP autenticada — emitia um
  -- evento SEM origem, `fn_service_event_origin` caia no `service_stale` final
  -- (40001), `serviceForEvent` engolia como `stale_origin` e o follow-up nunca
  -- nascia. Sem erro em lugar nenhum: o gatilho de etapa era inalcancavel pelo
  -- caminho que o produto oferece na tela.
  --
  -- O retrato e tirado AQUI, no instante da emissao, que e exatamente a
  -- semantica de procedencia que a 0223 quer: "quando este evento nasceu, o
  -- atendimento estava assim". A resolucao do contato repete a mesma regra de
  -- `fn_service_event_origin` — se ela nao souber resolver o tipo, nao ha o que
  -- carimbar e o evento segue sem origem, como antes.
  if not (coalesce(p_payload,'{}'::jsonb) ? 'service_origin')
     and not (coalesce(p_metadata,'{}'::jsonb) ? 'service_origin') then
    if p_event_type in ('lead.created','lead.stage_changed','lead.tag_added') and p_entity_kind='crm_lead' then
      select contact_id into v_contact from public.crm_leads where organization_id=v_org_id and id=p_entity_id;
    elsif p_event_type='contact.tag_added' and p_entity_kind='contact' then
      select id into v_contact from public.contacts where organization_id=v_org_id and id=p_entity_id;
    end if;
    if v_contact is not null
       and exists(select 1 from public.contacts
                   where organization_id=v_org_id and id=v_contact
                     and not is_anonymized and is_merged_into is null) then
      v_origin := jsonb_build_object('kind','command',
        'observed', public.fn_service_observe_command(v_org_id, v_contact));
    end if;
  end if;

  insert into public.event_log
    (organization_id, event_type, entity_kind, entity_id, payload, metadata)
  values
    (v_org_id, p_event_type, p_entity_kind, p_entity_id,
     coalesce(p_payload, '{}'::jsonb)
       || case when v_origin is null then '{}'::jsonb else jsonb_build_object('service_origin', v_origin) end,
     coalesce(p_metadata, '{}'::jsonb)
       || jsonb_build_object('emitted_at', extract(epoch from now())))
  returning id into v_event_id;

  return v_event_id;
end $function$;

revoke execute on function public.emit_event(text, text, uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.emit_event(text, text, uuid, jsonb, jsonb, uuid) to authenticated, service_role;
