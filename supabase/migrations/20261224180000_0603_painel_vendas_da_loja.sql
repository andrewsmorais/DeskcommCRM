-- Painel "Vendas da loja" (pedido do dono, 24/12/2026): quem abandonou o
-- carrinho, quem gerou Pix ou boleto e quem pagou, pedido a pedido.
--
-- Nada novo é gravado. O pedido é o negócio que os avisos da loja já movem
-- (`crm_leads.custom_fields.evento_da_venda`), e o horário de cada passo vem do
-- histórico de avisos (`webhook_lead_captures`) e das cobranças criadas pelo
-- agente (`payment_charges`).
--
-- SITUAÇÃO de hoje, uma por pedido:
--   devolvido   — reembolso ou chargeback (vale mesmo com o negócio ganho);
--   assinatura  — assinatura atrasada ou cancelada;
--   pago        — compra aprovada/renovada, ou negócio ganho à mão;
--   nao_pago    — recusado, vencido, ou negócio marcado como perdido;
--   aguardando  — Pix ou boleto gerado e ainda não pago;
--   carrinho    — abandonou antes de gerar o pagamento.
--
-- RECUPERADO = abandonou o carrinho e pagou 30 minutos depois ou mais. O piso
-- existe porque a Shopify avisa o checkout assim que ele começa: sem ele, toda
-- compra normal contaria como recuperada. 30 min é a espera do primeiro lembrete.
--
-- O período recorta pela ÚLTIMA movimentação do pedido.
--
-- Nome e telefone vêm de `contacts`, nunca do histórico de avisos: contato
-- anonimizado (LGPD) aparece anonimizado aqui.
--
-- Só service_role: o `p_org` vem da sessão, resolvido no servidor.
create index if not exists idx_crm_leads_org_pedido_da_loja
  on public.crm_leads (organization_id, updated_at desc)
  where custom_fields ? 'evento_da_venda';

create or replace function public.fn_vendas_da_loja(p_org uuid, p_desde timestamptz, p_ate timestamptz)
returns table(
  lead_id uuid,
  contact_id uuid,
  conversation_id uuid,
  nome text,
  telefone text,
  produto text,
  plataforma text,
  valor_cents bigint,
  situacao text,
  recuperado boolean,
  pago_em timestamptz,
  movimentado_em timestamptz
)
language sql stable security definer set search_path = public as $$
  with pedidos as (
    select l.id, l.contact_id, l.title, l.status, l.value_cents, l.closed_at, l.created_at,
           l.custom_fields->>'evento_da_venda' as evento,
           nullif(btrim(l.custom_fields->>'produto'), '') as produto,
           nullif(btrim(l.custom_fields->>'plataforma'), '') as plataforma
      from public.crm_leads l
     where l.organization_id = p_org
       and l.custom_fields ? 'evento_da_venda'
       and l.custom_fields->>'evento_da_venda' in (
         'carrinho_abandonado', 'aguardando_pagamento', 'compra_aprovada', 'compra_recusada',
         'reembolso', 'chargeback', 'assinatura_cancelada', 'assinatura_atrasada',
         'assinatura_renovada', 'pagamento_expirado')
  ), avisos as (
    select w.lead_id,
           min(w.received_at) filter (where w.fields->>'evento_da_venda' = 'carrinho_abandonado') as abandonou_em,
           min(w.received_at) filter (where w.fields->>'evento_da_venda' = 'compra_aprovada') as pago_em,
           max(w.received_at) as ultimo_em
      from public.webhook_lead_captures w
      join pedidos p on p.id = w.lead_id
     where w.organization_id = p_org
       and w.outcome in ('criado', 'duplicado')
       and w.fields ? 'evento_da_venda'
     group by w.lead_id
  ), cobrancas as (
    select c.lead_id,
           min(c.paid_at) as pago_em,
           max(greatest(c.created_at, c.paid_at)) as ultimo_em
      from public.payment_charges c
      join pedidos p on p.id = c.lead_id
     where c.organization_id = p_org
     group by c.lead_id
  ), linhas as (
    select p.*,
           case
             when p.evento in ('reembolso', 'chargeback') then 'devolvido'
             when p.evento in ('assinatura_cancelada', 'assinatura_atrasada') then 'assinatura'
             when p.evento in ('compra_aprovada', 'assinatura_renovada') or p.status = 'won' then 'pago'
             when p.evento in ('compra_recusada', 'pagamento_expirado') or p.status = 'lost' then 'nao_pago'
             when p.evento = 'aguardando_pagamento' then 'aguardando'
             else 'carrinho'
           end as situacao,
           a.abandonou_em,
           coalesce(
             least(a.pago_em, c.pago_em),
             case when p.status = 'won' then p.closed_at end
           ) as pago_em,
           greatest(a.ultimo_em, c.ultimo_em, coalesce(p.closed_at, p.created_at)) as movimentado_em
      from pedidos p
      left join avisos a on a.lead_id = p.id
      left join cobrancas c on c.lead_id = p.id
  )
  select l.id,
         l.contact_id,
         v.id,
         coalesce(nullif(btrim(ct.display_name), ''), nullif(btrim(ct.name), ''), l.title),
         ct.phone_number,
         l.produto,
         l.plataforma,
         l.value_cents,
         l.situacao,
         coalesce(l.situacao = 'pago' and l.pago_em >= l.abandonou_em + interval '30 minutes', false),
         l.pago_em,
         l.movimentado_em
    from linhas l
    left join public.contacts ct on ct.id = l.contact_id and ct.organization_id = p_org
    left join lateral (
      select cv.id
        from public.conversations cv
       where cv.organization_id = p_org
         and cv.contact_id = l.contact_id
         and not cv.is_group
       order by cv.last_message_at desc nulls last, cv.created_at desc
       limit 1
    ) v on true
   where l.movimentado_em >= p_desde and l.movimentado_em < p_ate;
$$;
revoke all on function public.fn_vendas_da_loja(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_vendas_da_loja(uuid, timestamptz, timestamptz) to service_role;

-- Os totais dos cartões: contados no banco, sobre TODOS os pedidos do período,
-- e não sobre a página que a tela mostra. `sem_valor` existe porque nem toda
-- plataforma informa o preço no aviso (a Kiwify não informa de forma confiável).
create or replace function public.fn_vendas_da_loja_resumo(p_org uuid, p_desde timestamptz, p_ate timestamptz)
returns table(
  situacao text,
  pedidos bigint,
  valor_cents bigint,
  sem_valor bigint,
  recuperados bigint,
  recuperado_cents bigint
)
language sql stable security definer set search_path = public as $$
  select v.situacao,
         count(*)::bigint,
         coalesce(sum(v.valor_cents), 0)::bigint,
         count(*) filter (where coalesce(v.valor_cents, 0) = 0)::bigint,
         count(*) filter (where v.recuperado)::bigint,
         coalesce(sum(v.valor_cents) filter (where v.recuperado), 0)::bigint
    from public.fn_vendas_da_loja(p_org, p_desde, p_ate) v
   group by v.situacao;
$$;
revoke all on function public.fn_vendas_da_loja_resumo(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_vendas_da_loja_resumo(uuid, timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';
