-- Folga até o fim do dia do vencimento (auditoria de 25/12/2026). O período pago
-- termina à meia-noite UTC do dia do vencimento, 21h da véspera em Brasília, e o
-- Asaas só cobra ao longo desse dia: em toda renovação, quem estava em dia perdia
-- o acesso por horas. 27 horas = fim do dia do vencimento em Brasília. Cancelada
-- não tem folga; cobrança que falha segue cortando na hora (`past_due`). A mesma
-- conta mora em `lib/billing.ts` (FOLGA_DO_VENCIMENTO_MS). Idempotente.

create or replace function public.fn_plano_vigente_da_org(p_org uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  s record;
  v_plano text;
begin
  select sub.plan_type, sub.plan_id, sub.status, sub.current_period_end,
         sub.troca_tipo, sub.troca_plano, sub.troca_efetiva_em
    into s
    from public.subscriptions sub
   where sub.organization_id = p_org
   order by sub.created_at desc nulls last, sub.id desc
   limit 1;
  if not found then return null; end if;
  if s.current_period_end is null or not (
       (s.status in ('active', 'trialing')
        and s.current_period_end + interval '27 hours' > now())
       or (s.status = 'canceled' and s.current_period_end > now())) then
    return 'inativo';
  end if;
  v_plano := s.plan_type;
  if s.troca_tipo = 'downgrade' and s.troca_efetiva_em is not null
     and s.troca_efetiva_em <= now() and s.troca_plano in ('essencial', 'impulso', 'escala') then
    v_plano := s.troca_plano;
  end if;
  if v_plano is null then
    select p.slug into v_plano from public.plans p where p.id = s.plan_id;
  end if;
  if v_plano is null or v_plano not in ('essencial', 'impulso', 'escala') then
    return 'desconhecido';
  end if;
  return v_plano;
end;
$$;
revoke execute on function public.fn_plano_vigente_da_org(uuid) from public, anon, authenticated;
grant execute on function public.fn_plano_vigente_da_org(uuid) to service_role;

notify pgrst, 'reload schema';
