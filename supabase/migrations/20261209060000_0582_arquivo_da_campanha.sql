-- 0582 — Arquivo da campanha: foto, vídeo ou áudio junto da mensagem (pedido do
-- dono, 09/12/2026).
--
-- `campaigns.midia` guarda o descritor do arquivo que já está no bucket
-- `whatsapp-media`, sob `<org>/campanhas/<campanha>/`: tipo, caminho, mime,
-- tamanho e o nome original (só para a tela). Nulo = só texto, como sempre foi.
-- Quem grava é a rota `POST /api/v1/campaigns/:id/midia`, que confere os BYTES
-- do arquivo; o CHECK só garante a forma, para um `update` à mão não deixar a
-- rodada sem saber o que mandar.
-- Idempotente: coluna nasce nula e o CHECK só é criado quando falta.

alter table public.campaigns add column if not exists midia jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'campaigns_midia_check') then
    alter table public.campaigns add constraint campaigns_midia_check check (
      midia is null
      -- `coalesce`: chave ausente vira NULL, e CHECK com NULL PASSA.
      or coalesce(jsonb_typeof(midia) = 'object'
          and midia->>'tipo' in ('image', 'video', 'audio')
          and jsonb_typeof(midia->'storage_path') = 'string'
          and jsonb_typeof(midia->'media_mime') = 'string'
          and jsonb_typeof(midia->'media_size_bytes') = 'number', false));
  end if;
end $$;
