-- 0597 — escrever pela plataforma exige escopo full em TODA política; sessão viva
--        no escopo full; acervo de conhecimento só pelo servidor (auditoria run-6)
--
-- A varredura das tabelas graváveis pela REST (o item que a run-6 tinha deixado
-- para depois) achou 70 políticas de escrita, em 57 tabelas, com o ramo
-- `or fn_is_platform_admin()` — que aceita qualquer linha de `platform_admins`,
-- inclusive `support_readonly`. E achou que `fn_is_platform_admin_full()` (0595)
-- não conferia a sessão viva, e que `ai_chunks`/`ai_knowledge_versions` seguiam
-- graváveis pelo admin da organização.
-- Idempotente; sem BEGIN/COMMIT.

-- 1) `fn_is_platform_admin_full()` passa a exigir a SESSÃO VIVA, como
--    `fn_is_platform_admin()` exige desde a 0587. A versão da 0595 só olhava a
--    linha e o escopo: o JWT de uma sessão do dono já encerrada seguia no ramo
--    de escrita até expirar.
create or replace function public.fn_is_platform_admin_full()
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  select public.fn_sessao_do_jwt_viva() and exists (
    select 1 from public.platform_admins
    where user_id = auth.uid() and revoked_at is null and scope = 'full'
  );
$f$;

revoke execute on function public.fn_is_platform_admin_full() from public, anon;
grant execute on function public.fn_is_platform_admin_full() to authenticated, service_role;

-- 2) Acervo de conhecimento: pela REST o cliente só LÊ. Todo gravador real de
--    `ai_chunks` e `ai_knowledge_versions` é o servidor (indexador e
--    `lib/ai/rag/version.ts`, com a service role). Pela REST, o admin gravava
--    `embedding_model` e forçava a reindexação do acervo inteiro na chave da
--    instalação, ou plantava trechos.
revoke insert, update, delete, truncate on public.ai_chunks from anon, authenticated;
revoke insert, update, delete, truncate on public.ai_knowledge_versions from anon, authenticated;

-- 3) Toda política de ESCRITA com o ramo `or fn_is_platform_admin()` passa a
--    exigir escopo `full`. Esse ramo aceitava qualquer linha de plataforma: uma
--    linha `support_readonly` que fosse membro de uma organização gravava ali
--    como dona (a trava de suporte isenta as organizações de que a pessoa é
--    membro) — contatos, conversas, funis, campanhas, financeiro, a própria
--    `organizations` (configurações, teto de IA)... A mesma classe da C5/C8.
--    LER segue igual: só as políticas INSERT/UPDATE/DELETE/ALL são reescritas.
--    Fica no FIM: os blocos anteriores recriam as políticas a cada update.sh, e
--    quem vale é a última reescrita.
do $$
declare
  p record;
  papeis text;
  usar text;
  checar text;
begin
  for p in
    select schemaname, tablename, policyname, cmd, roles, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and permissive = 'PERMISSIVE'
       and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
       and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ 'fn_is_platform_admin\(\)'
  loop
    select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ')
      into papeis from unnest(p.roles) r;
    usar := replace(p.qual, 'fn_is_platform_admin()', 'fn_is_platform_admin_full()');
    checar := replace(p.with_check, 'fn_is_platform_admin()', 'fn_is_platform_admin_full()');
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
    execute format(
      'create policy %I on public.%I as permissive for %s to %s%s%s',
      p.policyname, p.tablename, p.cmd, papeis,
      case when usar is not null and p.cmd <> 'INSERT' then ' using (' || usar || ')' else '' end,
      case when checar is not null and p.cmd <> 'DELETE' then ' with check (' || checar || ')' else '' end
    );
  end loop;
end $$;

do $f$ begin perform public.fn_aplicar_travas_de_suporte(); end $f$;

notify pgrst, 'reload schema';
