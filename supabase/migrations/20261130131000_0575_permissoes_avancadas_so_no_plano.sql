-- "Permissões avançadas" (telefone oculto e interface por membro) só no plano
-- que as inclui, também na escrita direta (item a validar V9 da auditoria de
-- segurança de 21/11/2026, confirmado no banco em 30/11/2026).
--
-- As rotas `/api/v1/team/[user_id]/telefone` e `/interface` conferem o plano,
-- mas o estado mora em `user_organizations.ocultar_telefone` e
-- `.interface_settings`, que o admin da organização grava direto pela API do
-- banco (a policy de UPDATE é de admin). Medido: num Essencial ativo, o admin
-- ligou `ocultar_telefone` de um atendente e `fn_eu_oculto_telefone` passou a
-- mascarar os telefones dele — um recurso do Escala sem pagar.
--
-- O gatilho só olha a escrita DIRETA da sessão (`current_user` authenticated
-- ou anon: a função do gatilho NÃO é security definer, então dentro de uma
-- função do servidor o `current_user` é o dono dela e nada muda). Só LIGAR
-- é barrado: desligar e voltar a interface para o padrão continuam livres, e
-- quem desce de plano não fica preso. Sem assinatura nenhuma (instalação sem
-- cobrança), `fn_plano_alcanca` libera, como em todo o resto.
--
-- `fn_minha_org_alcanca_plano` existe porque `fn_plano_alcanca` é só da
-- service role: a versão para a sessão responde só sobre organização de que
-- quem pergunta é membro (para outra, `false`), e não vaza o plano de ninguém.
-- Idempotente.

create or replace function public.fn_minha_org_alcanca_plano(p_org uuid, p_minimo text)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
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

create or replace function public.fn_permissoes_avancadas_pelo_plano()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if public.fn_is_platform_admin() then
    return new;
  end if;
  if (coalesce(new.ocultar_telefone, false)
        and (tg_op = 'INSERT' or not coalesce(old.ocultar_telefone, false)))
     or (new.interface_settings is distinct from '{"preset":"completa"}'::jsonb
        and (tg_op = 'INSERT' or new.interface_settings is distinct from old.interface_settings)) then
    if not public.fn_minha_org_alcanca_plano(new.organization_id, 'escala') then
      raise exception 'plano_sem_recurso:permissoes_avancadas' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.fn_permissoes_avancadas_pelo_plano() from public, anon;

drop trigger if exists trg_permissoes_avancadas_pelo_plano on public.user_organizations;
create trigger trg_permissoes_avancadas_pelo_plano
  before insert or update of ocultar_telefone, interface_settings on public.user_organizations
  for each row execute function public.fn_permissoes_avancadas_pelo_plano();
