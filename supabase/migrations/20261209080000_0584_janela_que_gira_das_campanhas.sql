-- 0584 — A janela das campanhas gira (auditoria de segurança de 09/12/2026).
--
-- O worker de campanhas (`lib/campanhas/rodada.ts`) lê UMA janela de campanhas
-- `running` para a instalação inteira: 30 linhas, ordenadas por `started_at`.
-- Campanha que não anda (empresa sem o extra, semana inteira desligada, número
-- desconectado) continuava `running` e com o mesmo `started_at`: 30 delas
-- ocupavam as 30 vagas em TODA rodada, e as campanhas das outras empresas nunca
-- eram avaliadas — "em andamento" sem enviar nada.
--
-- O conserto é a janela girar: cada rodada carimba quem ela olhou, e a janela
-- ordena primeiro por quem foi olhado há mais tempo (nunca olhado = primeiro).
-- A coluna é só de ordem de fila: não decide envio, ritmo nem estado.
--
-- Idempotente; sem dado a corrigir (nulo = "ainda não olhada", que é a verdade
-- para toda linha existente).

alter table public.campaigns add column if not exists ultima_avaliacao_em timestamptz;

comment on column public.campaigns.ultima_avaliacao_em is
  'Quando a rodada do worker de campanhas olhou esta campanha pela última vez. Só ordena a janela (0584).';

create index if not exists campaigns_janela_que_gira_idx
  on public.campaigns (ultima_avaliacao_em asc nulls first, started_at asc)
  where status = 'running';
