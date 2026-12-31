/**
 * GET/POST /api/v1/cron/redes-renovar-acesso — renova o acesso das contas de Instagram
 * (vale 60 dias) e TikTok (vale 1 dia) antes de vencer. Audita SÓ quando renovou ou falhou.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { renovarAcessos } from "@/lib/channels/diretas/conta";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  try {
    const r = await renovarAcessos(createAdminClient());
    if (r.renovadas > 0 || r.falhas > 0)
      void audit({
        action: "channel.social_token_run",
        organizationId: null,
        bypassedRls: true,
        metadata: { ...r },
        requestId,
      });
    return ok(r, { requestId });
  } catch (err) {
    logger.error("[redes-renovar-acesso] rodada falhou", {
      requestId,
      error: err instanceof Error ? err.message : String(err),
    });
    return fail("internal_error", "Failed to renew accounts.", 500, { requestId });
  }
}

export const GET = handle;
export const POST = handle;
