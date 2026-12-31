/**
 * O TURNO QUE FALA COM O CLIENTE FINAL SÓ ENXERGA E SÓ MEXE NO QUE É DELE.
 *
 * As ferramentas do catálogo servem quatro chamadores: a pessoa pela tela, a
 * integração por token, o operador interno (que não conversa com ninguém) e o
 * agente que responde no WhatsApp. Só no último os argumentos são escritos por um
 * modelo que está lendo o texto de um estranho — e ali filtrar por organização não
 * basta: "qual o telefone da Maria?" devolvia o cadastro de outro cliente da mesma
 * empresa (auditoria run-11, AG-1).
 *
 * A régua mora na PONTE (`lib/ai/runtime/tools.ts`), antes de qualquer handler, e é
 * uma tabela por ferramenta. Ferramenta sem linha aqui não entra no turno: a nova
 * nasce fechada, e `tests/unit/turno-com-cliente-so-ve-o-dele.test.ts` cobra a linha.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type RegraDoTurno =
  /** Não lê nem escreve nada de cliente nenhum. */
  | "livre"
  /** O handler já se prende sozinho ao contato do turno. */
  | "no_handler"
  /** Alcança outros clientes por natureza: não existe neste turno. */
  | "fora"
  /** `contact_id` é sempre o do turno (ausente, o servidor preenche). */
  | "contato"
  /** `lead_id` tem de ser um negócio do contato do turno. */
  | "negocio"
  /** Aceita `lead_id` ou `contact_id`: os dois têm de ser do contato do turno. */
  | "negocio_ou_contato"
  /** `conversation_id` tem de ser uma conversa do contato do turno. */
  | "conversa"
  /** `case_id` de uma conversa do contato do turno. */
  | "caso"
  /** `followup_id` do contato do turno. */
  | "retorno"
  /** `contrato_id` de um negócio do contato do turno. */
  | "contrato"
  /** `target_kind` + `target_id`: contato, conversa ou negócio do turno. */
  | "etiqueta";

export const REGRA_DO_TURNO_COM_CLIENTE: Readonly<Record<string, RegraDoTurno>> = {
  // Agenda: marcar recebe `contact_id`; listar, remarcar, cancelar e confirmar já
  // conferem `turnContactId` no próprio handler.
  crm_list_event_types: "livre",
  crm_find_free_slots: "livre",
  crm_list_appointments: "no_handler",
  crm_book_appointment: "contato",
  crm_find_and_book_appointment: "contato",
  crm_reschedule_appointment: "no_handler",
  crm_cancel_appointment: "no_handler",
  crm_confirm_appointment: "no_handler",
  crm_set_appointment_outcome: "no_handler",

  crm_search_contacts: "fora",
  crm_get_contact: "contato",
  crm_propose_contact_field: "contato",
  crm_list_conversations: "no_handler",
  crm_get_conversation: "conversa",
  crm_get_conversation_history: "conversa",
  crm_send_whatsapp_message: "conversa",
  crm_start_conversation_and_send: "fora",
  crm_create_conversation_draft: "conversa",

  crm_list_leads: "no_handler",
  crm_get_lead: "negocio",
  crm_list_pipelines: "livre",
  crm_get_pipeline_forecast: "fora",
  crm_create_lead: "contato",
  crm_update_lead: "negocio",
  crm_move_lead_stage: "negocio",
  crm_retomar_lead: "negocio",

  crm_list_contact_orders: "contato",
  crm_search_products: "livre",
  crm_draft_proposal: "negocio",
  crm_preparar_proposta: "livre",
  crm_list_privacy_requests: "fora",

  crm_schedule_followup: "negocio_ou_contato",
  crm_enroll_followup_flow: "contato",
  crm_cancel_followup: "retorno",
  crm_list_followups: "negocio_ou_contato",
  crm_list_at_risk_leads: "fora",
  crm_close_demand: "negocio",
  crm_propose_reactivation: "negocio",

  crm_list_available_attendants: "livre",
  crm_list_human_cases: "fora",
  crm_get_human_case: "caso",
  crm_add_case_note: "caso",
  crm_close_human_case: "caso",
  crm_resume_ai_attendance: "conversa",
  crm_get_queue_status: "livre",
  crm_assign_conversation: "conversa",
  crm_set_conversation_sector: "conversa",
  crm_manage_tags: "etiqueta",
  crm_request_human_handoff: "conversa",

  crm_search_knowledge: "livre",
  crm_list_knowledge_sources: "livre",
  crm_list_improvement_proposals: "fora",
  crm_get_org_memory: "livre",
  // Nasce como sugestão, e só uma pessoa a põe em vigor.
  crm_save_org_memory: "livre",

  crm_list_stages: "livre",
  crm_create_stage: "fora",
  crm_update_stage: "fora",
  crm_archive_stage: "fora",
  crm_list_tags: "livre",
  crm_list_message_templates: "livre",
  crm_render_message_template: "negocio_ou_contato",
  // Os avisos recebidos e as execuções trazem os dados de quem os disparou.
  crm_list_webhook_sources: "fora",
  crm_list_webhook_source_events: "fora",
  crm_create_webhook_source: "fora",
  crm_set_webhook_source_active: "fora",
  crm_list_automation_rules: "livre",
  crm_list_automation_runs: "fora",
  crm_set_automation_rule_active: "fora",
  crm_list_team_members: "livre",

  crm_get_honorarios_contrato: "negocio",
  crm_list_honorarios_parcelas: "contrato",

  // O banco externo não conhece os contatos daqui, então não há a que prender. Quem
  // conecta o banco escolhe o que o usuário dele enxerga.
  crm_describe_external_data: "livre",
  crm_query_external_data: "livre",
};

/** A ferramenta existe no turno que fala com o cliente? Sem linha na tabela, não. */
export function existeNoTurnoComCliente(ferramenta: string): boolean {
  return (REGRA_DO_TURNO_COM_CLIENTE[ferramenta] ?? "fora") !== "fora";
}

export interface RecusaDoTurno {
  permitido: false;
  motivo: "outro_cliente" | "indisponivel" | "sem_cliente";
  mensagem: string;
}

const recusa = (motivo: RecusaDoTurno["motivo"], mensagem: string): RecusaDoTurno => ({
  permitido: false,
  motivo,
  mensagem,
});

const SO_DESTE_CLIENTE =
  "Nesta conversa você só pode consultar e alterar o que é do cliente que está falando com você. " +
  "Não procure nem informe dados de outras pessoas; se for preciso, passe para alguém da equipe.";

/** De quem é a linha: `null` = não existe, ou não tem contato. Lança se o banco falhar. */
type DonoDaLinha = (tabela: string, coluna: string, id: string) => Promise<string | null>;

/**
 * Confere (e completa) os argumentos. `null` = pode seguir; recusa = texto para o
 * modelo ler e continuar a conversa, nunca exceção.
 */
export async function prenderAoClienteDoTurno(
  supabase: SupabaseClient,
  organizationId: string,
  contatoId: string | null,
  ferramenta: string,
  args: Record<string, unknown>,
): Promise<RecusaDoTurno | null> {
  const regra = REGRA_DO_TURNO_COM_CLIENTE[ferramenta] ?? "fora";
  if (regra === "livre") return null;
  if (regra === "fora") return recusa("outro_cliente", SO_DESTE_CLIENTE);
  if (!contatoId) {
    return recusa("sem_cliente", "Não há um cliente identificado nesta conversa. Siga sem esta ação.");
  }
  if (regra === "no_handler") return null;

  const coluna: DonoDaLinha = async (tabela, nome, id) => {
    const { data, error } = await supabase
      .from(tabela)
      .select(nome)
      .eq("organization_id", organizationId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return ((data as Record<string, unknown> | null)?.[nome] as string | null | undefined) ?? null;
  };
  const texto = (campo: string): string | null =>
    typeof args[campo] === "string" && args[campo] !== "" ? (args[campo] as string) : null;

  const contatoEhDele = (): RecusaDoTurno | null => {
    const pedido = texto("contact_id");
    if (pedido !== null && pedido !== contatoId) {
      return recusa(
        "outro_cliente",
        `${SO_DESTE_CLIENTE} O contact_id deste atendimento é ${contatoId}: use este. Se o pedido é ` +
          "para outra pessoa (um filho, por exemplo), registre no contato desta conversa e escreva o " +
          "nome dela no título ou na anotação.",
      );
    }
    args.contact_id = contatoId;
    return null;
  };
  const linhaEhDele = async (dono: Promise<string | null>): Promise<RecusaDoTurno | null> =>
    (await dono) === contatoId ? null : recusa("outro_cliente", SO_DESTE_CLIENTE);
  const negocioEhDele = (id: string | null) =>
    linhaEhDele(id === null ? Promise.resolve(null) : coluna("crm_leads", "contact_id", id));
  const conversaEhDele = (id: string | null) =>
    linhaEhDele(id === null ? Promise.resolve(null) : coluna("conversations", "contact_id", id));

  try {
    switch (regra) {
      case "contato":
        return contatoEhDele();
      case "negocio": {
        // `crm_update_lead` aceita trocar o contato do negócio: só pelo mesmo.
        const pedido = texto("contact_id");
        if (pedido !== null && pedido !== contatoId) return contatoEhDele();
        return await negocioEhDele(texto("lead_id"));
      }
      case "negocio_ou_contato": {
        const lead = texto("lead_id");
        if (lead !== null) {
          const r = await negocioEhDele(lead);
          if (r) return r;
        }
        return contatoEhDele();
      }
      case "conversa":
        return await conversaEhDele(texto("conversation_id"));
      case "caso": {
        const caso = texto("case_id");
        return await conversaEhDele(caso && (await coluna("agent_cases", "conversation_id", caso)));
      }
      case "retorno": {
        const id = texto("followup_id");
        return await linhaEhDele(id ? coluna("cron_jobs", "contact_id", id) : Promise.resolve(null));
      }
      case "contrato": {
        const id = texto("contrato_id");
        return await negocioEhDele(id && (await coluna("honorarios_contratos", "lead_id", id)));
      }
      case "etiqueta": {
        const alvo = texto("target_id");
        if (args.target_kind === "contact") return await linhaEhDele(Promise.resolve(alvo));
        if (args.target_kind === "conversation") return await conversaEhDele(alvo);
        return await negocioEhDele(alvo);
      }
    }
  } catch {
    // Sem conseguir conferir de quem é, não age. É texto, e o turno continua.
    return recusa("indisponivel", "Não consegui conferir agora. Siga a conversa sem esta ação.");
  }
}
