-- Plano sob medida com os RECURSOS escolhidos pelo dono (pedido de 30/12/2026).
-- `recursos_desligados` guarda o que ficou DE FORA da proposta: recurso novo do
-- catálogo nasce ligado, e linha antiga (vazia) não muda. Só vale no Escala, como
-- `limites_personalizados`. Escrita só pelo servidor. Idempotente.
alter table public.subscriptions
  add column if not exists recursos_desligados text[] not null default '{}'::text[];
comment on column public.subscriptions.recursos_desligados is
  'Chaves de RECURSOS_DO_PLANO fora do plano sob medida. Vazio = tudo do Escala.';
