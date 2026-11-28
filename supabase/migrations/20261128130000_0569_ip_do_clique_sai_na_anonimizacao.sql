-- O IP e o navegador do clique saem na anonimização (auditoria de segurança de 21/11/2026).
--
-- A 0567 passou a guardar em `meta_ads_click_refs.query_raw.cliente` o IP e o
-- user agent de quem clicou no link rastreável (o Pinterest pede os dois na
-- conversão). Isso é dado pessoal, e o ciclo da anonimização não alcançava a
-- tabela: nem `fn_lgpd_cascade_redact_contact` nem nenhum gatilho de
-- `contacts.is_anonymized` a tocava, e o catálogo a decidia "manter", supondo
-- que ela só tinha identificador de campanha. Quem pediu anonimização ficava
-- com IP e navegador guardados.
--
-- No molde de `fn_reply_redact` (0227): gatilho na virada de `is_anonymized`
-- que tira só a chave `cliente` — token, utm e o resto da atribuição ficam,
-- como antes. E corrige quem já foi anonimizado. Idempotente.
create or replace function public.fn_clique_redact_contact()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.meta_ads_click_refs
     set query_raw = query_raw - 'cliente'
   where organization_id = new.organization_id
     and contact_id = new.id
     and query_raw ? 'cliente';
  return new;
end;
$$;
revoke all on function public.fn_clique_redact_contact() from public, anon, authenticated;

drop trigger if exists trg_clique_redact_contact on public.contacts;
create trigger trg_clique_redact_contact
  after update of is_anonymized on public.contacts
  for each row when (new.is_anonymized and not old.is_anonymized)
  execute function public.fn_clique_redact_contact();

update public.meta_ads_click_refs r
   set query_raw = r.query_raw - 'cliente'
  from public.contacts c
 where c.organization_id = r.organization_id
   and c.id = r.contact_id
   and c.is_anonymized
   and r.query_raw ? 'cliente';
