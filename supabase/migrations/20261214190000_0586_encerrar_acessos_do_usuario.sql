-- 0586 — encerrar os acessos de um usuário (auditoria de segurança de 14/12/2026)
--
-- A conta criada pela página de vendas nasce com a senha escolhida por quem
-- fez o checkout, sem prova de que essa pessoa é a dona do e-mail. Quando o
-- dono verdadeiro liga o "Entrar com Google" a essa conta (antes ou depois de
-- abrir o link de confirmação), tudo o que quem fez o checkout pode ter deixado
-- de pé tem de cair (`reivindicarContaDoCheckout`, em
-- `lib/auth/confirmacao-de-email.ts`):
--
--   * as sessões abertas — a API admin do Supabase Auth troca a senha, mas não
--     encerra sessões pelo id do usuário. Os refresh tokens caem junto (FK
--     `on delete cascade` no GoTrue) e o `getUser()` passa a recusar o JWT cuja
--     sessão sumiu. `p_manter_sessao` preserva a sessão de quem acabou de provar
--     a posse do e-mail;
--   * os tokens de API (`api_tokens`) que esse usuário criou — o token `dsk_`
--     não depende de senha nem de sessão, e um admin pode criá-lo direto pela
--     REST com o próprio JWT;
--   * os fatores de dois passos (`auth.mfa_factors`) — um TOTP cadastrado por
--     quem fez o checkout trancaria o dono do lado de fora;
--   * os convites de equipe que ele mandou e ninguém aceitou ainda
--     (`team_invites`). Quem JÁ aceitou não sai daqui: a mesma conta pode ser
--     de um comprador de verdade com equipe de verdade — o dono recebe o aviso
--     de conferir a equipe (`/app/team?aviso=conta-reivindicada`).
--
-- Sem seletor além do próprio usuário, e alcançável só pelo service_role:
-- quem tem a service role já poderia fazer isso direto no banco.
create or replace function public.fn_encerrar_acessos_do_usuario(
  p_user_id uuid,
  p_manter_sessao uuid default null
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path to ''
as $$
declare
  v_sessoes integer := 0;
  v_tokens  integer := 0;
  v_fatores integer := 0;
  v_convites integer := 0;
begin
  if p_user_id is null then
    return jsonb_build_object('sessoes', 0, 'tokens', 0, 'fatores', 0, 'convites', 0);
  end if;

  delete from auth.sessions
   where user_id = p_user_id
     and (p_manter_sessao is null or id <> p_manter_sessao);
  get diagnostics v_sessoes = row_count;

  update public.api_tokens
     set revoked_at = now()
   where created_by = p_user_id
     and revoked_at is null;
  get diagnostics v_tokens = row_count;

  delete from auth.mfa_factors where user_id = p_user_id;
  get diagnostics v_fatores = row_count;

  update public.team_invites
     set revoked_at = now()
   where invited_by = p_user_id
     and accepted_at is null
     and revoked_at is null;
  get diagnostics v_convites = row_count;

  return jsonb_build_object(
    'sessoes', v_sessoes, 'tokens', v_tokens, 'fatores', v_fatores, 'convites', v_convites
  );
end
$$;

revoke execute on function public.fn_encerrar_acessos_do_usuario(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.fn_encerrar_acessos_do_usuario(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
