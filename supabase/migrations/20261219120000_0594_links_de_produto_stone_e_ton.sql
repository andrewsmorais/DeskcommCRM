-- 0594 — Links de produto: Stone e Ton entram na lista de plataformas
--
-- Pedido do dono do produto (19/12/2026): quem cobra pela maquininha Stone ou
-- Ton também vende por link, criado à mão no app da conta. Do mesmo jeito que a
-- Kirvano (0592), a empresa cola o link em Configurações › Pagamentos e o agente
-- manda o link do produto escolhido. A confirmação do pagamento é manual: nem a
-- Stone nem a Ton mandam aviso de venda para o CRM por esse link.
--
-- O que muda: só o CHECK de `payment_product_links.platform`, que passa a aceitar
-- 'stone' e 'ton'. Nenhuma linha existente viola o CHECK novo (ele só alarga).
-- Idempotente: drop if exists + add. Sem função nova.

alter table public.payment_product_links
  drop constraint if exists payment_product_links_plataforma_conhecida;
alter table public.payment_product_links
  add constraint payment_product_links_plataforma_conhecida
  check (platform in ('kiwify', 'cakto', 'hotmart', 'kirvano', 'stone', 'ton'));

comment on table public.payment_product_links is
  'Links de checkout de produtos (Kiwify, Cakto, Hotmart, Kirvano, Stone, Ton) que o agente envia. Server-side only: RLS ligada sem policies e grants revogados de anon/authenticated.';
