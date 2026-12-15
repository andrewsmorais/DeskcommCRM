-- 0591 — sessão apagada: as três funções que ficaram de fora da 0587
--
-- A 0587 fechou `fn_user_org_ids`, `fn_user_role_in_org` e
-- `fn_is_platform_admin` para JWT cuja sessão não existe mais em
-- `auth.sessions`. O relatório da auditoria de 14/12 registrou o que sobrou:
-- três `security definer` que leem `auth.uid()` direto e seguiam respondendo
-- ao JWT encerrado até ele expirar (cerca de 1 hora). Vazamento pequeno, mas
-- sem motivo para ficar:
--
--   · `fn_member_role_in_org`   — o papel de um membro da minha organização;
--   · `fn_minha_org_alcanca_plano` — se a minha organização alcança um plano;
--   · `fn_eu_oculto_telefone`   — se a MÁSCARA de telefone vale para mim.
--
-- As duas primeiras passam a responder "nada" (nulo / falso). A terceira é
-- uma máscara: sessão apagada recebe `true` (telefone ESCONDIDO), nunca o
-- contrário — fechar uma porta não pode abrir outra.
--
-- JWT sem `session_id` (service role, testes que simulam o claim) segue como
-- antes, pela mesma regra de `fn_sessao_do_jwt_viva` (0587). Idempotente.

create or replace function public.fn_member_role_in_org(p_user uuid, p_org uuid)
returns text
language sql stable security definer
set search_path = public
as $$
  select uo.role
    from public.user_organizations uo
   where uo.user_id = p_user
     and uo.organization_id = p_org
     and uo.revoked_at is null
     and public.fn_sessao_do_jwt_viva()
     and (
       auth.uid() is null
       or exists (
         select 1 from public.user_organizations me
          where me.user_id = auth.uid()
            and me.organization_id = p_org
            and me.revoked_at is null
       )
     )
   limit 1;
$$;

revoke all on function public.fn_member_role_in_org(uuid, uuid) from public;
revoke execute on function public.fn_member_role_in_org(uuid, uuid) from anon;
grant execute on function public.fn_member_role_in_org(uuid, uuid) to authenticated, service_role;

create or replace function public.fn_minha_org_alcanca_plano(p_org uuid, p_minimo text)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if not public.fn_sessao_do_jwt_viva() then
    return false;
  end if;
  if not exists (
    select 1 from public.user_organizations m
     where m.organization_id = p_org and m.user_id = auth.uid() and m.revoked_at is null
  ) then
    return false;
  end if;
  return public.fn_plano_alcanca(p_org, p_minimo);
end;
$$;

revoke execute on function public.fn_minha_org_alcanca_plano(uuid, text) from public, anon;
grant execute on function public.fn_minha_org_alcanca_plano(uuid, text) to authenticated, service_role;

create or replace function public.fn_eu_oculto_telefone(p_org uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $f$
  select case when not public.fn_sessao_do_jwt_viva() then true else (
    select coalesce(bool_or(uo.ocultar_telefone), false)
      from public.user_organizations uo
     where uo.user_id = auth.uid()
       and uo.revoked_at is null
       and (
         p_org is null
         or uo.organization_id = p_org
         -- (migration 0519) p_org que não é uma organização MINHA não filtra
         -- nada: um cookie trocado no navegador não desliga a máscara.
         or not exists (
           select 1 from public.user_organizations m
            where m.user_id = auth.uid()
              and m.revoked_at is null
              and m.organization_id = p_org
         )
       )
  ) end;
$f$;

revoke execute on function public.fn_eu_oculto_telefone(uuid) from public, anon;
grant execute on function public.fn_eu_oculto_telefone(uuid) to authenticated, service_role;
