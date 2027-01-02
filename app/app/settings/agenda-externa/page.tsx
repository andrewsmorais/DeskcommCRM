/**
 * Configurações → Agenda de outra plataforma. Para quem já usa outro sistema de
 * agendamento e quer que o agente respeite o que está lá e marque nos dois.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { createClient } from "@/lib/supabase/server";
import { nomesDosAtendentes } from "@/lib/users/nome-do-atendente";

import { AgendaExternaClient } from "./_client";

export const dynamic = "force-dynamic";

export default async function AgendaExternaPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) redirect("/403");
  const supabase = await createClient();
  const { data: membros } = await supabase
    .from("user_organizations")
    .select("user_id")
    .eq("organization_id", activeOrg.orgId)
    .is("revoked_at", null);
  const ids = (membros ?? []).map((m) => String(m.user_id));
  const nomes = await nomesDosAtendentes(ids);

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{traduzir("Agenda de outra plataforma", user.idioma)}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {traduzir(
            "Já usa outro sistema para marcar horários? Ligue ele aqui. O agente deixa de oferecer o que está ocupado lá e, se a plataforma permitir, marca nos dois lugares.",
            user.idioma,
          )}
        </p>
      </header>
      <AgendaExternaClient pessoas={ids.map((id) => ({ id, nome: nomes.get(id) ?? id.slice(0, 8) }))} />
    </div>
  );
}
