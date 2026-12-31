-- REMARCAR DEVOLVE OS LEMBRETES DO COMPROMISSO (auditoria run-11, F4).
--
-- Remarcar é a MESMA linha mudando de `starts_at` (pela tela, pelo agente ou pelo
-- Google), e `reminder_sent_offsets_minutes` guardava os degraus já enviados para
-- a data ANTIGA. O cron `agenda-reminder` lia "o de 1 dia já saiu" e não avisava
-- a data nova — justamente quem remarca ao receber o lembrete ficava sem aviso.
--
-- No banco, e não nas rotas: são três escritores hoje, e o próximo esqueceria.
-- `before update of starts_at` + `when`: não roda em nenhuma outra escrita, nem
-- na do próprio cron. Não mexe em revisão nem no que vai para o Google.
create or replace function public.fn_remarcar_zera_os_lembretes()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.reminder_sent_offsets_minutes := '{}';
  new.reminder_sent_at := null;
  return new;
end;
$$;
revoke execute on function public.fn_remarcar_zera_os_lembretes() from public, anon, authenticated;

drop trigger if exists trg_remarcar_zera_os_lembretes on public.calendar_appointments;
create trigger trg_remarcar_zera_os_lembretes
  before update of starts_at on public.calendar_appointments
  for each row
  when (old.starts_at is distinct from new.starts_at)
  execute function public.fn_remarcar_zera_os_lembretes();

-- Quem JÁ foi remarcado antes desta versão não dá para distinguir de quem só
-- recebeu o aviso, então nada é corrigido para trás.
