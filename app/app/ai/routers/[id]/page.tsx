import { notFound, redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { podeEditarConfigTecnica } from "@/lib/ai/agents/config-tecnica";
import { semClassificador } from "@/lib/ai/routers/classificador-da-plataforma";
import { ROLE_RANK } from "@/lib/auth/types";
import { listClassifierModels } from "@/lib/ai/classifier-models";
import { listSelectableChannels } from "@/lib/channels/selectable";
import { createClient } from "@/lib/supabase/server";
import type { RouterDetailState } from "@/hooks/ai/useRouters";
import { RouterEditorClient } from "./_client";

export const dynamic = "force-dynamic";

const ROUTER_DETAIL_COLUMNS = "id, name, channel_session_id, is_active, config, fallback_agent_id";
const MEMBER_COLUMNS = "id, agent_id, intent_name, intent_description, examples, position, flow_pointer_id";

export default async function RouterEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }

  const supabase = await createClient();

  const [{ data: routerRow }, { data: memberRows }, { data: agentRows }, channelSessions] =
    await Promise.all([
      supabase
        .from("ai_routers")
        .select(ROUTER_DETAIL_COLUMNS)
        .eq("id", id)
        .eq("organization_id", activeOrg.orgId)
        .maybeSingle(),
      supabase
        .from("ai_router_members")
        .select(MEMBER_COLUMNS)
        .eq("router_id", id)
        .eq("organization_id", activeOrg.orgId)
        .order("position", { ascending: true }),
      supabase
        .from("ai_agents")
        .select("id, name")
        .eq("organization_id", activeOrg.orgId)
        .is("archived_at", null)
        .order("name", { ascending: true }),
      listSelectableChannels(supabase, activeOrg.orgId),
    ]);

  if (!routerRow) notFound();

  // Só os modelos que esta organização consegue usar de fato — ver a razão em
  // lib/ai/classifier-models.
  // Modelo do classificador só para a plataforma (auditoria de 14/12/2026): a
  // lista e o valor atual saem daqui antes de virar prop do componente de cliente.
  const mostrarConfigTecnica = podeEditarConfigTecnica(user);
  const classifierModels = mostrarConfigTecnica
    ? await listClassifierModels(supabase, activeOrg.orgId, {
        anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
        openai: Boolean(process.env.OPENAI_API_KEY),
      })
    : [];
  const routerDaTela = mostrarConfigTecnica
    ? routerRow
    : { ...routerRow, config: semClassificador(routerRow.config as Record<string, unknown> | null) };

  const initialState: RouterDetailState = {
    router: routerDaTela as RouterDetailState["router"],
    members: (memberRows ?? []) as RouterDetailState["members"],
  };

  const agents = agentRows ?? [];

  return (
    <div className="flex h-full flex-col gap-6 p-6">
      <RouterEditorClient
        routerId={id}
        initialState={initialState}
        agents={agents}
        channelSessions={channelSessions}
        classifierModels={classifierModels}
        mostrarConfigTecnica={mostrarConfigTecnica}
      />
    </div>
  );
}
