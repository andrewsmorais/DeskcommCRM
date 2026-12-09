-- 0583 — Horário da campanha por dia da semana (pedido do dono, 09/12/2026).
--
-- `campaigns.janela_por_dia`: objeto com chaves "0" (domingo) a "6" (sábado).
-- Valor `{"inicio": h, "fim": h}` = a janela daquele dia; `null` = não envia
-- naquele dia. Dia sem chave usa a janela geral (`janela_inicio_hora` /
-- `janela_fim_hora`), então coluna nula = o comportamento de antes.
-- A forma de cada dia é conferida pela API (Zod); o CHECK guarda o essencial:
-- é um objeto, e nenhuma chave fora de 0–6.
-- Idempotente: coluna nasce nula e o CHECK só é criado quando falta.

alter table public.campaigns add column if not exists janela_por_dia jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'campaigns_janela_por_dia_check') then
    alter table public.campaigns add constraint campaigns_janela_por_dia_check check (
      janela_por_dia is null
      -- `case` e não `and`: `-` sobre um escalar ERRA, e o Postgres não promete
      -- a ordem de avaliação de um `and`. Sobra chave depois de tirar 0–6 = recusa.
      or case when jsonb_typeof(janela_por_dia) = 'object'
              then (janela_por_dia - array['0', '1', '2', '3', '4', '5', '6']) = '{}'::jsonb
              else false end);
  end if;
end $$;
