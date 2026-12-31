-- 0611 — WhatsApp: o setor assume a própria fila, o segredo do webhook sai da leitura
-- do navegador, e a fila presa tem índice (auditoria run-11, WA-3, WA-6 e WA-7).
--
-- Idempotente: o update.sh reaplica o baseline inteiro.

-- ---- o atendente assume a conversa sem dono do próprio setor (migration 0611) ----
-- Parte da definição da 0499 (a última); muda só a recusa por visibilidade. No
-- baseline este bloco vem DEPOIS de fn_escopo_de_setor_da_conversa (0543) e da 0499.
CREATE OR REPLACE FUNCTION public.fn_conversation_assign(p_organization_id uuid, p_conversation_id uuid, p_to_user_id uuid, p_reason text, p_expected_assignee uuid DEFAULT NULL::uuid, p_enforce_expected boolean DEFAULT false)
 RETURNS SETOF conversations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_from uuid;
  v_private boolean;
  v_setor uuid;
  v_conv public.conversations%rowtype;
begin
  if not public.fn_support_write_allowed(p_organization_id) then raise exception 'support_readonly' using errcode='42501'; end if;
  if auth.uid() is not null
     and not public.fn_role_at_least(p_organization_id, 'agent') then
    raise exception 'caller_not_authorized_for_org'
      using hint = 'caller must be an active agent+ member of the organization';
  end if;

  if p_to_user_id is not null then
    if coalesce(public.fn_member_role_in_org(p_to_user_id, p_organization_id), 'none')
         not in ('agent','manager','admin') then
      raise exception 'assignee_not_eligible_member'
        using hint = 'target must be an active agent+ member of the organization';
    end if;
  end if;

  select assigned_to_user_id, is_private, setor_id into v_from, v_private, v_setor
    from public.conversations
   where id = p_conversation_id
     and organization_id = p_organization_id
   for no key update;

  if not found then
    return;
  end if;

  -- QUEM NÃO VÊ A CONVERSA NÃO A TOMA PARA SI (0499). A atribuição desbloqueia
  -- a leitura (o novo dono passa a ver tudo), então autorizar só pelo papel
  -- deixava um atendente "assumir" uma conversa privada ou fora do seu escopo
  -- e lê-la em seguida. Para o chamador logado vale a MESMA régua do SELECT
  -- (`fn_can_view_conversation`); o roteamento do servidor (sem auth.uid())
  -- segue igual. Sem linha devolvida, as rotas respondem como "não encontrada".
  --
  -- UMA EXCEÇÃO (0611): no modo "Os seus e os do seu setor" o atendente VÊ a
  -- conversa sem dono do próprio setor (0543), mas a régua acima não conhece
  -- setor e a recusava: ninguém do setor conseguia assumir a fila dele. Vale só
  -- para a conversa SEM dono, não privada, do setor de quem chama, e só para si
  -- mesmo. A do colega, a de outro setor e a privada seguem recusadas.
  if auth.uid() is not null
     and not public.fn_can_view_conversation(p_organization_id, v_from, coalesce(v_private, false))
     and not (
       v_from is null
       and not coalesce(v_private, false)
       and p_to_user_id = auth.uid()
       and exists (
         select 1 from public.fn_escopo_de_setor_da_conversa() e
          where e.organization_id = p_organization_id and e.setor_id = v_setor
       )
     ) then
    return;
  end if;

  if p_enforce_expected and v_from is distinct from p_expected_assignee then
    return;
  end if;

  update public.conversations
     set assigned_to_user_id = p_to_user_id,
         -- Desnormalizado JUNTO com o dono, na mesma transação: nunca existe
         -- uma janela em que id e nome discordam. NULL junto com o id quando
         -- a atribuição é removida (release) — nunca sobra um nome órfão de
         -- dono nenhum. Lido de auth.users porque quem chama esta função
         -- (RPC) não necessariamente tem acesso ao Admin API — a definer
         -- resolve por dentro.
         assigned_to_user_name = case
           when p_to_user_id is null then null
           else (select raw_user_meta_data ->> 'full_name' from auth.users where id = p_to_user_id)
         end,
         assigned_at = case when p_to_user_id is null then null else now() end,
         assignee_kind = case when p_to_user_id is null then null else 'user' end,
         status = case when p_to_user_id is null then 'open' else 'claimed' end,
         status_changed_at = now(),
         unread_count_for_assignee = 0,
         bot_silenced_until = case
           when p_reason = 'routing'  then bot_silenced_until
           when p_to_user_id is null  then (case when last_handoff_at is null
                                                 then null
                                                 else bot_silenced_until end)
           else 'infinity'::timestamptz
         end,
         updated_at = now()
   where id = p_conversation_id
   returning * into v_conv;

  insert into public.conversation_assignment_events
    (organization_id, conversation_id, from_user_id, to_user_id, changed_by, reason)
  values
    (p_organization_id, p_conversation_id, v_from, p_to_user_id, auth.uid(), p_reason);

  return next v_conv;
end;
$function$;
revoke execute on function public.fn_conversation_assign(uuid, uuid, uuid, text, uuid, boolean) from public, anon;
grant execute on function public.fn_conversation_assign(uuid, uuid, uuid, text, uuid, boolean) to authenticated, service_role;

-- ---- o segredo do webhook não é lido pelo login (migration 0611) ----
-- `webhook_path_token` É a credencial da rota pública do webhook: quem o tem
-- injeta mensagem em nome de qualquer cliente. A policy de SELECT é da organização
-- inteira, então até um leitor o buscava pela REST. RLS filtra linha, não coluna:
-- quem esconde coluna é o GRANT, como em ai_provider_credentials (0150).
--
-- A lista sai do catálogo (tudo menos os segredos), e não escrita à mão: coluna
-- nova em channel_sessions nasce SEM leitura pelo login, e é a reaplicação deste
-- bloco que a libera. Por isso, no baseline, ele fica no FIM do arquivo, depois de
-- todo `alter table channel_sessions add column`.
--
-- `meta_token_encrypted` fica de fora de propósito: a rota de excluir canal o lê com
-- a sessão da pessoa, inclusive na versão anterior (o rollback troca a imagem,
-- nunca o banco). É texto cifrado, e a decifragem não está ao alcance do login.
-- A escrita não muda: continua na policy de admin.
do $$
declare v_colunas text;
begin
  select string_agg(format('%I', attname), ', ' order by attnum) into v_colunas
    from pg_attribute
   where attrelid = 'public.channel_sessions'::regclass
     and attnum > 0 and not attisdropped
     and attname not in ('webhook_path_token', 'webhook_secret_encrypted',
                         'zernio_token_encrypted', 'datafy_token_encrypted');
  revoke select on public.channel_sessions from anon, authenticated;
  execute format('grant select (%s) on public.channel_sessions to authenticated', v_colunas);
end $$;

-- ---- a fila de envio presa tem índice (migration 0611) ----
-- O vigia da fila pergunta por `queued` a cada minuto, e `messages` é a maior tabela
-- da instalação. A fila é quase sempre vazia: o índice parcial é minúsculo.
create index if not exists idx_messages_na_fila_de_envio
  on public.messages (organization_id, created_at)
  where status = 'queued' and direction = 'outbound';

notify pgrst, 'reload schema';
