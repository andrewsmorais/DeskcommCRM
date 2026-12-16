-- 0593 — Agente e versão do agente: pela REST o cliente só LÊ
--
-- Auditoria run-5 (16/12/2026), achado de gravidade ALTA, confirmado num Postgres
-- com o baseline instalado: o papel `authenticated` tinha GRANT ALL em
-- `ai_agent_versions` e `ai_agents`, e a policy de escrita deixa qualquer admin
-- da organização inserir e alterar linhas. A trava `travarConfigTecnica` (quem
-- escolhe provedor, modelo e limites é a PLATAFORMA — decisão do dono) só existe
-- nas rotas do Next.js. Pela REST, com a anon key e o próprio login, um cliente
-- gravava uma versão com um modelo ~150x mais caro, publicava trocando o status e
-- o `published_version_id`, e o motor rodava esse modelo na chave de IA da
-- instalação (paga pelo dono), com até 25 passos e sem teto de gasto.
--
-- Todo escritor legítimo dessas tabelas usa o service role DEPOIS da trava
-- (app/app/ai/agents/*/_actions.ts, app/api/v1/ai/agents/**, lib/ai/agents/*,
-- lib/ai/apply-proposal.ts, onboarding) ou a função `fn_publish_ai_agent_version`
-- (security definer). Nenhum grava com o JWT do usuário — conferido no código.
-- Então o papel do navegador perde INSERT/UPDATE/DELETE/TRUNCATE e mantém SELECT
-- (o editor de agentes lê).
--
-- O `revoke` explícito é necessário: o Supabase concede tudo a anon/authenticated
-- pelo default ACL de tabelas, e GRANT enumerado não retira nada (ver 0258).
--
-- Idempotente.

revoke insert, update, delete, truncate on public.ai_agent_versions from anon, authenticated;
revoke insert, update, delete, truncate on public.ai_agents from anon, authenticated;

-- As tabelas viraram "só do servidor" para a sessão: as travas restritivas de
-- suporte e de segundo fator (support_write_*, mfa_write_*) perdem o objeto e saem,
-- pelo mesmo mecanismo que a instalação usa — senão o próximo chamador da função
-- (ex.: a provisionadora de um módulo) as tiraria e mudaria o núcleo.
do $f$ begin perform public.fn_aplicar_travas_de_suporte(); end $f$;

notify pgrst, 'reload schema';
