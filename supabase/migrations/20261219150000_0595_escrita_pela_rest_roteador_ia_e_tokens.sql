-- 0595 — escrita pela REST: roteador, tabelas de IA e chaves de API (auditoria run-6)
--
-- Três portas que a auditoria de 19/12/2026 achou e um Postgres com o baseline
-- aplicado confirmou (sonda em transação desfeita):
--   C4  o admin da organização gravava `ai_routers` pela REST, com o modelo do
--       classificador rodando na chave da instalação;
--   C8  uma linha de plataforma `support_readonly`, membro de uma organização,
--       gravava `ai_purpose_bindings` e apagava `ai_provider_credentials` dela;
--   C10 o admin emitia `api_tokens` pela REST com `created_by` de outra conta,
--       e a chave sobrevivia à reivindicação da conta do checkout.
-- Decisão do dono (docs/chataionline/DECISOES-DO-DONO.md): o cliente nunca
-- escolhe provedor, modelo nem chave de IA. Idempotente; sem BEGIN/COMMIT.

-- 1) Roteador de IA: pela REST o cliente só LÊ (C4).
--    O default ACL do Supabase dá ALL ON TABLES a `authenticated`, e a política
--    `tenant_isolation_ai_routers_write` deixa o admin da organização gravar. As
--    rotas tiram `classifier_model`/`classifier_provider` de quem não é o dono,
--    mas pela REST o admin gravava o modelo do classificador, e ele rodava na
--    chave da instalação a cada mensagem do número. Todo gravador real usa a
--    service role ou o pool do servidor (rotas de roteadores, membros e o
--    preparo da prospecção). A mesma lição da 0593 para `ai_agents`.
revoke insert, update, delete, truncate on public.ai_routers from anon, authenticated;
revoke insert, update, delete, truncate on public.ai_router_members from anon, authenticated;

-- 2) Tabelas de IA da 0588: ESCREVER exige escopo `full` (C8).
--    As políticas de escrita da 0588 usavam `fn_is_platform_admin()`, que
--    aceita qualquer linha de `platform_admins`, inclusive `support_readonly`;
--    e a trava de suporte isenta as organizações de que a pessoa é membro. Uma
--    linha só-leitura que fosse membro de uma organização gravava vínculos de
--    modelo na chave da instalação e apagava credenciais dela. Ler segue com
--    `fn_is_platform_admin()`; inserir, alterar e apagar passam a exigir `full`.
create or replace function public.fn_is_platform_admin_full()
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  select exists (
    select 1 from public.platform_admins
    where user_id = auth.uid() and revoked_at is null and scope = 'full'
  );
$f$;

revoke execute on function public.fn_is_platform_admin_full() from public, anon;
grant execute on function public.fn_is_platform_admin_full() to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array[
    'llm_calls', 'ai_agent_runs', 'ai_invocations', 'ai_budgets', 'ai_purpose_bindings',
    'jev_observacoes', 'jev_router_decisions', 'ai_provider_credentials'
  ] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists %I on public.%I', t || '_plataforma_insert', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.fn_is_platform_admin_full())',
      t || '_plataforma_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_plataforma_update', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (public.fn_is_platform_admin_full()) with check (public.fn_is_platform_admin_full())',
      t || '_plataforma_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_plataforma_delete', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.fn_is_platform_admin_full())',
      t || '_plataforma_delete', t);
  end loop;
end $$;

-- 3) Chave de API (`dsk_`): quem emite pela REST é o próprio autor (C10).
--    `created_by` era escolhido por quem inseria. A reivindicação da conta do
--    checkout (`fn_encerrar_acessos_do_usuario`) revoga só `created_by = p_user`:
--    uma chave emitida pela REST com o id de OUTRA conta sobrevivia à
--    reivindicação, com acesso de API à organização. A rota de tokens grava
--    `created_by = authUser.id`, que é `auth.uid()`: segue funcionando. Alterar e
--    apagar chave de outra organização pela plataforma passa a exigir `full`.
drop policy if exists api_tokens_emissao on public.api_tokens;
create policy api_tokens_emissao on public.api_tokens
  for insert with check (
    public.fn_role_at_least(organization_id, 'admin')
    and public.fn_support_context() is null
    and created_by = (select auth.uid())
  );
drop policy if exists api_tokens_revogacao on public.api_tokens;
create policy api_tokens_revogacao on public.api_tokens
  for update using (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin_full())
  with check (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin_full());
drop policy if exists api_tokens_remocao on public.api_tokens;
create policy api_tokens_remocao on public.api_tokens
  for delete using (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin_full());

-- As travas de suporte seguem o que cada tabela ainda permite gravar pelo login.
do $f$ begin perform public.fn_aplicar_travas_de_suporte(); end $f$;

notify pgrst, 'reload schema';
