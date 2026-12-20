-- 0599 — convites: pelo login só ler e revogar (auditoria run-6, reforço)
--
-- Sem BEGIN/COMMIT; idempotente.

-- Convites: pelo login, só LER e REVOGAR (UPDATE de `revoked_at`, na rota de
-- revogação). Emitir e reenviar são do servidor (service role). Apagar a linha
-- pela REST fazia o token dela valer como "convite antigo, sem linha"; desde a
-- auditoria run-6 o aceite recusa token sem linha, e aqui a escrita que não tem
-- dono pelo login sai.
revoke insert, delete, truncate on public.team_invites from anon, authenticated;
do $f$ begin perform public.fn_aplicar_travas_de_suporte(); end $f$;

notify pgrst, 'reload schema';
