-- Linha contada no plano não muda de empresa pela sessão (item a validar V10
-- da auditoria de segurança de 21/11/2026, confirmado no banco em 30/11/2026).
--
-- A 0563 barra, na escrita direta, o que passa do limite do plano: chatbots
-- ligados, funis, agentes, pessoas da equipe e números de WhatsApp. Mas o
-- gatilho dela olha só as colunas de estado, e `organization_id` não estava na
-- lista. Medido: com um Essencial no limite de 2 usuários, o admin de duas
-- organizações inseriu um vínculo na outra (sem plano, sem limite) e o MOVEU
-- para o Essencial com um UPDATE de `organization_id` — 4 usuários ativos, com
-- login funcionando.
--
-- Nenhuma tela move estas linhas de empresa. Para a escrita DIRETA da sessão
-- (`current_user` authenticated ou anon — a função não é security definer,
-- então dentro de uma função do servidor nada muda), trocar `organization_id`
-- é recusado. O servidor segue livre. Idempotente.

create or replace function public.fn_linha_nao_muda_de_empresa()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.organization_id is distinct from old.organization_id then
    raise exception 'organizacao_imutavel' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.fn_linha_nao_muda_de_empresa() from public, anon;

drop trigger if exists trg_linha_nao_muda_de_empresa on public.chatbot_flows;
create trigger trg_linha_nao_muda_de_empresa before update of organization_id on public.chatbot_flows
  for each row execute function public.fn_linha_nao_muda_de_empresa();
drop trigger if exists trg_linha_nao_muda_de_empresa on public.crm_pipelines;
create trigger trg_linha_nao_muda_de_empresa before update of organization_id on public.crm_pipelines
  for each row execute function public.fn_linha_nao_muda_de_empresa();
drop trigger if exists trg_linha_nao_muda_de_empresa on public.ai_agents;
create trigger trg_linha_nao_muda_de_empresa before update of organization_id on public.ai_agents
  for each row execute function public.fn_linha_nao_muda_de_empresa();
drop trigger if exists trg_linha_nao_muda_de_empresa on public.user_organizations;
create trigger trg_linha_nao_muda_de_empresa before update of organization_id on public.user_organizations
  for each row execute function public.fn_linha_nao_muda_de_empresa();
drop trigger if exists trg_linha_nao_muda_de_empresa on public.channel_sessions;
create trigger trg_linha_nao_muda_de_empresa before update of organization_id on public.channel_sessions
  for each row execute function public.fn_linha_nao_muda_de_empresa();
