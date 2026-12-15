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
begin
  foreach t in array array[
    'llm_calls', 'ai_agent_runs', 'ai_invocations', 'ai_budgets', 'ai_purpose_bindings',
    'jev_observacoes', 'jev_router_decisions', 'ai_provider_credentials'
  ] loop
    if to_regclass('public.' || t) is null then continue; end if;
    -- Toda política PERMISSIVA sai — inclusive as `_write` FOR ALL de admin da
    -- organização, que também davam LEITURA. As RESTRITIVAS (travas de suporte)
    -- ficam. No lugar, uma só: a plataforma lê e escreve; o resto, ninguém pelo
    -- login (o servidor usa a service role, que passa por cima da RLS).
    for p in select policyname from pg_policies
              where schemaname = 'public' and tablename = t
                and permissive = 'PERMISSIVE' loop
      execute format('drop policy if exists %I on public.%I', p.policyname, t);
    end loop;
    execute format(
      'create policy %I on public.%I for all to authenticated '
      'using (public.fn_is_platform_admin()) with check (public.fn_is_platform_admin())',
      t || '_so_plataforma', t);
  end loop;
end $$;

revoke insert, update, delete, truncate on public.ai_agent_runs from anon, authenticated;
revoke insert, update, delete, truncate on public.ai_invocations from anon, authenticated;

notify pgrst, 'reload schema';
