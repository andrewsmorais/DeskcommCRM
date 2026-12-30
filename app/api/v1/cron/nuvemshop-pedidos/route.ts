/**
 * GET/POST /api/v1/cron/nuvemshop-pedidos — lê os pedidos das lojas Nuvemshop
 * ligadas pelo código (regra em `lib/nuvemshop/pedidos-por-leitura.ts`). Loja
 * ligada pelo aplicativo de parceiro não entra: ela manda o próprio aviso.
 *
 * Auth: mesmo contrato dos demais crons. Audita SÓ quando entregou ou falhou.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { autorizaCron } from "@/lib/auth/cron-auth";
import { logger } from "@/lib/logger";
import { lojasConectadas } from "@/lib/nuvemshop/captacao";
import { lerPedidosDaLoja, MODO_CODIGO } from "@/lib/nuvemshop/pedidos-por-leitura";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  if (!autorizaCron(req)) {
    return fail("forbidden", "Cron secret missing or invalid.", 403, { requestId });
  }
  const admin = createAdminClient();
  const resultado = { lojas: 0, entregues: 0, ignorados: 0, falhas: 0 };
  try {
    // Todas as organizações, de propósito: rodada da instalação.
    for (const loja of await lojasConectadas(admin)) {
      if (loja.storeMetadata.modo !== MODO_CODIGO) continue;
      resultado.lojas++;
      try {
        const r = await lerPedidosDaLoja(admin, loja, Date.now());
        resultado.entregues += r.entregues;
        resultado.ignorados += r.ignorados;
        resultado.falhas += r.falhas;
      } catch (err) {
        resultado.falhas++;
        logger.error("[nuvemshop-pedidos] loja falhou", {
          organization_id: loja.organizationId,
          error: err instanceof Error ? err.message : String(err),
          requestId,
        });
      }
    }
  } catch (err) {
    logger.error("[nuvemshop-pedidos] varredura falhou", {
      error: err instanceof Error ? err.message : String(err),
      requestId,
    });
    return fail("internal_error", "Failed to read orders.", 500, { requestId });
  }
  if (resultado.entregues > 0 || resultado.falhas > 0) {
    void audit({
      action: "nuvemshop.orders_run",
      organizationId: null,
      bypassedRls: true,
      metadata: { ...resultado },
      requestId,
    });
  }
  return ok(resultado, { requestId });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
