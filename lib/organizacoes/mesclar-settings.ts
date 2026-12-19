import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Grava UM pedaço de `organizations.settings` sem reescrever o resto (0598,
 * auditoria run-6). Ler o objeto inteiro, mesclar em memória e regravar fazia
 * duas telas salvando juntas desfazerem uma à outra — inclusive chaves que a RLS
 * e o MFA leem (`visibility_mode`, `security.mfa_required`).
 *
 * - sem `bloco`: as chaves de `parcial` substituem as de primeiro nível;
 * - com `bloco`: os campos de `parcial` entram DENTRO de `settings[bloco]`.
 *
 * Exige o client de service role (a função é só de `service_role`). Devolve o
 * `settings` gravado, ou `null` se a organização não existe ou a escrita falhou.
 */
export async function mesclarSettingsDaOrganizacao(
  admin: SupabaseClient,
  orgId: string,
  parcial: Record<string, unknown>,
  bloco?: string,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await admin.rpc("fn_mesclar_settings_da_organizacao", {
    p_org: orgId,
    p_parcial: parcial,
    p_bloco: bloco ?? null,
  });
  if (error || data === null || data === undefined) return null;
  return data as Record<string, unknown>;
}
