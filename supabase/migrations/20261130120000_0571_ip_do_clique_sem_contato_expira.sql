-- O IP e o navegador do clique que NUNCA virou contato expiram (reforço da
-- auditoria de segurança de 21/11/2026).
--
-- A 0567 guarda em `meta_ads_click_refs.query_raw.cliente` o IP e o user agent
-- de quem clicou no link rastreável (o Pinterest pede os dois na conversão), e
-- a 0569 os tira quando o contato é anonimizado. Faltava o clique que nunca
-- casou: quem clicou e não mandou mensagem não tem contato (`contact_id` vazio),
-- então nenhuma anonimização o alcança, e o par ficava guardado para sempre.
--
-- O clique casa quando a primeira mensagem chega com o ref — em minutos, quase
-- sempre. Depois de 90 dias sem casar, ele não vira mais conversão, e o IP só
-- servia a isso. Esta função tira só a chave `cliente`: a linha, a campanha
-- (`utm`) e a contagem de cliques por link continuam.
--
-- Mesmo molde das podas irmãs (`fn_expurgar_candidatos_do_golden`, 0428):
-- `security definer`, lotes, piso de 30 dias DENTRO do corpo (vale para
-- qualquer chamador, inclusive um `psql` na mão), só a service role executa.
-- Quem chama é o cron diário `data-retention`. `google_ads_click_refs` não
-- guarda `cliente` (só a rota do link rastreável escreve a chave, e só na
-- tabela da Meta), então fica de fora.
--
-- O índice parcial cobre exatamente o que a poda procura, e encolhe sozinho à
-- medida que ela trabalha. Idempotente.

create index if not exists meta_click_cliente_sem_contato_idx
  on public.meta_ads_click_refs (created_at)
  where contact_id is null and query_raw ? 'cliente';

create or replace function public.fn_expurgar_cliente_de_cliques_sem_contato(
  p_retencao_dias int default null,
  p_limite int default null
) returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dias int := greatest(coalesce(p_retencao_dias, 90), 30);
  v_limite int := least(greatest(coalesce(p_limite, 1000), 1), 10000);
  v_limpas int;
begin
  with vencidos as (
    select r.id from public.meta_ads_click_refs r
     where r.contact_id is null
       and r.query_raw ? 'cliente'
       and r.created_at < now() - make_interval(days => v_dias)
     order by r.created_at
     limit v_limite
  )
  update public.meta_ads_click_refs r
     set query_raw = r.query_raw - 'cliente'
    from vencidos v
   where r.id = v.id;
  get diagnostics v_limpas = row_count;
  return v_limpas;
end;
$$;
revoke all    on function public.fn_expurgar_cliente_de_cliques_sem_contato(int,int) from public;
revoke execute on function public.fn_expurgar_cliente_de_cliques_sem_contato(int,int) from anon;
revoke execute on function public.fn_expurgar_cliente_de_cliques_sem_contato(int,int) from authenticated;
grant  execute on function public.fn_expurgar_cliente_de_cliques_sem_contato(int,int) to service_role;
