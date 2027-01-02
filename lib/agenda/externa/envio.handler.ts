/** Liga o envio à plataforma do cliente aos eventos da Agenda. A regra mora em `enviar.ts`. */
import type { EventHandler, HandlerResult } from "@/lib/event-log/dispatcher";
import { createAdminClient } from "@/lib/supabase/admin";

import { enviarCompromisso } from "./enviar";

export const AGENDA_EXTERNA_HANDLER_KEY = "agenda-externa-envio.v1";

export const agendaExternaHandler: EventHandler = {
  key: AGENDA_EXTERNA_HANDLER_KEY,
  events: ["appointment.created", "appointment.rescheduled", "appointment.cancelled"],
  async handle(row): Promise<HandlerResult> {
    const consumer_key = AGENDA_EXTERNA_HANDLER_KEY;
    try {
      if (!row.entity_id) return { consumer_key, status: "skipped", detail: "sem_compromisso" };
      const r = await enviarCompromisso(createAdminClient(), row.organization_id, row.entity_id);
      return { consumer_key, status: Object.keys(r).length ? "ok" : "skipped", detail: JSON.stringify(r) };
    } catch (err) {
      return { consumer_key, status: "error", detail: err instanceof Error ? err.message : String(err) };
    }
  },
};
