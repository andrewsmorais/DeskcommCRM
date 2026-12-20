-- 0596 — a conta do checkout sem e-mail provado não toca a organização pela REST
--        + os códigos de recuperação caem na reivindicação (auditoria run-6)
--
-- A parede de `email_a_confirmar` (conta criada pela página de vendas, com senha
-- escolhida por quem comprou e e-mail ainda não provado) morava só no app:
-- `proxy.ts` e `requireRole`. A RLS não sabia dela, então com o próprio JWT e a
-- anon key essa conta lia e gravava a organização (tokens de API, vínculos,
-- automações) pela REST. Agora as duas funções de que toda política depende —
-- `fn_user_org_ids()` e `fn_user_role_in_org()` — consultam
-- `fn_conta_com_email_provado()`, que lê `auth.users` (o JWT seguiria com a marca
-- velha até renovar; confirmar o e-mail libera na hora).
--
-- E `fn_encerrar_acessos_do_usuario` passa a apagar `user_recovery_codes`: os
-- códigos que o comprador gerou sobreviviam à reivindicação da conta.
-- Idempotente (create or replace); sem BEGIN/COMMIT.

-- Desde a 0596 (auditoria run-6): a conta da página de vendas com o e-mail AINDA
-- NÃO provado (`app_metadata.email_a_confirmar = true`) não vê nem grava dado de
-- organização pela REST. A parede morava só no app (`proxy.ts`, `requireRole`);
-- com o próprio JWT e a anon key, essa conta lia e gravava a organização dela.
-- Lê `auth.users` agora (e não o JWT, que segue com a marca velha até renovar),
-- então confirmar o e-mail libera na hora. Sem `auth.uid()` (servidor), passa.
create or replace function public.fn_conta_com_email_provado()
returns boolean language sql stable security definer set search_path = '' as $f$
  select not exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and u.raw_app_meta_data -> 'email_a_confirmar' = 'true'::jsonb
  );
$f$;

revoke execute on function public.fn_conta_com_email_provado() from public, anon;
grant execute on function public.fn_conta_com_email_provado() to authenticated, service_role;

create or replace function public.fn_user_org_ids()
returns setof uuid language sql stable security definer set search_path = public as $f$
 select organization_id from public.user_organizations
  where user_id=auth.uid() and revoked_at is null and public.fn_sessao_do_jwt_viva()
    and public.fn_conta_com_email_provado()
 union select (s->>'organization_id')::uuid from (select public.fn_support_context() s) c
  where s->>'status'='active' and public.fn_sessao_do_jwt_viva();
$f$;

create or replace function public.fn_user_role_in_org(p_org uuid)
returns text language sql stable security definer set search_path = public as $f$
 select case when not public.fn_sessao_do_jwt_viva() then null
 when s->>'status'='active' and (s->>'organization_id')::uuid=p_org
 then case when s->>'access_mode'='full' then 'admin' else 'viewer' end
 when not public.fn_conta_com_email_provado() then null
 else (select role from public.user_organizations where user_id=auth.uid() and organization_id=p_org and revoked_at is null limit 1) end
 from (select public.fn_support_context() s) c;
$f$;

revoke execute on function public.fn_user_org_ids() from public, anon;
revoke execute on function public.fn_user_role_in_org(uuid) from public, anon;
grant execute on function public.fn_user_org_ids() to authenticated, service_role;
grant execute on function public.fn_user_role_in_org(uuid) to authenticated, service_role;

create or replace function public.fn_encerrar_acessos_do_usuario(
  p_user_id uuid,
  p_manter_sessao uuid default null
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path to ''
as $$
declare
  v_sessoes integer := 0;
  v_tokens  integer := 0;
  v_fatores integer := 0;
  v_convites integer := 0;
begin
  if p_user_id is null then
    return jsonb_build_object('sessoes', 0, 'tokens', 0, 'fatores', 0, 'convites', 0);
  end if;

  delete from auth.sessions
   where user_id = p_user_id
     and (p_manter_sessao is null or id <> p_manter_sessao);
  get diagnostics v_sessoes = row_count;

  update public.api_tokens
     set revoked_at = now()
   where created_by = p_user_id
     and revoked_at is null;
  get diagnostics v_tokens = row_count;

  delete from auth.mfa_factors where user_id = p_user_id;
  get diagnostics v_fatores = row_count;

  -- Desde a 0596 (auditoria run-6): os códigos de recuperação que o comprador
  -- gerou caem junto com os fatores — senão sobreviviam à reivindicação.
  delete from public.user_recovery_codes where user_id = p_user_id;

  update public.team_invites
     set revoked_at = now()
   where invited_by = p_user_id
     and accepted_at is null
     and revoked_at is null;
  get diagnostics v_convites = row_count;

  return jsonb_build_object(
    'sessoes', v_sessoes, 'tokens', v_tokens, 'fatores', v_fatores, 'convites', v_convites
  );
end
$$;

revoke execute on function public.fn_encerrar_acessos_do_usuario(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.fn_encerrar_acessos_do_usuario(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
