-- O endereço secreto da Captação só para quem administra a Captação (item a
-- validar V6 da auditoria de segurança de 21/11/2026, confirmado no banco em
-- 30/11/2026).
--
-- A tela de Webhooks e as rotas `/api/v1/webhook-sources` exigem gerente, mas a
-- policy de leitura de `webhook_sources` só pedia ser membro da organização:
-- um leitor, com a própria sessão, lia `path_token` pela API do banco. Para as
-- fontes de loja sem segredo (a CartPanda, por exemplo), o endereço sozinho
-- autoriza avisos de venda — o leitor passava a poder criar e mover negócios.
--
-- A leitura passa a exigir gerente (o mesmo papel da escrita e da tela). Quem
-- lê com papel menor hoje é só o servidor (service role, MCP, captação),
-- que ignora a RLS. Idempotente.

drop policy if exists "webhook_sources_select" on public.webhook_sources;
create policy "webhook_sources_select" on public.webhook_sources
  for select using (
    public.fn_is_platform_admin()
    or ((organization_id in (select public.fn_user_org_ids()))
        and public.fn_role_at_least(organization_id, 'manager'))
  );
