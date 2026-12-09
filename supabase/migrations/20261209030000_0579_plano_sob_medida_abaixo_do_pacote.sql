-- 0579 — Plano sob medida: os números podem ficar ABAIXO do pacote do Escala.
--
-- Pedido do dono do ChatAI Online (09/12/2026): montar para uma empresa, por
-- exemplo, "4 agentes, 2 chatbots, 1 WhatsApp" pelo preço que ele combinar.
-- A proposta do Escala (0492) só aceitava números iguais ou maiores que o
-- pacote; agora aceita de 1 a 1000. Quem escolhe é só o super-admin, pela rota
-- `POST /api/v1/admin/tenants/[id]/plano`; o checkout continua sem proposta.
-- Os recursos (passos de chatbot, ferramentas) seguem os do Escala.
--
-- Idempotente: `create or replace` da última definição, com o mesmo revoke/grant.

create or replace function public.fn_limite_do_plano(p_org uuid, p_limite text)
returns integer language plpgsql stable security definer set search_path = public as $$
declare
  -- Os pacotes da página (lib/billing/catalogo.ts, PLANOS_COMERCIAIS).
  pacotes constant jsonb := '{
    "essencial": {"whatsapp": 2, "pipelines": 2, "agentes_ia": 1, "chatbots": 1, "usuarios": 2},
    "impulso":   {"whatsapp": 4, "pipelines": 4, "agentes_ia": 2, "chatbots": 2, "usuarios": 4},
    "escala":    {"whatsapp": 6, "pipelines": 6, "agentes_ia": 3, "chatbots": 3, "usuarios": 6}
  }'::jsonb;
  v_plano text;
  v_limite integer;
  v_proposta jsonb;
  v_valor numeric;
  s record;
begin
  if p_limite not in ('whatsapp', 'pipelines', 'agentes_ia', 'chatbots', 'usuarios') then
    raise exception 'limite_desconhecido' using errcode = '22023';
  end if;
  v_plano := public.fn_plano_vigente_da_org(p_org);
  if v_plano is null then return null; end if;
  if v_plano in ('inativo', 'desconhecido') then return 0; end if;
  v_limite := (pacotes -> v_plano ->> p_limite)::integer;

  select sub.limites_personalizados, sub.troca_tipo, sub.troca_plano, sub.troca_efetiva_em
    into s
    from public.subscriptions sub
   where sub.organization_id = p_org
   order by sub.created_at desc nulls last, sub.id desc
   limit 1;
  -- Plano sob medida (Escala com números do dono): de 1 a 1000, inteiro.
  -- Desde a 0579 pode ficar ABAIXO do pacote: o dono combina o preço.
  if v_plano = 'escala' and jsonb_typeof(s.limites_personalizados) = 'object' then
    v_proposta := s.limites_personalizados -> p_limite;
    if jsonb_typeof(v_proposta) = 'number' then
      v_valor := (v_proposta #>> '{}')::numeric;
      if v_valor = trunc(v_valor) and v_valor >= 1 and v_valor <= 1000 then
        v_limite := v_valor::integer;
      end if;
    end if;
  end if;
  -- Descida pendente: criar já respeita o plano menor.
  if s.troca_tipo = 'downgrade' and s.troca_plano in ('essencial', 'impulso', 'escala')
     and s.troca_plano <> v_plano then
    v_limite := least(v_limite, (pacotes -> s.troca_plano ->> p_limite)::integer);
  end if;
  return v_limite;
end;
$$;
revoke execute on function public.fn_limite_do_plano(uuid, text) from public, anon, authenticated;
grant execute on function public.fn_limite_do_plano(uuid, text) to service_role;
