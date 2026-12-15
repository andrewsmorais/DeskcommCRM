-- 0587 — sessão apagada não lê mais o banco (auditoria de segurança de 14/12/2026)
--
-- Encerrar uma sessão (logout, `fn_encerrar_acessos_do_usuario` da 0586,
-- "sair de todos os dispositivos") apaga a linha de `auth.sessions`. O
-- `getUser()` do app passa a recusar o JWT na hora — mas a REST e o Realtime
-- só conferem a ASSINATURA do JWT, e ele seguia lendo e gravando até expirar
-- (cerca de 1 hora). Foi o que o revisor da auditoria mostrou: depois de o dono
-- do e-mail reivindicar a conta criada pelo checkout, quem fez o checkout ainda
-- tinha uma hora de banco, inclusive para criar um token de API novo.
--
-- A RLS de quase toda tabela tenant-aware passa por `fn_user_org_ids()`,
-- `fn_user_role_in_org()` e `fn_is_platform_admin()`. As três passam a negar
-- quando o JWT traz um
-- `session_id` que não existe mais em `auth.sessions`. JWT sem `session_id`
-- (service role, testes que simulam o claim, tokens antigos) segue como antes:
-- a regra só fecha o caso em que a sessão comprovadamente sumiu.
--
-- Custo: as duas funções são `stable` e a RLS as chama numa subconsulta, uma
-- vez por comando; a checagem é uma busca pela chave primária.

-- plpgsql, não sql: numa função sql o planejador pode montar a subconsulta
-- (e o cast para uuid) antes de o `case` descartar um `session_id` inválido.
create or replace function public.fn_sessao_do_jwt_viva()
  returns boolean
  language plpgsql
  stable
  security definer
  set search_path to ''
as $$
declare
  v_sessao text := coalesce(auth.jwt() ->> 'session_id', '');
begin
  if v_sessao = '' then
    return true;
  end if;
  if v_sessao !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (select 1 from auth.sessions s where s.id = v_sessao::uuid);
end
$$;

revoke execute on function public.fn_sessao_do_jwt_viva() from public, anon, authenticated;
grant  execute on function public.fn_sessao_do_jwt_viva() to service_role;

create or replace function public.fn_user_org_ids()
returns setof uuid language sql stable security definer set search_path = public as $f$
 select organization_id from public.user_organizations
  where user_id=auth.uid() and revoked_at is null and public.fn_sessao_do_jwt_viva()
 union select (s->>'organization_id')::uuid from (select public.fn_support_context() s) c
  where s->>'status'='active' and public.fn_sessao_do_jwt_viva();
$f$;

create or replace function public.fn_user_role_in_org(p_org uuid)
returns text language sql stable security definer set search_path = public as $f$
 select case when not public.fn_sessao_do_jwt_viva() then null
 when s->>'status'='active' and (s->>'organization_id')::uuid=p_org
 then case when s->>'access_mode'='full' then 'admin' else 'viewer' end
 else (select role from public.user_organizations where user_id=auth.uid() and organization_id=p_org and revoked_at is null limit 1) end
 from (select public.fn_support_context() s) c;
$f$;

revoke execute on function public.fn_user_org_ids() from public, anon;
revoke execute on function public.fn_user_role_in_org(uuid) from public, anon;
grant execute on function public.fn_user_org_ids() to authenticated, service_role;
grant execute on function public.fn_user_role_in_org(uuid) to authenticated, service_role;

-- O mesmo para o super-admin: `fn_is_platform_admin()` abre um ramo `or` em
-- várias policies (inclusive tokens de API e chamadas de IA). Achado do revisor
-- da 2ª rodada: o JWT de uma sessão de super-admin apagada seguia nesse ramo.
create or replace function public.fn_is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $f$
  select public.fn_sessao_do_jwt_viva() and exists (
    select 1 from public.platform_admins
    where user_id = auth.uid() and revoked_at is null
  );
$f$;

revoke execute on function public.fn_is_platform_admin() from public, anon;
grant execute on function public.fn_is_platform_admin() to authenticated, service_role;

notify pgrst, 'reload schema';
