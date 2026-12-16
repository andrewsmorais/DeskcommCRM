/**
 * POST /api/v1/webhooks/pagamentos/[token] — o aviso do BANCO DO CLIENTE de que
 * uma cobrança criada pelo agente foi paga, venceu ou foi estornada (0589).
 *
 * Quem é a organização: o token do caminho acha a conexão (fonte confiável —
 * nunca o corpo). Quem prova que o aviso é do banco depende do banco:
 *   · Asaas: o cabeçalho `asaas-access-token`, igual ao token que o CRM cadastrou
 *     na conta do cliente ao conectar (`cadastrarAviso`), em tempo constante;
 *   · Mercado Pago e InfinitePay: o aviso deles não traz assinatura que dê para
 *     conferir aqui, então o corpo NUNCA vale sozinho — o adaptador pergunta ao
 *     banco, com a chave da própria organização, o que aconteceu de fato
 *     (`confirmarAviso`). Pagamento a menor não quita a cobrança.
 *
 * Qual cobrança: o id do checkout que o aviso traz, ou a nossa referência
 * externa — sempre DENTRO da organização da conexão. A mudança de estado é
 * idempotente (`aplicarEstado` põe o estado anterior no `where`): o banco entrega
 * "pelo menos uma vez", e o mesmo aviso repetido não faz nada a partir do segundo.
 *
 * Responde 200 a todo aviso autêntico, inclusive o que não casa com cobrança
 * nenhuma (pagamento avulso da conta do cliente, que não é nosso): um erro
 * faria o banco reenviar e, depois de várias falhas, pausar a fila inteira.
 */
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { logger } from "@/lib/logger";
import { lerAviso } from "@/lib/pagamentos/asaas";
import { aplicarEstado, COLUNAS_DA_COBRANCA, type LinhaDaCobranca } from "@/lib/pagamentos/cobrancas";
import {
  conexaoPeloToken,
  credencialDaConexao,
  LeituraDaConexaoFalhou,
  tokenDoAviso,
  type ConexaoDePagamento,
} from "@/lib/pagamentos/conexao";
import { ErroDoBanco } from "@/lib/pagamentos/erro";
import * as infinitepay from "@/lib/pagamentos/infinitepay";
import * as mercadopago from "@/lib/pagamentos/mercadopago";
import type { EstadoDaCobranca } from "@/lib/pagamentos/tipos";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LIMITE_POR_MINUTO = 120;
const TAMANHO_MAXIMO = 256 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ token: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const { token } = await ctx.params;

  const rl = await checkRateLimit(`webhook_pagamento:${token.slice(0, 64)}`, LIMITE_POR_MINUTO, 60);
  if (!rl.allowed) {
    return fail("rate_limited", "Too many requests.", 429, {
      requestId,
      headers: { "Retry-After": "60" },
    });
  }

  const admin = createAdminClient();
  let conexao;
  try {
    conexao = await conexaoPeloToken(admin, token);
  } catch (err) {
    if (err instanceof LeituraDaConexaoFalhou) {
      return fail("unavailable", "temporarily_unavailable", 503, {
        requestId,
        headers: { "Retry-After": "30" },
      });
    }
    throw err;
  }
  if (!conexao) return fail("not_found", "unknown webhook token", 404, { requestId });

  const indisponivel = (motivo: string) =>
    fail("unavailable", motivo, 503, { requestId, headers: { "Retry-After": "60" } });

  if (conexao.provedor === "asaas") {
    const esperado = await tokenDoAviso(admin, conexao);
    // Sem conseguir decifrar não há como conferir: recusa com 503 (o banco tenta
    // de novo), nunca aceita — "não sei conferir" não é "não há segredo".
    if (!esperado) return indisponivel("signature_check_unavailable");
    const recebido = req.headers.get("asaas-access-token");
    if (!recebido || !iguais(recebido.trim(), esperado)) {
      logger.warn("[webhooks.pagamentos] aviso com token inválido", {
        organizationId: conexao.organizationId,
        requestId,
      });
      return fail("unauthorized", "invalid webhook token", 401, { requestId });
    }
  }

  const bruto = await req.text();
  if (bruto.length > TAMANHO_MAXIMO) return fail("payload_too_large", "payload too large", 413, { requestId });
  let payload: Record<string, unknown> = {};
  if (bruto.trim()) {
    let lido: unknown;
    try {
      lido = JSON.parse(bruto);
    } catch {
      return fail("validation_failed", "invalid json", 400, { requestId });
    }
    if (!lido || typeof lido !== "object" || Array.isArray(lido)) {
      return fail("validation_failed", "invalid payload", 400, { requestId });
    }
    payload = lido as Record<string, unknown>;
  } else if (conexao.provedor === "asaas") {
    return fail("validation_failed", "invalid payload", 400, { requestId });
  }

  const aviso = await traduzirAviso(admin, conexao, payload, req.nextUrl.searchParams);
  if (aviso === "indisponivel") return indisponivel("temporarily_unavailable");
  if (!aviso.novoEstado || (!aviso.idNoBanco && !aviso.referencia)) {
    return ok({ recebido: true, aplicado: false }, { requestId });
  }

  let consulta = admin
    .from("payment_charges")
    .select(COLUNAS_DA_COBRANCA)
    .eq("organization_id", conexao.organizationId)
    .eq("provider", conexao.provedor);
  if (aviso.idNoBanco) consulta = consulta.eq("provider_checkout_id", aviso.idNoBanco);
  else if (aviso.referencia && UUID.test(aviso.referencia)) consulta = consulta.eq("id", aviso.referencia);
  else return ok({ recebido: true, aplicado: false }, { requestId });

  const { data, error } = await consulta.limit(1).maybeSingle();
  if (error) {
    return fail("unavailable", "temporarily_unavailable", 503, {
      requestId,
      headers: { "Retry-After": "30" },
    });
  }
  if (!data) return ok({ recebido: true, aplicado: false }, { requestId });
  const cobranca = data as LinhaDaCobranca;

  // Pago a MENOR não quita: o banco disse quanto entrou, e é menos que o cobrado.
  if (
    aviso.novoEstado === "paid" &&
    aviso.valorPagoCents !== null &&
    aviso.valorPagoCents < Number(cobranca.amount_cents)
  ) {
    logger.warn("[webhooks.pagamentos] pagamento a menor ignorado", {
      organizationId: conexao.organizationId,
      chargeId: cobranca.id,
      requestId,
    });
    return ok({ recebido: true, aplicado: false }, { requestId });
  }

  const aplicado = await aplicarEstado(admin, cobranca, aviso.novoEstado, {
    origem: "aviso",
    idDoPagamento: aviso.idDoPagamento,
  });
  return ok({ recebido: true, aplicado }, { requestId });
}

type AvisoTraduzido = {
  novoEstado: EstadoDaCobranca | null;
  idNoBanco: string | null;
  referencia: string | null;
  idDoPagamento: string | null;
  valorPagoCents: number | null;
};

/**
 * O aviso na nossa língua. Asaas: o corpo, já autenticado pelo cabeçalho. Os
 * outros: a resposta do banco à pergunta que o adaptador faz com a chave da
 * organização. "indisponivel" = não deu para conferir agora (o banco reenvia).
 */
async function traduzirAviso(
  admin: ReturnType<typeof createAdminClient>,
  conexao: ConexaoDePagamento,
  payload: Record<string, unknown>,
  query: URLSearchParams,
): Promise<AvisoTraduzido | "indisponivel"> {
  if (conexao.provedor === "asaas") {
    const a = lerAviso(payload);
    return {
      novoEstado: a.novoEstado,
      idNoBanco: a.idNoBanco,
      referencia: a.referencia,
      idDoPagamento: a.idDoPagamento,
      valorPagoCents: null,
    };
  }
  const cred = await credencialDaConexao(admin, conexao);
  if (!cred) return "indisponivel";
  try {
    const c =
      conexao.provedor === "mercadopago"
        ? await mercadopago.confirmarAviso(cred, payload, query)
        : await infinitepay.confirmarAviso(cred, payload);
    return { ...c, idNoBanco: null };
  } catch (err) {
    if (err instanceof ErroDoBanco) return "indisponivel";
    throw err;
  }
}
