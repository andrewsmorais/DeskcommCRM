-- O vínculo do dono criado pela página de vendas nascia sem `accepted_at`
-- (auditoria run-11, LOGIN-1): o CRM o tratava como convite pendente, não mandava
-- nenhum e-mail do cliente, recusava a troca para a própria empresa e derrubava a
-- mensagem agendada por ele. A página passa a gravar a data; aqui entram os que já
-- existem. Só administrador vivo que NINGUÉM convidou: convite de verdade mora em
-- `team_invites` e só vira vínculo no aceite, já com a data. Idempotente.
update public.user_organizations
   set accepted_at = created_at
 where role = 'admin'
   and accepted_at is null
   and invited_by is null
   and revoked_at is null;
