-- 0585 — Janela das campanhas: uma vaga por NÚMERO (auditoria de 11/12/2026).
--
-- A 0584 fez a janela girar: cada rodada carimba as campanhas que olhou, e a
-- janela ordena por quem foi olhado há mais tempo. O conserto ficou pela metade.
-- A rodada só olha UMA campanha por número; as outras do mesmo número são
-- puladas sem carimbo — e continuam na frente da fila. Uma empresa com mais de
-- 30 campanhas em andamento no mesmo número enchia as 30 vagas com campanhas
-- que a rodada nem ia olhar, e as campanhas das outras empresas quase nunca
-- entravam: medido com 120 campanhas, a vítima andou 2 vezes em 240 rodadas;
-- com 600, nenhuma em 480.
--
-- O conserto: a janela é montada no banco com `distinct on (channel_session_id)`
-- — cada número ocupa UMA vaga, a da campanha da vez (nunca olhada ou olhada há
-- mais tempo, depois a mais antiga). A ordem dentro do número é a mesma de
-- antes; só deixa de haver vaga desperdiçada.
--
-- `security invoker`: quem chama é o worker com a service key, que já ignora a
-- RLS; a função não concede nada a mais. Fechada para anon e authenticated —
-- ela atravessa organizações por desenho.
--
-- Idempotente (create or replace). Sem dado a corrigir.

create or replace function public.fn_janela_de_campanhas(p_excluir_orgs uuid[], p_limite integer)
returns setof public.campaigns
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select c.*
  from (
    select distinct on (cc.channel_session_id) cc.*
    from public.campaigns cc
    where cc.status = 'running'
      and not (cc.organization_id = any (coalesce(p_excluir_orgs, '{}'::uuid[])))
    order by cc.channel_session_id, cc.ultima_avaliacao_em asc nulls first, cc.started_at asc, cc.id
  ) c
  order by c.ultima_avaliacao_em asc nulls first, c.started_at asc, c.id
  limit greatest(1, least(coalesce(p_limite, 30), 200));
$$;

comment on function public.fn_janela_de_campanhas(uuid[], integer) is
  'Janela do worker de campanhas: UMA campanha running por número (a da vez), ordenadas por quem foi olhado há mais tempo. Só service_role (0585).';

revoke execute on function public.fn_janela_de_campanhas(uuid[], integer) from public, anon, authenticated;
grant execute on function public.fn_janela_de_campanhas(uuid[], integer) to service_role;
