/** A cada 5 minutos: lê as agendas de fora ligadas e manda o que ficou para trás. */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { enviarPendentes } from "@/lib/agenda/externa/enviar";
import { sincronizarVencidas } from "@/lib/agenda/externa/sincronizar";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  const admin = createAdminClient();
  try {
    const leitura = await sincronizarVencidas(admin, { validadeMs: 4 * 60_000, limite: 50 });
    const envio = await enviarPendentes(admin);
    // Ler e não achar novidade não é mutação; mandar algo para fora é.
    if (envio.enviados > 0 || envio.falhas > 0) {
      await audit({
        action: "agenda.outra_plataforma_sincronizada",
        resourceType: "agenda_externa_vinculos",
        requestId,
        metadata: { ...envio },
      });
    }
    return ok({ leitura, envio }, { requestId });
  } catch (e) {
    logger.error("[agenda-externa] rodada falhou", { requestId, error: e instanceof Error ? e.message : String(e) });
    return fail("internal_error", "Falha ao sincronizar as agendas de fora.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
