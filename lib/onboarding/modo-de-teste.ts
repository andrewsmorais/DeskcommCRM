import { todosEmModoDeTeste } from "@/lib/ai/elegibilidade/pre-go-live";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Número novo nasce em modo de teste: o atendente está no ar e não responde a
 * ninguém. `true` = todo número conectado desta empresa ainda está assim. Leitura
 * que falha diz `false`: o aviso é cortesia, e a tela não pode cair por ele.
 */
export async function empresaEmModoDeTeste(organizationId: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from("channel_sessions")
    .select("metadata")
    .eq("organization_id", organizationId)
    .is("archived_at", null);
  return todosEmModoDeTeste((data ?? []).map((c) => c.metadata));
}
