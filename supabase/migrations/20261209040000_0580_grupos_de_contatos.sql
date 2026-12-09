-- 0580 — Grupos de contatos para campanhas (pedido do dono, 09/12/2026).
--
-- O dono quer criar grupos, juntar dois ou mais num grupo novo, excluir grupo e
-- mandar uma campanha para vários grupos de uma vez. O GRUPO é a etiqueta do
-- contato (`contacts.tags`): é ela que o filtro da campanha já entende
-- ("com alguma etiqueta" = a união dos grupos), então nenhuma tabela nova e
-- nenhum segundo jeito de escolher público.
--
-- As três funções são SECURITY INVOKER: rodam com a RLS de quem chama
-- (`tenant_isolation_contacts_*`) e ainda filtram `organization_id` explícito.
-- Contato mesclado (`is_merged_into`) e grupo de WhatsApp (`kind`) ficam de fora,
-- como em toda lista de campanha. Idempotente: `create or replace`.

-- Os grupos (etiquetas) da organização e quantos contatos cada um tem.
create or replace function public.fn_grupos_de_contatos(p_org uuid)
returns table (nome text, contatos bigint)
language sql stable security invoker set search_path = ''
as $$
  select t.nome, count(*)::bigint
    from public.contacts c
    cross join lateral unnest(c.tags) as t(nome)
   where c.organization_id = p_org
     and c.is_merged_into is null
     and c.kind = 'person'
   group by t.nome
   order by lower(t.nome);
$$;

-- Junta grupos: põe a etiqueta `p_nome` em todo contato que está em QUALQUER
-- um dos `p_origens`. As origens continuam existindo. Devolve quantos contatos
-- entraram no grupo novo (quem já estava nele não conta).
create or replace function public.fn_juntar_grupos(p_org uuid, p_origens text[], p_nome text)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_nome text := btrim(p_nome);
  v_total integer;
begin
  if v_nome is null or v_nome = '' or length(v_nome) > 40 then
    raise exception 'nome de grupo inválido' using errcode = '22023';
  end if;
  if coalesce(array_length(p_origens, 1), 0) = 0 then
    raise exception 'escolha pelo menos um grupo' using errcode = '22023';
  end if;
  update public.contacts c
     set tags = array_append(c.tags, v_nome)
   where c.organization_id = p_org
     and c.is_merged_into is null
     and c.kind = 'person'
     and c.tags && p_origens
     and not (v_nome = any (c.tags));
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

-- Exclui o grupo: tira a etiqueta de todos os contatos. O CONTATO continua —
-- some só do grupo. Devolve quantos contatos saíram.
create or replace function public.fn_excluir_grupo(p_org uuid, p_nome text)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_total integer;
begin
  update public.contacts c
     set tags = array_remove(c.tags, p_nome)
   where c.organization_id = p_org
     and p_nome = any (c.tags);
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

-- Põe o grupo em contatos já existentes (a planilha importada "para um grupo"
-- também traz quem já era contato). Devolve quantos entraram.
create or replace function public.fn_adicionar_ao_grupo(p_org uuid, p_contatos uuid[], p_nome text)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_nome text := btrim(p_nome);
  v_total integer;
begin
  if v_nome is null or v_nome = '' or length(v_nome) > 40 then
    raise exception 'nome de grupo inválido' using errcode = '22023';
  end if;
  update public.contacts c
     set tags = array_append(c.tags, v_nome)
   where c.organization_id = p_org
     and c.id = any (p_contatos)
     and c.is_merged_into is null
     and not (v_nome = any (c.tags));
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

revoke all on function public.fn_grupos_de_contatos(uuid) from public, anon;
revoke all on function public.fn_juntar_grupos(uuid, text[], text) from public, anon;
revoke all on function public.fn_excluir_grupo(uuid, text) from public, anon;
revoke all on function public.fn_adicionar_ao_grupo(uuid, uuid[], text) from public, anon;
grant execute on function public.fn_grupos_de_contatos(uuid) to authenticated, service_role;
grant execute on function public.fn_juntar_grupos(uuid, text[], text) to authenticated, service_role;
grant execute on function public.fn_excluir_grupo(uuid, text) to authenticated, service_role;
grant execute on function public.fn_adicionar_ao_grupo(uuid, uuid[], text) to authenticated, service_role;
