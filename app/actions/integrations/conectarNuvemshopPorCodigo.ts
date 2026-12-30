"use server";

/**
 * Liga a loja Nuvemshop pelo CÓDIGO que o lojista gera no painel dele
 * (Aplicativos › Aplicativos sob medida). Não depende de cadastro de parceiro nem
 * de variável de ambiente.
 *
 * O código é a prova de que a loja é de quem está ligando: `GET /{id}/store` só
 * responde com ele. Mesmo assim vale "uma loja, uma organização" (ver
 * `lib/nuvemshop/integracao-da-loja.ts`). O código nunca volta para a tela nem
 * vai para o log.
 */
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { audit } from "@/lib/audit";
import { loadAuthUser, mfaEmDivida, resolveActiveOrg } from "@/lib/auth/server";
import { supportWriteError } from "@/lib/impersonate/support";
import { NuvemshopApiClient, NuvemshopApiError } from "@/lib/nuvemshop/api-client";
import { acharIdDaLoja } from "@/lib/nuvemshop/id-da-loja";
import { integracaoDaLoja } from "@/lib/nuvemshop/integracao-da-loja";
import { MODO_CODIGO } from "@/lib/nuvemshop/pedidos-por-leitura";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

const entradaSchema = z.object({
  loja: z.string().trim().min(1).max(300),
  codigo: z
    .string()
    .trim()
    .min(10)
    .max(500)
    .regex(/^[\x21-\x7e]+$/),
});

export type ErroAoConectar =
  | "auth_required"
  | "no_active_org"
  | "forbidden"
  | "mfa_required"
  | "dados_invalidos"
  | "muitas_tentativas"
  | "loja_nao_encontrada"
  | "codigo_recusado"
  | "sem_permissao_de_pedidos"
  | "loja_fora_do_ar"
  | "store_already_linked"
  | "erro_ao_guardar";

export async function conectarNuvemshopPorCodigo(
  entrada: unknown,
): Promise<{ ok: true } | { ok: false; error: ErroAoConectar }> {
  const user = await loadAuthUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (supportWriteError(user.support)) return { ok: false, error: "forbidden" };
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) return { ok: false, error: "no_active_org" };
  if (activeOrg.role !== "admin" && !user.is_platform_admin) {
    return { ok: false, error: "forbidden" };
  }
  if (await mfaEmDivida()) return { ok: false, error: "mfa_required" };

  const lido = entradaSchema.safeParse(entrada);
  if (!lido.success) return { ok: false, error: "dados_invalidos" };
  const { loja, codigo } = lido.data;
  // Cada tentativa faz o servidor abrir um endereço digitado por quem chama.
  if (!(await checkRateLimit(`nuvemshop_codigo:${activeOrg.orgId}`, 10, 600)).allowed) {
    return { ok: false, error: "muitas_tentativas" };
  }

  const storeId = await acharIdDaLoja(loja);
  if (!storeId) return { ok: false, error: "loja_nao_encontrada" };

  const api = new NuvemshopApiClient({ storeId, accessToken: codigo });
  try {
    const dados = await api.getStore();
    if (String(dados?.id) !== storeId) return { ok: false, error: "codigo_recusado" };
  } catch (err) {
    const status = err instanceof NuvemshopApiError ? err.status : 0;
    // 4xx: o código não é desta loja. O resto é a Nuvemshop fora do ar.
    return {
      ok: false,
      error: status >= 400 && status < 500 && status !== 429 ? "codigo_recusado" : "loja_fora_do_ar",
    };
  }
  try {
    await api.list("/orders?per_page=1");
  } catch (err) {
    const status = err instanceof NuvemshopApiError ? err.status : 0;
    return {
      ok: false,
      error: status === 401 || status === 403 ? "sem_permissao_de_pedidos" : "loja_fora_do_ar",
    };
  }

  const admin = createAdminClient();
  const dona = await integracaoDaLoja(admin, storeId);
  if (dona.tipo === "erro") return { ok: false, error: "erro_ao_guardar" };
  if (
    dona.tipo === "ambigua" ||
    (dona.tipo === "achada" && dona.integracao.organization_id !== activeOrg.orgId)
  ) {
    return { ok: false, error: "store_already_linked" };
  }

  // A mesma loja de volta mantém a fonte (funil escolhido) e o ponto dos carrinhos.
  const { data: antes, error: erroDaLeitura } = await admin
    .from("tenant_integrations")
    .select("store_metadata")
    .eq("organization_id", activeOrg.orgId)
    .eq("provider", "nuvemshop")
    .maybeSingle();
  if (erroDaLeitura) return { ok: false, error: "erro_ao_guardar" };
  const guardado = (antes?.store_metadata ?? {}) as Record<string, unknown>;
  const mesma = String(guardado.store_id ?? "") === storeId ? guardado : {};

  const codigoCifrado = await encryptWebhookSecret(admin, codigo);
  // Coluna obrigatória que nada confere neste modo (não há aviso a receber).
  const semUso = await encryptWebhookSecret(admin, randomBytes(32).toString("hex"));
  if (!codigoCifrado || !semUso) return { ok: false, error: "erro_ao_guardar" };

  const agora = new Date().toISOString();
  const { data: linha, error } = await admin
    .from("tenant_integrations")
    .upsert(
      {
        organization_id: activeOrg.orgId,
        provider: "nuvemshop",
        oauth_access_token_encrypted: codigoCifrado,
        scopes: [],
        status: "healthy",
        status_reason: null,
        store_metadata: {
          ...mesma,
          store_id: storeId,
          modo: MODO_CODIGO,
          conectada_em: agora,
          pedidos_desde: agora,
          pedidos_vistos: [],
        },
        webhook_path_token: randomBytes(24).toString("hex"),
        webhook_secret_encrypted: semUso,
        webhook_subscriptions: {},
        last_sync_at: agora,
      },
      { onConflict: "organization_id,provider" },
    )
    .select("id")
    .single();
  if (error || !linha) return { ok: false, error: "erro_ao_guardar" };

  await audit({
    action: "nuvemshop.connected",
    organizationId: activeOrg.orgId,
    actorUserId: user.id,
    resourceType: "tenant_integration",
    resourceId: linha.id,
    metadata: { store_id: storeId, modo: MODO_CODIGO },
  });
  revalidatePath("/app/integrations/nuvemshop");
  return { ok: true };
}
