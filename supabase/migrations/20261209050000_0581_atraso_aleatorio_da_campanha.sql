-- 0581 — Atraso aleatório e pausa a cada N mensagens na campanha (pedido do dono,
-- 09/12/2026, com a tela de uma ferramenta de prospecção como referência):
--   "aguarde X a Y segundos antes de cada mensagem" e
--   "aguarde X a Y segundos depois de cada N mensagens".
--
-- `intervalo_segundos` (0375) segue sendo o mínimo; `intervalo_max_segundos` é o
-- teto do sorteio — sem ele, o intervalo é fixo como sempre foi. A pausa é
-- opcional e só vale com os três campos. Tudo nulo = o comportamento de antes.
-- Idempotente: `add column if not exists` e CHECK criado só quando falta (os
-- dados de um clone não violam: as colunas nascem nulas).

alter table public.campaigns add column if not exists intervalo_max_segundos integer;
alter table public.campaigns add column if not exists pausa_a_cada integer;
alter table public.campaigns add column if not exists pausa_min_segundos integer;
alter table public.campaigns add column if not exists pausa_max_segundos integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'campaigns_intervalo_max_check') then
    alter table public.campaigns add constraint campaigns_intervalo_max_check check (
      intervalo_max_segundos is null
      or (intervalo_max_segundos between 1 and 86400
          and intervalo_segundos is not null
          and intervalo_max_segundos >= intervalo_segundos));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_pausa_check') then
    alter table public.campaigns add constraint campaigns_pausa_check check (
      (pausa_a_cada is null and pausa_min_segundos is null and pausa_max_segundos is null)
      or (pausa_a_cada is not null
          and pausa_min_segundos is not null
          and pausa_max_segundos is not null
          and pausa_a_cada between 1 and 1000
          and pausa_min_segundos between 1 and 86400
          and pausa_max_segundos between pausa_min_segundos and 86400));
  end if;
end $$;
