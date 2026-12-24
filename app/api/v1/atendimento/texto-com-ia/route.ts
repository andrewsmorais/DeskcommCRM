/**
 * "Montar meu atendimento" com IA.
 *
 * GET  → se a IA está disponível e quantas gerações restam nas últimas 24 horas.
 * POST → { pacote_id, descricao } → { instrucoes, sobre, restantes }. Não grava
 *        agente nenhum: devolve o texto para o cliente revisar na tela.
 *
 * Organização e papel vêm da sessão (`requireRole("admin")`, o mesmo de criar
 * agente), nunca do corpo. A IA é a da plataforma; o cliente não vê provedor,
 * modelo nem chave, e as mensagens de erro não os nomeiam.
 */
import { randomUUID } from "node:crypto";
import { generateText } from "ai";

import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { configTecnicaDaPlataforma } from "@/lib/ai/agents/config-tecnica";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { buildModel, chaveDePlataforma } from "@/lib/ai/runtime/agent";
import { PACOTES_POR_NEGOCIO } from "@/lib/atendimento/pacotes";
import {
  LIMITE_DE_GERACOES_POR_DIA,
  TETO_DE_SAIDA_TOKENS,
  comporInstrucoes,
  criarRegistroDoTexto,
  limparResposta,
  montarPedido,
  pedidoDeTextoSchema,
} from "@/lib/atendimento/texto-com-ia";
import { ErroDaReservaDeCota } from "@/lib/billing/reserva";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Rajada: no máximo 3 pedidos por pessoa por minuto (o teto do dia é a reserva). */
const TETO_POR_MINUTO = 3;
const PRAZO_DA_IA_MS = 30_000;

function cerebroDaPlataforma() {
  const { provider, model } = configTecnicaDaPlataforma();
  const apiKey = chaveDePlataforma(provider);
  return apiKey ? { provider, model, apiKey } : null;
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "atendimento" });
  if (!authz.ok) return authz.response;
  const disponivel = Boolean(cerebroDaPlataforma());
  let restantes = 0;
  if (disponivel) {
    const usadas = await criarRegistroDoTexto(createAdminClient())
      .usadasNasUltimas24h(authz.org.orgId)
      .catch(() => LIMITE_DE_GERACOES_POR_DIA);
    restantes = Math.max(0, LIMITE_DE_GERACOES_POR_DIA - usadas);
  }
  return ok({ disponivel, restantes, limite: LIMITE_DE_GERACOES_POR_DIA }, { requestId });
}

export async function POST(request: Request): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "atendimento" });
  if (!authz.ok) return authz.response;
  const { user, org } = authz;
  const t = (texto: string) => traduzir(texto, user.idioma);

  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return fail("validation_failed", t("Corpo inválido."), 400, { requestId });
  }
  const parsed = pedidoDeTextoSchema.safeParse(corpo);
  if (!parsed.success) {
    return fail(
      "validation_failed",
      t("Escreva entre 20 e 1500 caracteres sobre o seu negócio."),
      400,
      { requestId, details: parsed.error.flatten() },
    );
  }
  const pacote = PACOTES_POR_NEGOCIO.find((p) => p.id === parsed.data.pacote_id)!;

  const cerebro = cerebroDaPlataforma();
  if (!cerebro) {
    return fail("ia_indisponivel", t("A criação com IA não está disponível agora."), 503, {
      requestId,
    });
  }

  const rajada = await checkRateLimit(`montar-ia:${user.id}`, TETO_POR_MINUTO, 60);
  if (!rajada.allowed) {
    return fail("rate_limited", t("Muitos pedidos seguidos. Tente de novo em um minuto."), 429, {
      requestId,
      headers: {
        "Retry-After": "60",
        "X-RateLimit-Limit": String(rajada.limit),
        "X-RateLimit-Remaining": "0",
      },
    });
  }

  // A vaga do dia é tomada ANTES da chamada paga; falha aqui recusa sem chamar a IA.
  const registro = criarRegistroDoTexto(createAdminClient());
  let reserva: { usadas: number } | null;
  try {
    reserva = await registro.reservar({
      organizationId: org.orgId,
      userId: user.id,
      pacoteId: pacote.id,
      requestId,
      tamanhoDaDescricao: parsed.data.descricao.length,
    });
  } catch (err) {
    if (err instanceof ErroDaReservaDeCota && err.status === 409) {
      return fail(
        "rate_limited",
        t("Outro pedido da sua empresa está em andamento. Tente de novo em instantes."),
        429,
        {
          requestId,
          headers: { "Retry-After": "2" },
        },
      );
    }
    logger.warn("[montar-ia] vaga não registrada — recusado sem chamar a IA", {
      organization_id: org.orgId,
      error: err instanceof Error ? err.message : String(err),
    });
    return fail(
      "ia_indisponivel",
      t("Não deu para registrar o pedido agora. Tente de novo em instantes."),
      503,
      {
        requestId,
      },
    );
  }
  if (!reserva) {
    return fail(
      "limite_diario",
      t(
        "Você já usou as criações com IA de hoje. Amanhã tem mais; enquanto isso, o texto pronto do seu ramo continua disponível.",
      ),
      429,
      {
        requestId,
        headers: {
          "Retry-After": "3600",
          "X-RateLimit-Limit": String(LIMITE_DE_GERACOES_POR_DIA),
          "X-RateLimit-Remaining": "0",
        },
      },
    );
  }
  const restantes = Math.max(0, LIMITE_DE_GERACOES_POR_DIA - reserva.usadas);

  let sobre = "";
  try {
    const { system, prompt } = montarPedido(pacote, parsed.data.descricao);
    const r = await generateText({
      model: buildModel(cerebro.provider, cerebro.apiKey, cerebro.model),
      system,
      prompt,
      maxOutputTokens: TETO_DE_SAIDA_TOKENS,
      abortSignal: AbortSignal.timeout(PRAZO_DA_IA_MS),
    });
    sobre = limparResposta(r.text);
  } catch (err) {
    logger.warn("[montar-ia] a IA falhou", {
      organization_id: org.orgId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  if (!sobre) {
    return fail(
      "ia_falhou",
      t(
        "A IA não conseguiu escrever o texto desta vez. Tente de novo ou use o texto pronto do seu ramo.",
      ),
      502,
      { requestId, details: { restantes } },
    );
  }

  return ok({ sobre, instrucoes: comporInstrucoes(pacote, sobre), restantes }, { requestId });
}
