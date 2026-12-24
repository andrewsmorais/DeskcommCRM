import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/channels/official/cadastro-facil — se o botão "Conectar com a
 *      Meta" está disponível nesta instalação, e o que o navegador precisa para
 *      abrir a janela da Meta (ID do app, ID da configuração, versão). Tudo
 *      público; nenhum segredo sai daqui.
 * POST /api/v1/channels/official/cadastro-facil — recebe o código de uso único
 *      e os IDs que a janela da Meta devolveu, troca o código por token NO
 *      SERVIDOR, registra o número na nuvem e grava o canal pelo mesmo caminho
 *      da conexão manual (`lib/channels/meta/conectar-canal-oficial.ts`).
 *
 * A organização vem da sessão. Os IDs do corpo não são confiados: a validação
 * pergunta à Meta, com o token novo, se o número pertence àquela conta.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import {
  configuracaoDoCadastroFacil,
  registrarNumeroNaNuvem,
  trocarCodigoPorToken,
} from "@/lib/channels/meta/cadastro-facil";
import { verificarExtra } from "@/lib/billing/extras";
import { conectarCanalOficial } from "@/lib/channels/meta/conectar-canal-oficial";
import { traduzir } from "@/lib/i18n/dicionario";
import { basePublicaDoWebhookMeta } from "@/lib/webhooks/url-publica";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const entradaSchema = z.object({
  code: z.string().trim().min(10).max(2048),
  waba_id: z
    .string()
    .trim()
    .regex(/^\d{5,30}$/),
  phone_number_id: z
    .string()
    .trim()
    .regex(/^\d{5,30}$/),
});

export async function GET(): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "channels_official" });
  if (!authz.ok) return authz.response;
  const config = await configuracaoDoCadastroFacil();
  if (!config) return ok({ disponivel: false }, { requestId });
  // Sem o extra, o botão vira o aviso de contratar: a janela da Meta não abre
  // para uma conexão que o servidor recusaria no fim.
  const extra = await verificarExtra(authz.org.orgId, "api_oficial");
  if (!extra.ok) return ok({ disponivel: true, contratado: false }, { requestId });
  return ok(
    {
      disponivel: true,
      contratado: true,
      app_id: config.appId,
      config_id: config.configId,
      versao: config.versao,
    },
    { requestId },
  );
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "channels_official" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = entradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(
      "invalid_request",
      t("A Meta não devolveu os dados da conta. Tente de novo."),
      422,
      {
        requestId,
      },
    );
  }

  const config = await configuracaoDoCadastroFacil();
  if (!config) {
    return fail(
      "invalid_request",
      t("O cadastro fácil da Meta não está configurado nesta instalação."),
      422,
      { requestId },
    );
  }

  const troca = await trocarCodigoPorToken(config, parsed.data.code);
  if (!troca.ok) {
    return fail(
      "invalid_request",
      `${t("A Meta recusou a autorização. Tente conectar de novo.")} (${troca.motivo})`,
      422,
      { requestId },
    );
  }

  const resultado = await conectarCanalOficial({
    organizationId: authz.org.orgId,
    userId: authz.user.id,
    requestId,
    idioma: authz.user.idioma,
    basePublica: basePublicaDoWebhookMeta(req),
    phoneNumberId: parsed.data.phone_number_id,
    wabaId: parsed.data.waba_id,
    token: troca.token,
  });
  if (!resultado.ok) {
    return fail(resultado.code, resultado.message, resultado.status, { requestId });
  }

  // DEPOIS de gravar: a gravação valida, com o token novo, que o número
  // pertence à conta. Registrar antes seria agir sobre um par ainda não conferido.
  const registrado = await registrarNumeroNaNuvem({
    phoneNumberId: parsed.data.phone_number_id,
    token: troca.token,
    versao: config.versao,
    requestId,
  });

  void audit({
    action: "channel.official_embedded_signup",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: null,
    requestId,
    metadata: {
      waba_id: parsed.data.waba_id,
      phone_number_id: parsed.data.phone_number_id,
      numero_registrado_agora: registrado,
    },
  });

  return ok(resultado.data, { requestId });
}
