import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/ai/agents  — list agents da org ativa (manager+).
 *                            Inclui kind, priority, published_version_id, paused_at, operation_mode, operation_revision, archived_at,
 *                            e o provider/model da VERSÃO PUBLICADA (ver abaixo).
 *                            Filtro `?include_archived=true` opcional.
 * POST /api/v1/ai/agents  — create agent (admin).
 *                            Mode A (legacy rag_bot): body sem `version` → cria agent
 *                              kind='rag_bot' (mantém compat com Spec 05 / EPIC-06).
 *                            Mode B (mcp_agent S-13.06): body com `version` → cria
 *                              agent kind='mcp_agent' + ai_agent_versions v1 draft
 *                              numa sequência ordenada (rollback se versão falhar).
 *
 * Auth: cookie session. organization_id resolvido do JWT — nunca do body.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mcpAgentDraftRecords } from "@/lib/ai/agents/create-draft";
import { ocultarConfigTecnica, podeEditarConfigTecnica, preencherConfigTecnica, travarConfigTecnica, configTecnicaDaPlataforma } from "@/lib/ai/agents/config-tecnica";
import { criarDentroDaCotaDeAgentes } from "@/lib/billing/cota-de-agentes";
import { mensagemDoEscopo, validarEscopoDaVersao } from "@/lib/ai/agents/escopo";
import { agentCreateSchema } from "@/lib/ai/guardrails-schema";
import { agentMcpCreateSchema } from "@/lib/ai/agents/validation";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

const AGENT_COLUMNS =
  "id, organization_id, name, description, model, system_prompt, is_active, is_default, kind, priority, published_version_id, paused_at, operation_mode, operation_revision, archived_at, config, guardrails, active_kb_version_id, created_at, updated_at";

/**
 * As mesmas colunas MAIS o join da versão publicada — só para a LISTAGEM.
 *
 * Existe porque `useAgentsList` refaz a busca por esta rota depois da primeira
 * pintura: sem o join aqui, o "modelo em vigor" do cartão voltava a ser o id do
 * CADASTRO no primeiro refetch, e o conserto durava um instante. Duas fontes para
 * a mesma lista têm de pedir as mesmas colunas.
 *
 * NÃO entra no POST de propósito: agente recém-criado tem
 * `published_version_id = null` por construção, o embed seria sempre nulo, e
 * pedi-lo ali faz o tipo gerado da linha inserida deixar de resolver (`GenericStringError`).
 */
const AGENT_COLUMNS_COM_VERSAO =
  AGENT_COLUMNS +
  ", versao_publicada:ai_agent_versions!ai_agents_published_version_id_fkey(provider, model)";

const VERSION_COLUMNS =
  "id, organization_id, agent_id, version_number, system_prompt, provider, model, credential_id, tool_ids, trigger_config, channel_session_id, max_steps, token_budget, cost_budget_cents, history_message_window, history_token_window, handoff_keywords, handoff_tool_enabled, proposal_ai_draft_enabled, cases_enabled, split_messages, split_max_chars, followup, voz_enabled, voz_quando, operator_enabled, operator_model, operator_tool_ids, status, published_at, superseded_at, created_at, created_by,pipeline_ids,knowledge_source_ids,provisioning_origin,inbound_debounce_ms,image_vision_enabled";

// ---------------------------------------------------------------------------
// GET — list
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();

  const authz = await requireRole("manager", { requestId, resource: "ai_agents" });
  if (!authz.ok) return authz.response;
  const { org: activeOrg } = authz;

  const includeArchived = req.nextUrl.searchParams.get("include_archived") === "true";

  const supabase = await createClient();
  let query = supabase
    .from("ai_agents")
    .select(AGENT_COLUMNS_COM_VERSAO)
    .eq("organization_id", activeOrg.orgId);

  if (!includeArchived) {
    query = query.is("archived_at", null);
  }

  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) return fail("internal_error", "Erro ao listar agentes.", 500, { requestId });

  // Provedor, modelo e limites só para a plataforma (auditoria de 14/12/2026).
  const pode = podeEditarConfigTecnica(authz.user);
  return ok(
    (data ?? []).map((linha) => ocultarConfigTecnica(linha as unknown as Record<string, unknown>, pode)),
    { requestId },
  );
}

// ---------------------------------------------------------------------------
// POST — create
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();

  const authz = await requireRole("admin", { requestId, resource: "ai_agents" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user: authUser, org: activeOrg } = authz;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return fail("invalid_request", t("Body JSON inválido."), 400, { requestId });
  }

  const wantsMcp =
    typeof rawBody === "object" &&
    rawBody !== null &&
    ("version" in rawBody || (rawBody as { kind?: unknown }).kind === "mcp_agent");

  const admin = createAdminClient();

  // Quantos agentes o plano permite (lib/billing/cota-de-agentes.ts). Contagem
  // e criação dentro da MESMA reserva: dois pedidos simultâneos no limite não
  // criam os dois.
  return criarDentroDaCotaDeAgentes(
    admin,
    activeOrg.orgId,
    { isento: authUser.is_platform_admin || Boolean(authUser.support) },
    (cota) => fail(cota.code, t(cota.message), cota.status, { requestId }),
    () => criarAgente(),
  );

  async function criarAgente(): Promise<Response> {
    if (wantsMcp) {
      // O cliente não vê nem manda campos técnicos (auditoria de 14/12/2026):
      // o padrão da plataforma entra antes da validação.
      const podeCriar = podeEditarConfigTecnica(authUser);
      const corpo =
        rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
          ? {
              ...(rawBody as Record<string, unknown>),
              version: preencherConfigTecnica((rawBody as Record<string, unknown>).version, {
                pode: podeCriar,
              }),
            }
          : rawBody;
      const parsed = agentMcpCreateSchema.safeParse(corpo);
      if (!parsed.success) {
        return fail("validation_failed", t("Campos inválidos."), 422, {
          requestId,
          details: parsed.error.flatten(),
        });
      }
      const input = {
        ...parsed.data,
        version: travarConfigTecnica(parsed.data.version, {
          pode: podeEditarConfigTecnica(authUser),
          modo: "insert",
        }),
      };

      // Validate scope before the first write; a rejected form leaves no orphan.
      const escopo = await validarEscopoDaVersao(admin, activeOrg.orgId, input.version);
      if (!escopo.ok)
        return fail("validation_failed", mensagemDoEscopo(escopo), 422, { requestId });
      const records = mcpAgentDraftRecords({ orgId: activeOrg.orgId, userId: authUser.id }, input);
      const { data: agentRow, error: agentError } = await admin
        .from("ai_agents")
        .insert(records.agent)
        .select(AGENT_COLUMNS)
        .single();
      if (agentError || !agentRow)
        return fail("internal_error", "Erro ao criar agente.", 500, { requestId });
      const { data: versionRow, error: versionError } = await admin
        .from("ai_agent_versions")
        .insert(records.version)
        .select(VERSION_COLUMNS)
        .single();
      if (versionError || !versionRow) {
        await admin
          .from("ai_agents")
          .update({ archived_at: new Date().toISOString() })
          .eq("organization_id", activeOrg.orgId)
          .eq("id", agentRow.id);
        return fail("internal_error", t("Erro ao criar versão inicial."), 500, { requestId });
      }

      void audit({
        action: "ai_agent.created",
        actorUserId: authUser.id,
        organizationId: activeOrg.orgId,
        resourceType: "ai_agent",
        resourceId: agentRow.id,
        requestId,
        metadata: { kind: "mcp_agent", first_version_id: versionRow.id, priority: input.priority },
      });

      const pode = podeEditarConfigTecnica(authUser);
      return ok(
        {
          agent: ocultarConfigTecnica(agentRow as Record<string, unknown>, pode),
          version: ocultarConfigTecnica(versionRow as Record<string, unknown>, pode),
        },
        { status: 201, requestId },
      );
    }

    // Legacy path — kind='rag_bot' (default DB constraint).
    const parsed = agentCreateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return fail("validation_failed", t("Campos inválidos."), 422, {
        requestId,
        details: parsed.error.flatten(),
      });
    }
    const input = parsed.data;

    const { data, error } = await admin
      .from("ai_agents")
      .insert({
        organization_id: activeOrg.orgId,
        name: input.name,
        description: input.description ?? null,
        // O modelo é da plataforma para quem não é o dono (DECISOES-DO-DONO): o
        // caminho legado gravava o do corpo sem trava (auditoria run-6, reforço).
        model: podeEditarConfigTecnica(authUser)
          ? (input.model ?? "anthropic/claude-sonnet-5")
          : `${configTecnicaDaPlataforma().provider}/${configTecnicaDaPlataforma().model}`,
        system_prompt: input.system_prompt,
        is_active: true,
        is_default: false,
        created_by: authUser.id,
      })
      .select(AGENT_COLUMNS)
      .single();

    if (error || !data) {
      return fail("internal_error", "Erro ao criar agente.", 500, { requestId });
    }
    return ok(ocultarConfigTecnica(data as Record<string, unknown>, podeEditarConfigTecnica(authUser)), {
      status: 201,
      requestId,
    });
  }
}
