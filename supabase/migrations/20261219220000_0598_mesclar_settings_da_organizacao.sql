-- 0598 — gravar UM pedaço de organizations.settings sem reescrever o resto (auditoria run-6)
--
-- `organizations.settings` tem muitos donos (MFA, tags internas, venda pelo
-- canal, IA, voz, roteamento, campanhas, conversas, propostas, sons, variáveis,
-- exportação...). Quase todos liam o jsonb INTEIRO, mesclavam em memória e
-- regravavam o objeto inteiro: duas telas salvando juntas desfaziam uma a outra,
-- em silêncio — inclusive `visibility_mode` e `security.mfa_required`, que a RLS
-- e o MFA leem. Esta função faz o merge numa instrução só (atômico contra os
-- outros escritores) e devolve o `settings` gravado. Só `service_role`.
--   p_bloco nulo  → settings || p_parcial        (chaves de primeiro nível)
--   p_bloco 'x'   → settings.x || p_parcial      (campos dentro de um bloco)
-- Idempotente; sem BEGIN/COMMIT.

create or replace function public.fn_mesclar_settings_da_organizacao(
  p_org uuid,
  p_parcial jsonb,
  p_bloco text default null
)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $f$
  update public.organizations
     set settings = case
       when p_bloco is null then coalesce(settings, '{}'::jsonb) || p_parcial
       else jsonb_set(
         coalesce(settings, '{}'::jsonb),
         array[p_bloco],
         case when jsonb_typeof(settings -> p_bloco) = 'object' then settings -> p_bloco else '{}'::jsonb end
           || p_parcial,
         true
       )
     end
   where id = p_org
     and jsonb_typeof(p_parcial) = 'object'
  returning settings;
$f$;

revoke execute on function public.fn_mesclar_settings_da_organizacao(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.fn_mesclar_settings_da_organizacao(uuid, jsonb, text) to service_role;

notify pgrst, 'reload schema';
