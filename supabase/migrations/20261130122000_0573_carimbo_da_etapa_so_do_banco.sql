-- O carimbo da entrada na etapa (`crm_leads.stage_changed_at`) é só do banco
-- (reforço da auditoria de segurança de 21/11/2026, achado da revisão
-- independente da 0572).
--
-- A 0572 recusa o segundo `lead.stage_changed` da mesma entrada comparando com
-- `stage_changed_at`, e os consumidores (`lib/leads/etapa-confere.ts`) aceitam o
-- aviso quando a etapa "mudou depois" dele. Só que a coluna era gravável pela
-- sessão: a RLS deixa atendente fazer UPDATE em `crm_leads`, e o gatilho da 0071
-- só reescrevia o carimbo quando a etapa mudava. Um atendente gravava
-- `stage_changed_at = 2099-01-01` pela API do banco e, dali em diante, repetia o
-- aviso à vontade, sem mover o card e sem rastro na linha do tempo.
--
-- Agora, para quem chama logado (`authenticated`/`anon`), o carimbo é sempre o
-- do banco: no INSERT, `now()`; no UPDATE sem troca de etapa, o valor antigo. O
-- servidor e as funções `security definer` seguem como antes (o `coalesce` do
-- INSERT preserva quem importa histórico). Nenhuma rota do produto grava a
-- coluna. `create or replace`; idempotente.

create or replace function public.fn_stamp_stage_changed_at() returns trigger
    language plpgsql
    set search_path to 'public', 'pg_temp'
    as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') then
      new.stage_changed_at := now();
    else
      new.stage_changed_at := coalesce(new.stage_changed_at, now());
    end if;
  elsif new.stage_id is distinct from old.stage_id then
    new.stage_changed_at := now();
  elsif current_user in ('authenticated', 'anon') then
    new.stage_changed_at := old.stage_changed_at;
  end if;
  return new;
end$$;
