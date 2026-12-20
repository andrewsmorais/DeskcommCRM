-- 0601 — A linha de plataforma só LÊ (e grava) pela REST com a verificação em duas
-- etapas provada, quando a conta tem o fator cadastrado (auditoria run-7, 20/12/2026).
--
-- Pendência antiga (MAPA, seção 5): a 0500 já exigia o código na ESCRITA direta das
-- tabelas de organização (`mfa_write_*`), mas `fn_is_platform_admin()` — o ramo `or`
-- que abre a LEITURA de todas as organizações em dezenas de políticas — não exigia.
-- Uma sessão `aal1` (só senha) de quem tem o fator verificado lia, pela REST, os
-- dados de todas as empresas que as rotas do painel só mostram depois do código.
--
-- A regra é a mesma da 0500 (`fn_session_mfa_proven`): quem tem fator TOTP
-- verificado precisa de sessão `aal2`; quem não cadastrou fator segue igual — a
-- verificação continua opcional (doutrina do CLAUDE.md, "MFA TOTP é opcional").
--
-- O `proxy.ts` mandava ao /admin perguntando `fn_is_platform_admin()`. Com o código
-- ainda não provado ele passaria a mandar a /admin/forbidden em vez de deixar o
-- `requirePlatformAdmin` pedir o código. Por isso a pergunta do proxy vai para
-- `fn_tem_linha_de_plataforma()`: "há linha viva?", sem dar acesso a dado nenhum.

create or replace function public.fn_is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $f$
  select public.fn_sessao_do_jwt_viva() and public.fn_session_mfa_proven() and exists (
    select 1 from public.platform_admins
    where user_id = auth.uid() and revoked_at is null
  );
$f$;

revoke execute on function public.fn_is_platform_admin() from public, anon;
grant execute on function public.fn_is_platform_admin() to authenticated, service_role;

create or replace function public.fn_is_platform_admin_full()
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  select public.fn_sessao_do_jwt_viva() and public.fn_session_mfa_proven() and exists (
    select 1 from public.platform_admins
    where user_id = auth.uid() and revoked_at is null and scope = 'full'
  );
$f$;

revoke execute on function public.fn_is_platform_admin_full() from public, anon;
grant execute on function public.fn_is_platform_admin_full() to authenticated, service_role;

create or replace function public.fn_tem_linha_de_plataforma()
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  select public.fn_sessao_do_jwt_viva() and exists (
    select 1 from public.platform_admins
    where user_id = auth.uid() and revoked_at is null
  );
$f$;

revoke execute on function public.fn_tem_linha_de_plataforma() from public, anon;
grant execute on function public.fn_tem_linha_de_plataforma() to authenticated, service_role;

notify pgrst, 'reload schema';
