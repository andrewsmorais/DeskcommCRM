/** A conta do Instagram ou a Página do Facebook que a tela escolheu, com o acesso aberto. Lida com a RLS de quem pede. */
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { acessoDaConta } from "./conta";

export async function contaDaMetaNaTela(
  organizationId: string,
  canalId: string,
): Promise<{ rede: "instagram" | "facebook"; contaId: string; token: string } | "nao_encontrada" | "sem_acesso"> {
  const db = await createClient();
  const { data } = await db
    .from("channel_sessions")
    .select("provider, rede_conta_id")
    .eq("organization_id", organizationId)
    .eq("id", canalId)
    .in("provider", ["instagram", "facebook"])
    .is("archived_at", null)
    .maybeSingle();
  const linha = data as { provider: "instagram" | "facebook"; rede_conta_id: string | null } | null;
  if (!linha?.rede_conta_id) return "nao_encontrada";
  const { provider: rede, rede_conta_id: contaId } = linha;
  const acesso = await acessoDaConta(createAdminClient(), { organizationId, rede, contaId });
  return acesso ? { rede, contaId, token: acesso.token } : "sem_acesso";
}
