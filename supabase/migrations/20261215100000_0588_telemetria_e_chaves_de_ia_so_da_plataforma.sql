-- 0588 — telemetria e chaves de IA: só a plataforma lê (auditoria de 15/12/2026)
--
-- Decisão do dono (`docs/chataionline/DECISOES-DO-DONO.md`): o cliente nunca vê
-- provedor, modelo, chave, teto, limite nem custo de IA. As telas e as rotas
-- já não mostram (run-4, 14/12/2026), mas a RLS de LEITURA destas tabelas
-- seguia "é da sua organização": qualquer membro, com a anon key que vai para
-- o navegador e o próprio JWT, lia direto pela REST o provedor, o modelo, os
-- tokens e o custo de cada chamada, o teto de gasto, os vínculos de modelo e as
-- credenciais (provedor, rótulo, final da chave, modelos).
--
-- A leitura passa a ser só da plataforma (`fn_is_platform_admin()`). Quem
-- precisa desses dados para a empresa cliente — a lista de execuções, o
-- "a IA está pronta?" do editor, o estado da chave de conhecimento, o retrato
-- do onboarding — lê pelo servidor, com a service role e filtro explícito de
-- organização, e devolve à tela só o que o cliente pode ver. Ninguém grava
-- nestas tabelas com o login: o motor e as rotas usam a service role.
--
-- `ai_agent_runs` e `ai_invocations` tinham política FOR ALL: o membro também
-- inseria e alterava linhas de telemetria pela REST. Viram só leitura da
-- plataforma, e `authenticated` perde INSERT/UPDATE/DELETE nelas.
--
-- `ai_agent_versions` NÃO entra: a versão do agente é o prompt e as escolhas
-- do cliente, e a tela do editor a lê. Os campos técnicos dela seguem legíveis
-- pela REST — dívida registrada no MAPA.

do $$
declare
  t text;
  p record;
  c text;
begin
  foreach t in array array[
    'llm_calls', 'ai_agent_runs', 'ai_invocations', 'ai_budgets', 'ai_purpose_bindings',
    'jev_observacoes', 'jev_router_decisions', 'ai_provider_credentials'
  ] loop
    if to_regclass('public.' || t) is null then continue; end if;
    -- Toda política PERMISSIVA sai — inclusive as `_write` FOR ALL de admin da
    -- organização, que também davam LEITURA. As RESTRITIVAS (travas de suporte)
    -- ficam. No lugar, uma por comando, todas só da plataforma (a tela de
    -- Provedores grava `ai_purpose_bindings` com o login do dono). Por comando,
    -- e não FOR ALL: `rbac-config-ia-canais` reprova FOR ALL sem papel.
    for p in select policyname from pg_policies
              where schemaname = 'public' and tablename = t
                and permissive = 'PERMISSIVE' loop
      execute format('drop policy if exists %I on public.%I', p.policyname, t);
    end loop;
    foreach c in array array['select', 'insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_plataforma_' || c, t);
      if c = 'insert' then
        execute format(
          'create policy %I on public.%I for insert to authenticated with check (public.fn_is_platform_admin())',
          t || '_plataforma_' || c, t);
      elsif c = 'update' then
        execute format(
          'create policy %I on public.%I for update to authenticated '
          'using (public.fn_is_platform_admin()) with check (public.fn_is_platform_admin())',
          t || '_plataforma_' || c, t);
      else
        execute format(
          'create policy %I on public.%I for %s to authenticated using (public.fn_is_platform_admin())',
          t || '_plataforma_' || c, t, c);
      end if;
    end loop;
  end loop;
end $$;

revoke insert, update, delete, truncate on public.ai_agent_runs from anon, authenticated;
revoke insert, update, delete, truncate on public.ai_invocations from anon, authenticated;

-- `ai_agent_runs` e `ai_invocations` viraram tabelas só do servidor (sem escrita
-- pelo login): as travas de suporte de escrita delas ficam sem objeto e saem,
-- como em toda tabela desse escopo.
do $f$ begin perform public.fn_aplicar_travas_de_suporte(); end $f$;

notify pgrst, 'reload schema';
