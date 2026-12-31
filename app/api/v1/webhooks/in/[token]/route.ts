/**
 * POST /api/v1/webhooks/in/[token] — captação pública de leads.
 *
 * Mesmo padrão do webhook WAHA per-tenant: path_token resolve o tenant
 * (fonte confiável — nunca o body), loga em webhook_events_log e NÃO executa
 * ação síncrona além de criar o lead (motor de regras consome lead.created
 * via event_log). Aceita JSON e form-urlencoded na mesma URL.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLeadHandler } from "@/app/api/v1/leads/_handler";
import { emitLeadActivity } from "@/lib/leads/activity-emitter";
import {
  classificarLeadInicial,
  type ResultadoClassificacaoInicial,
} from "@/lib/leads/classificacao-inicial";
import type { CreateLeadInput } from "@/lib/schemas";
import {
  cabecalhosParaOArquivo,
  mapInboundPayload,
  verifyInboundSignature,
  type FieldMap,
} from "@/lib/webhooks/inbound";
import { encontrarContatoPorTelefoneComNome } from "@/lib/channels/contato-por-telefone";
import {
  buildContactConsentGrant,
  buildContactConsentDenial,
  isRespondiPayload,
  mapRespondiPayload,
  respondiLeadTitle,
  type RespondiMapped,
} from "@/lib/webhooks/respondi";
import {
  isRdStationPayload,
  mapRdStationPayload,
  type RdStationMapped,
} from "@/lib/webhooks/rdstation";
import { origemDaPagina, registrarCaptacao } from "@/lib/webhooks/captacao";
import { ipDoClienteParaInet } from "@/lib/http/ip-do-cliente";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";
import { ApiError } from "@/lib/api/types";
import { autorizarContatoParaIA } from "@/lib/ai/elegibilidade/autorizacao";
import { kickLocalPipeline } from "@/lib/dev/kick-local-pipeline";
import { verificarRecursoDoPlano } from "@/lib/billing/acesso";
import {
  avisoDaPlataformaAutentico,
  etapaDoEvento,
  mapearAvisoDeVenda,
  type AvisoDeVenda,
} from "@/lib/webhooks/plataformas-de-venda";
import {
  avisoDaLojaAutentico,
  detectarLoja,
  ehPingDaWooCommerce,
  mapearAvisoDaLoja,
} from "@/lib/webhooks/lojas";
import { atualizarNegocioDaVenda, etapasDoFunil } from "@/lib/webhooks/negocio-da-venda";
import { compraDosCampos, encerrarRecuperacaoDeQuemPagou, negocioJaPago } from "@/lib/vendas/compra-paga";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteCtx {
  params: Promise<{ token: string }>;
}

const RATE_LIMIT_PER_MIN = 60;

// ponytail: mirrors the default phone aliases in lib/webhooks/inbound.ts —
// duplicated (not exported there) only so the route can flag a phone-looking
// field that failed normalizePhoneBR, for observability. Keep in sync if that
// list changes.
const PHONE_ALIASES_FOR_LOGGING = [
  "phone",
  "telefone",
  "whatsapp",
  "celular",
  "phone_number",
  "tel",
];

function findRawPhoneIfUnnormalized(
  payload: Record<string, unknown>,
  fieldMap: FieldMap,
): string | null {
  const aliases = [...(fieldMap.phone ?? []), ...PHONE_ALIASES_FOR_LOGGING];
  const lowered = new Map(Object.keys(payload).map((k) => [k.toLowerCase(), k]));
  for (const alias of aliases) {
    const key = lowered.get(alias.toLowerCase());
    if (key !== undefined) {
      const v = payload[key];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
  }
  return null;
}

/**
 * Uma leitura do banco falhou num ponto em que "não achei" e "não consegui
 * ler" levariam a desfechos diferentes. Vira 503 com Retry-After: a loja tenta
 * de novo, em vez de receber um 200 que ela nunca reenvia.
 */
class LeituraIndisponivel extends Error {
  constructor() {
    super("leitura_indisponivel");
  }
}

export async function POST(req: NextRequest, ctx: RouteCtx): Promise<NextResponse> {
  try {
    return await receber(req, ctx);
  } catch (e) {
    if (e instanceof LeituraIndisponivel) {
      return fail("unavailable", "capture_temporarily_unavailable", 503, {
        headers: { "Retry-After": "30" },
      });
    }
    throw e;
  }
}

async function receber(req: NextRequest, ctx: RouteCtx): Promise<NextResponse> {
  const requestId = randomUUID();
  const { token } = await ctx.params;
  if (!token || token.length < 8) {
    return fail("not_found", "unknown webhook token", 404, { requestId });
  }

  const rl = await checkRateLimit(`webhook_in:${token}`, RATE_LIMIT_PER_MIN, 60);
  if (!rl.allowed) {
    return fail("rate_limited", "Too many requests.", 429, {
      requestId,
      headers: { "Retry-After": "60" },
    });
  }

  const admin = createAdminClient();
  const { data: source, error: srcErr } = await admin
    .from("webhook_sources")
    .select(
      "id, name, organization_id, secret_encrypted, default_pipeline_id, default_stage_id, field_map, redirect_to, is_active",
    )
    .eq("path_token", token)
    .maybeSingle();
  if (srcErr) return fail("internal_error", srcErr.message, 500, { requestId });
  if (!source || !source.is_active) {
    return fail("not_found", "unknown webhook token", 404, { requestId });
  }

  const rawBody = await req.text();
  const contentType = req.headers.get("content-type") ?? "";
  const isForm = contentType.includes("application/x-www-form-urlencoded");
  let payload: Record<string, unknown>;
  if (isForm) {
    payload = Object.fromEntries(new URLSearchParams(rawBody));
  } else {
    try {
      payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
    } catch {
      return fail("invalid_request", "invalid_json", 400, { requestId });
    }
  }

  // A FORMA do envio é lida UMA vez, aqui, e é a MESMA que decide o plano e
  // que grava o lead (auditoria de 21/11/2026). Antes o plano era decidido por
  // uma conta e o lead montado por outra: um RD Station com `?plataforma=` na
  // URL passava como aviso de loja e era gravado pelo mapeador do RD Station.
  //
  // Respondi manda `{ form: {...}, respondent: { answers: {...} } }` e o RD
  // Station `{ leads: [ {...} ] }` — níveis aninhados que o mapeador genérico
  // descarta por desenho (ele só lê chave de topo). Respondi tem precedência:
  // um payload nunca é dos dois.
  const plataformaNaUrl = req.nextUrl.searchParams.get("plataforma");
  const respondiMapped: RespondiMapped | null = isRespondiPayload(payload)
    ? mapRespondiPayload(payload)
    : null;
  const rdStationMapped: RdStationMapped | null =
    respondiMapped === null && isRdStationPayload(payload) ? mapRdStationPayload(payload) : null;
  // Kiwify / Cakto: comprador aninhado e um EVENTO de venda. O mesmo pedido é
  // um negócio só, que anda de etapa a cada aviso (lib/webhooks/plataformas-de-venda.ts).
  // As lojas (Shopify, WooCommerce, Yampi, CartPanda) e o formato ChatAI vêm
  // antes: o cabeçalho delas é o que separa uma da outra (lib/webhooks/lojas.ts).
  const vendaMapped: AvisoDeVenda | null =
    respondiMapped === null && rdStationMapped === null
      ? (mapearAvisoDaLoja(payload, req.headers, plataformaNaUrl) ?? mapearAvisoDeVenda(payload))
      : null;

  // O PLANO decide pelo que o aviso É (decisão do dono, 20/11/2026): aviso de
  // loja ou de plataforma de venda vale em todos os planos (`lojas`);
  // formulário, Zapier e o resto da Captação são do Impulso (`webhooks`).
  // Antes de qualquer gravação: recusado aqui, nada fica no banco.
  //
  // `?plataforma=cartpanda` é um parâmetro que qualquer um escreve na URL: sozinho,
  // ele não prova que o envio é de uma loja. Só conta como aviso de loja quando
  // traz um evento de venda reconhecido. Os outros sinais (cabeçalho da
  // Shopify/WooCommerce, envelope da Yampi, estrutura da Kiwify/Cakto/Hotmart)
  // seguem valendo mesmo sem evento — essas lojas mandam avisos sem evento de
  // verdade (checkout concluído, rascunho), e recusá-los faria a loja desligar
  // o webhook. Formulário HTML (urlencoded) nunca é aviso de loja.
  //
  // Resíduo aceito pelo dono: quem controla o envio (Zapier, n8n) ainda pode pôr
  // um evento reconhecido no corpo. O formato ChatAI existe justamente para isso.
  const soPeloParametroDaUrl =
    vendaMapped !== null &&
    vendaMapped.plataforma === "cartpanda" &&
    detectarLoja(payload, req.headers, null) === null &&
    mapearAvisoDeVenda(payload) === null;
  const ehAvisoDeVenda =
    !isForm && vendaMapped !== null && (vendaMapped.evento !== null || !soPeloParametroDaUrl);
  if (!ehPingDaWooCommerce(payload)) {
    const acessoDoPlano = await verificarRecursoDoPlano(
      source.organization_id,
      ehAvisoDeVenda ? "lojas" : "webhooks",
    );
    if (!acessoDoPlano.ok) {
      // A CartPanda manda aviso de status que não é venda (enviado, entregue).
      // Sem evento, ele não vale como aviso de loja — mas responder 403 a uma
      // loja de verdade a faz desligar o webhook, e os avisos de venda que
      // viriam depois se perdem. 200 sem gravar nada: nada é captado, e a loja
      // segue mandando (revisão independente, 29/11/2026).
      if (soPeloParametroDaUrl && !ehAvisoDeVenda && !isForm && acessoDoPlano.code === "billing_feature") {
        return ok({ accepted: false, reason: "store_notice_without_sale_event" }, { requestId });
      }
      return fail(
        acessoDoPlano.code,
        !ehAvisoDeVenda && acessoDoPlano.code === "billing_feature"
          ? "No seu plano, a Captação recebe os avisos de lojas e plataformas de venda (Shopify, Yampi, WooCommerce, CartPanda, Wix, Kiwify, Hotmart, Cakto, Kirvano). Formulários, Zapier e outros sistemas são do plano Impulso."
          : acessoDoPlano.message,
        acessoDoPlano.status,
        { requestId },
      );
    }
  }

  // A WooCommerce manda `webhook_id=123` ao SALVAR o webhook, para conferir o
  // endereço. Não é pedido: responde 200 e não grava nada (senão a tela da
  // loja mostra erro e a captação registra uma recusa sem sentido).
  if (ehPingDaWooCommerce(payload)) {
    return ok({ ok: true, ping: true }, { requestId });
  }

  // A ORIGEM, lida uma vez e usada em todos os desfechos abaixo — inclusive nos
  // que recusam. Quem publicou um formulário que não está entrando precisa ver
  // que a batida CHEGOU e por que morreu; sem isto o registro só existe quando
  // deu certo, que é exatamente quando ninguém precisa dele.
  const origemDaCaptacao = {
    remoteIp: ipDoClienteParaInet(req.headers),
    userAgent: req.headers.get("user-agent"),
    origin: origemDaPagina(req.headers),
    requestId,
  };
  const fonteDaCaptacao = {
    organizationId: source.organization_id as string,
    webhookSourceId: source.id as string,
    sourceName: (source.name as string) ?? "Fonte sem nome",
  };

  const sigHeader = req.headers.get("x-chatai-signature");
  // secret cifrado at-rest (migration 0041). Decrypt falhou (chave da GUC
  // ausente/trocada, RPC fora do ar)? FALHA FECHADA (auditoria de 21/11/2026):
  // a fonte TEM segredo, então aceitar sem conferir seria tratar "não consegui
  // ler o segredo" como "não há segredo" — e qualquer um com o endereço passava.
  // 503 com Retry-After: as lojas e a ponte da Nuvemshop reenviam 5xx.
  let sourceSecret: string | null = null;
  if (source.secret_encrypted) {
    sourceSecret = await decryptWebhookSecret(admin, source.secret_encrypted as unknown as string);
    if (sourceSecret === null) {
      await audit({
        action: "webhook.inbound_secret_unavailable",
        organizationId: source.organization_id,
        resourceType: "webhook_source",
        resourceId: source.id,
        requestId,
      });
      await registrarCaptacao(admin, {
        ...fonteDaCaptacao,
        ...origemDaCaptacao,
        outcome: "recusado",
        rejectReason: "segredo_indisponivel",
      });
      return fail("unavailable", "webhook_secret_unavailable", 503, {
        requestId,
        headers: { "Retry-After": "60" },
      });
    }
  }
  // Kiwify, Cakto e Hotmart se provam do jeito delas (segredo no corpo / HMAC na
  // URL / token no cabeçalho),
  // com o MESMO segredo cadastrado na fonte.
  const validSignature = sourceSecret
    ? verifyInboundSignature(rawBody, sigHeader, sourceSecret) ||
      avisoDaPlataformaAutentico(
        rawBody,
        payload,
        req.nextUrl.searchParams.get("signature"),
        sourceSecret,
        req.headers.get("x-hotmart-hottok"),
        req.headers.get("security-token"),
      ) ||
      // Shopify, WooCommerce e Yampi: HMAC-SHA256 em base64 no cabeçalho delas.
      avisoDaLojaAutentico(rawBody, req.headers, sourceSecret)
    : null;
  if (sourceSecret && !validSignature) {
    await audit({
      action: "webhook.inbound_invalid_signature",
      organizationId: source.organization_id,
      resourceType: "webhook_source",
      resourceId: source.id,
      requestId,
    });
    await registrarCaptacao(admin, {
      ...fonteDaCaptacao,
      ...origemDaCaptacao,
      outcome: "recusado",
      rejectReason: "assinatura_invalida",
    });
    return fail("unauthenticated", "invalid_signature", 401, { requestId });
  }

  // O cabeçalho que prova a origem (o hottok da Hotmart é o próprio segredo da
  // fonte) não fica no arquivo, que todo membro lê (lib/webhooks/inbound.ts).
  const headersJson = cabecalhosParaOArquivo(req.headers, sourceSecret);
  await admin.from("webhook_events_log").insert({
    organization_id: source.organization_id,
    provider: "generic",
    webhook_path_token: token,
    http_method: "POST",
    headers: headersJson,
    // O `secret` que a Cakto manda no corpo é o segredo da fonte: não fica no log.
    raw_body:
      typeof payload.secret === "string"
        ? JSON.stringify({ ...payload, secret: "[removido]" })
        : rawBody,
    payload_parsed:
      typeof payload.secret === "string" ? { ...payload, secret: "[removido]" } : payload,
    signature_header: sigHeader ?? null,
    // `null` = a fonte não tem segredo (nada a conferir). Segredo ilegível já
    // saiu acima com 503; daqui para baixo, ou conferiu ou não havia o que conferir.
    valid_signature: validSignature ?? true,
    event_type: "lead_capture.received",
    external_id: null,
    status: "received",
    attempts: 0,
  });

  // Idempotência (spec §5): `external_id` é campo reservado do envio — quem
  // integra via sistema (Zapier/n8n/loja) manda o ID único do disparo e o
  // reenvio automático (retry por timeout) NUNCA duplica o lead. O índice
  // uniq_crm_leads_org_source_external garante a corrida; aqui vai o fast-path.
  // Respondi não manda `external_id` de topo — manda `respondent.respondent_id`
  // aninhado; sem este fallback, um retry do Respondi (timeout, reenvio manual)
  // criaria um segundo lead para a mesma resposta de formulário.
  const externalIdRaw = payload["external_id"];
  const externalId =
    typeof externalIdRaw === "string" && externalIdRaw.trim()
      ? externalIdRaw.trim().slice(0, 255)
      : // O MESMO corte do ramo acima. A assimetria era de uma linha e o desfecho
        // não: `uniq_crm_leads_org_source_external` é btree, e btree recusa chave
        // que não caiba em ~2.704 bytes. Medido em Postgres 17 real, com conteúdo
        // INCOMPRESSÍVEL (o pglz comprime `repeat('a')` e mascara o limite): a
        // partir de ~2.669 bytes o INSERT sai com sqlstate 54000, o handler
        // devolve 500 e NENHUM lead entra.
        //
        // Não é alcançável pelo Respondi real — o `respondent_id` do formulário é
        // uuid de 36 chars, ~60× abaixo do limiar. É higiene de simetria: dois
        // ramos do mesmo `?:` produzindo a mesma coluna com regras diferentes é o
        // tipo de coisa que só aparece quando alguém manda um corpo fabricado.
        (respondiMapped?.externalId?.slice(0, 255) ??
        rdStationMapped?.externalId?.slice(0, 255) ??
        vendaMapped?.externalId?.slice(0, 255) ??
        null);

  const respondWithLead = (leadId: string): NextResponse => {
    if (isForm && source.redirect_to) {
      return NextResponse.redirect(source.redirect_to as string, 303);
    }
    return ok({ lead_id: leadId }, { requestId });
  };

  // Traz o CONTATO junto, e não só o id do lead: a linha de captação precisa do
  // vínculo para a LGPD alcançá-la. O gatilho de anonimização casa por
  // `contact_id` — uma captação `duplicado` gravada sem ele guarda nome,
  // telefone e o formulário inteiro de alguém que pediu anonimização, por 365
  // dias, enquanto o produto afirma que a pessoa foi anonimizada.
  const findLeadByExternalId = async (): Promise<{
    id: string;
    contactId: string | null;
  } | null> => {
    if (!externalId) return null;
    const { data, error } = await admin
      .from("crm_leads")
      .select("id, contact_id")
      .eq("organization_id", source.organization_id)
      .eq("source", "webhook")
      // Só o negócio que ESTA fonte criou (auditoria de 21/11/2026). A chave vem
      // do corpo, que quem envia escolhe: sem este filtro, um envio sem
      // assinatura a outra fonte da mesma empresa reescrevia valor, link e etapa
      // de um negócio criado por uma fonte assinada. Com o filtro, a chave de
      // outra fonte bate no índice único na criação e o envio é recusado.
      .eq("source_metadata->>webhook_source_id", source.id)
      .eq("external_id", externalId)
      .maybeSingle();
    // Erro de leitura NÃO é "não existe": confundir os dois recusava (com 200,
    // que a loja não reenvia) o aviso de um negócio desta própria fonte.
    if (error) throw new LeituraIndisponivel();
    if (!data) return null;
    return { id: data.id as string, contactId: (data.contact_id as string | null) ?? null };
  };

  const fieldMap = (source.field_map ?? {}) as FieldMap;
  // external_id não é dado do lead — sai do payload antes do mapeamento pra
  // não virar custom_field (o log de recebimento acima preserva o original).
  const { external_id: _reservedExternalId, ...payloadForMapping } = payload;
  // O mapeamento vem ANTES da deduplicação (era depois) porque o histórico
  // registra os DADOS também do envio repetido — sem isso, o retry de uma
  // ferramenta apareceria na tela como uma linha sem nome nem telefone, e quem
  // olha não distinguiria "reenvio do mesmo lead" de "formulário vazio".
  // `mapInboundPayload` é puro, então adiantá-lo não muda desfecho nenhum.
  //
  // O `respondiMapped ??` é do PR #326: sem ele o payload aninhado do Respondi
  // volta a cair no mapeador genérico, que é o defeito que aquele PR conserta.
  // O `rdStationMapped ??` é a mesma figura para o envelope `leads[]` do RD
  // Station (achado 2026-09-08). Ordem: Respondi, RD Station, genérico.
  const mapped =
    respondiMapped ??
    rdStationMapped ??
    vendaMapped ??
    mapInboundPayload(externalId ? payloadForMapping : payload, fieldMap);
  if (!mapped.phone) {
    const rawPhone = findRawPhoneIfUnnormalized(payload, fieldMap);
    if (rawPhone) mapped.source_metadata.raw_phone = rawPhone;
  }

  /** O que o formulário trouxe, do jeito que a tela de histórico mostra. */
  const dadosDaCaptacao = {
    capturedName: mapped.name,
    capturedPhone: mapped.phone,
    capturedEmail: mapped.email,
    fields: mapped.custom_fields,
    utm: mapped.source_metadata,
  };

  let deduped = await findLeadByExternalId();

  // A CHAVE JÁ É DE OUTRA FONTE? (revisões independentes, 29/11/2026.) Com a
  // busca presa à fonte, o negócio de outra fonte não é achado, a criação bate
  // no índice único e a rota respondia 500 — e loja que recebe 5xx reenvia para
  // sempre. Agora o aviso é recusado com 200 e fica visível no histórico da
  // fonte. NUNCA herda aqui: herdar pela rota pública entregava o negócio de
  // uma fonte apagada a qualquer fonte da empresa que mandasse a chave
  // primeiro, até um formulário sem segredo. Quem herda é a ponte da Nuvemshop,
  // que conhece a fonte antiga (`fonteDaLoja`). Leitura que falha não decide:
  // 503, e a loja tenta de novo.
  let chaveDeOutraFonte = false;
  if (!deduped && externalId) {
    const { data: alheio, error: erroDoAlheio } = await admin
      .from("crm_leads")
      .select("id, source_metadata")
      .eq("organization_id", source.organization_id)
      .eq("source", "webhook")
      .eq("external_id", externalId)
      .maybeSingle();
    if (erroDoAlheio) throw new LeituraIndisponivel();
    if (alheio) {
      const procedencia = (alheio.source_metadata ?? {}) as Record<string, unknown>;
      // É desta fonte e a busca presa não achou? Só pode ser leitura instável.
      if (procedencia.webhook_source_id === source.id) throw new LeituraIndisponivel();
      chaveDeOutraFonte = true;
    }
  }
  if (chaveDeOutraFonte) {
    await registrarCaptacao(admin, {
      ...fonteDaCaptacao,
      ...origemDaCaptacao,
      ...dadosDaCaptacao,
      outcome: "recusado",
      rejectReason: "negocio_de_outra_fonte",
    });
    return ok({ accepted: false, reason: "not_applied" }, { requestId });
  }

  // A compra herda o negócio do carrinho abandonado da mesma pessoa e produto:
  // a chave do negócio passa a ser a do pedido, e daqui em diante é ele que anda.
  if (!deduped && vendaMapped?.chaveDoCarrinho && externalId) {
    const { data: carrinho } = await admin
      .from("crm_leads")
      .select("id, contact_id")
      .eq("organization_id", source.organization_id)
      .eq("source", "webhook")
      .eq("source_metadata->>webhook_source_id", source.id)
      .eq("external_id", vendaMapped.chaveDoCarrinho)
      .maybeSingle();
    if (carrinho) {
      await admin
        .from("crm_leads")
        .update({ external_id: externalId })
        .eq("organization_id", source.organization_id)
        .eq("source_metadata->>webhook_source_id", source.id)
        .eq("id", carrinho.id);
      deduped = {
        id: carrinho.id as string,
        contactId: (carrinho.contact_id as string | null) ?? null,
      };
    }
  }

  // CARRINHO NOVO DEPOIS DE UMA COMPRA SEM NÚMERO DE PEDIDO (revisão
  // independente, 29/11/2026). No formato do Wix sem `id_do_pedido` a compra
  // herda a chave do carrinho (`<loja>:carrinho:<pessoa>:<produto>`), e o
  // negócio GANHO fica com ela. Um carrinho abandonado novo da mesma pessoa e
  // produto caía nele — e, com a guarda do negócio ganho, sumia sem negócio nem
  // recuperação. Agora o negócio ganho sai da chave do carrinho e o carrinho
  // novo vira um negócio novo. Só para chave de CARRINHO: pedido com número é
  // um pedido só, e aviso atrasado dele não abre negócio.
  if (
    deduped &&
    vendaMapped &&
    externalId?.includes(":carrinho:") &&
    // Só um CARRINHO NOVO abre negócio novo. Aviso atrasado da mesma compra
    // (Pix vencido depois de pagar no cartão, "aguardando pagamento") não pode
    // abrir negócio para cobrar quem já pagou.
    vendaMapped.evento === "carrinho_abandonado"
  ) {
    const { data: estado } = await admin
      .from("crm_leads")
      .select("status, custom_fields")
      .eq("organization_id", source.organization_id)
      .eq("id", deduped.id)
      .maybeSingle();
    const lido = (estado ?? {}) as Parameters<typeof negocioJaPago>[0];
    if (negocioJaPago(lido)) {
      const { error: erroDaTroca } = await admin
        .from("crm_leads")
        .update({ external_id: `${externalId.slice(0, 255 - 43)}:ganho:${deduped.id}` })
        .eq("organization_id", source.organization_id)
        .eq("source_metadata->>webhook_source_id", source.id)
        .eq("id", deduped.id)
        .eq("status", lido.status ?? "won");
      if (!erroDaTroca) deduped = null;
    }
  }

  // Aviso novo de um pedido que já tem negócio: o negócio anda de etapa
  // (e a automação de "lead mudou de etapa" manda o chatbot).
  const aplicarNoNegocio = async (
    venda: AvisoDeVenda,
    negocio: { id: string; contactId: string | null },
  ): Promise<NextResponse> => {
    await pararCobrancaDeQuemPagou(venda, negocio.contactId, negocio.id);
    const { movido, falhou } = await atualizarNegocioDaVenda(
      admin,
      { organizationId: source.organization_id, webhookSourceId: source.id, requestId },
      negocio.id,
      venda,
      await etapasDoFunil(
        admin,
        source.organization_id,
        source.default_pipeline_id as string | null,
      ),
    );
    // Não aplicou por motivo passageiro (leitura, corrida). Que a loja reenvie.
    if (falhou) throw new LeituraIndisponivel();
    await registrarCaptacao(admin, {
      ...fonteDaCaptacao,
      ...origemDaCaptacao,
      ...dadosDaCaptacao,
      leadId: negocio.id,
      contactId: negocio.contactId,
      outcome: "duplicado",
    });
    void audit({
      action: "webhook.lead_received",
      organizationId: source.organization_id,
      resourceType: "crm_lead",
      resourceId: negocio.id,
      requestId,
      metadata: {
        webhook_source_id: source.id,
        plataforma: venda.plataforma,
        evento: venda.evento,
        movido,
      },
    });
    return respondWithLead(negocio.id);
  };

  /**
   * Compra aprovada: os lembretes de carrinho e de Pix desta mesma compra param,
   * inclusive os de OUTRO pedido da pessoa (`lib/vendas/compra-paga.ts`). Falha
   * aqui não segura a venda: o motor confere de novo antes de cada lembrete.
   */
  const pararCobrancaDeQuemPagou = async (
    venda: AvisoDeVenda,
    contatoDaCompra: string | null | undefined,
    negocioId?: string,
  ): Promise<void> => {
    if (venda.evento !== "compra_aprovada" || !contatoDaCompra) return;
    try {
      await encerrarRecuperacaoDeQuemPagou(admin, {
        organizationId: source.organization_id,
        contactId: contatoDaCompra,
        compra: compraDosCampos(venda.custom_fields),
        ...(negocioId ? { negocioId } : {}),
      });
    } catch (err) {
      logger.warn("[webhooks.inbound] lembretes da compra paga não encerrados", {
        organizationId: source.organization_id,
        contactId: contatoDaCompra,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  if (deduped && vendaMapped) return aplicarNoNegocio(vendaMapped, deduped);

  if (deduped) {
    // Mesmo envio repetido: 200 com o lead existente, nada é recriado — a
    // ferramenta que reenviou recebe sucesso e para de tentar.
    await registrarCaptacao(admin, {
      ...fonteDaCaptacao,
      ...origemDaCaptacao,
      ...dadosDaCaptacao,
      leadId: deduped.id,
      contactId: deduped.contactId,
      outcome: "duplicado",
    });
    return respondWithLead(deduped.id);
  }

  if (!mapped.name && !mapped.phone && !mapped.email) {
    // O desfecho mais importante de registrar: quem colou o endereço num
    // formulário com nomes de campo que não reconhecemos recebe 400 e, até
    // aqui, NENHUM rastro na tela. A pessoa só sabia que "não chegou nada" —
    // sem saber que a batida chegou, nem com que campos.
    await registrarCaptacao(admin, {
      ...fonteDaCaptacao,
      ...origemDaCaptacao,
      // O payload CRU, e não `mapped.custom_fields`: o que quem depura precisa
      // ver é exatamente com que nomes os campos chegaram.
      fields: payload,
      outcome: "recusado",
      rejectReason: "sem_campo_mapeavel",
    });
    return fail("invalid_request", "Nenhum campo mapeável (nome/telefone/email).", 400, {
      requestId,
    });
  }

  // Contato: upsert por telefone (se houver) — reusa a coluna E.164 canônica.
  // is_merged_into null: contato mesclado não deve ser reaproveitado (o índice
  // único uniq_contacts_org_phone só cobre a linha ativa por telefone).
  /**
   * O que ESTE envio afirma sobre consentimento — ou nada, que é o caso mais
   * importante de acertar.
   *
   * `detectedVia: "not_found"` significa que o formulário **não tem a pergunta**
   * de autorização. O mapeador devolve `granted: false` ali (leitura defensiva
   * correta: silêncio nunca vira concessão), mas isso não é a pessoa dizendo
   * "não" — é ninguém tendo perguntado. Carimbar recusa nesse caso bloquearia
   * a automação de todo formulário do Respondi que não faz a pergunta, que é
   * exatamente o erro que este PR existe para não cometer, um nível acima.
   *
   * `null` = este envio não afirma nada, e a coluna fica como está (no default,
   * ou no que um envio anterior gravou).
   */
  const consentDoEnvio = (() => {
    if (!respondiMapped) return null;
    if (respondiMapped.consent.detectedVia === "not_found") return null;
    const formId = respondiMapped.custom_fields.respondi_form_id ?? null;
    return respondiMapped.consent.granted
      ? buildContactConsentGrant(formId)
      : buildContactConsentDenial(formId);
  })();

  let contactId: string | undefined;
  // Nome do contato JÁ EXISTENTE que este envio casou (não o que acabou de
  // criar — um contato novo nunca conflita com ele mesmo). `undefined` =
  // ninguém existia antes; alimenta a checagem de conflito de identidade da
  // classificação inicial (lib/leads/classificacao-inicial.ts).
  let existingContactName: string | null | undefined;
  // Nasceu neste request? O INSERT já grava o consentimento com a forma certa;
  // a reconciliação abaixo existe só para quem JÁ era contato.
  let contatoNasceuAqui = false;
  if (mapped.phone) {
    /** O que os dois caminhos (telefone e e-mail) devolvem — um tipo só. */
    type ContatoAchado = { data: { id: string; name: string | null } | null };

    // ⚠️ QUAL GRAFIA VENCE é decidido por `escolherContatoCanonico`, e não pelo
    // banco. Isto era `.in(variantes).limit(1)` SEM `order by`: com as duas
    // grafias do mesmo celular ainda vivas — estado que a migration `0198`
    // admite ao chamar o próprio passo 3 de "piso de segurança para o unique" —
    // o Postgres devolvia qualquer uma das duas. A resposta do cliente entrava
    // no cadastro errado, o follow-up não a reconhecia, e a mesma pergunta saía
    // de novo.
    const selectActiveByPhone = async (): Promise<ContatoAchado> => ({
      data: await encontrarContatoPorTelefoneComNome(admin, source.organization_id, mapped.phone!),
    });

    // uniq_contacts_org_email (baseline.sql) é um SEGUNDO índice único parcial,
    // independente de uniq_contacts_org_phone — um INSERT pode colidir nele
    // mesmo com telefone inédito (mesma pessoa manda e-mail repetido, telefone
    // novo). email_normalized é coluna GERADA (`lower(trim(email))`), então a
    // comparação replica exatamente essa normalização — não `email` bruto.
    const selectActiveByEmail = (): PromiseLike<ContatoAchado> | null => {
      if (!mapped.email) return null;
      return admin
        .from("contacts")
        .select("id, name")
        .eq("organization_id", source.organization_id)
        .eq("email_normalized", mapped.email.trim().toLowerCase())
        .is("is_merged_into", null)
        .maybeSingle();
    };

    const { data: existing } = await selectActiveByPhone();
    if (existing) {
      contactId = existing.id as string;
      existingContactName = existing.name as string | null;
    } else {
      const { data: created, error: insertErr } = await admin
        .from("contacts")
        .insert({
          organization_id: source.organization_id,
          name: mapped.name ?? mapped.phone,
          phone_number: mapped.phone,
          email: mapped.email,
          source: "webhook",
          source_metadata: { ...mapped.source_metadata, webhook_source_id: source.id },
          // Consentimento explícito só quando o Respondi confirmou concessão —
          // recusa NUNCA vira concessão por omissão. E a recusa agora é
          // GRAVADA, não omitida: o DEFAULT da coluna já é `granted_at: null`,
          // então omitir deixava "nunca perguntamos" e "disse não" com a mesma
          // forma no banco, e quem lê para decidir envio não tinha como separar
          // os dois (ver buildContactConsentDenial).
          ...(consentDoEnvio ? { consent: consentDoEnvio } : {}),
        })
        .select("id")
        .maybeSingle();
      if (insertErr) {
        if (insertErr.code === "23505") {
          // Corrida OU duplicidade real: outro contato já existe com o mesmo
          // TELEFONE (corrida clássica: dois POSTs concorrentes) ou com o
          // mesmo E-MAIL (telefone inédito, e-mail repetido — o caso que
          // órfãava o lead antes desta linha, achado em 2026-08-25 rodando os
          // testes do fix do Respondi). Telefone primeiro — é o identificador
          // mais confiável do produto; e-mail só como fallback, e só quando o
          // payload realmente trouxe um.
          const { data: winnerByPhone } = await selectActiveByPhone();
          if (winnerByPhone) {
            contactId = winnerByPhone.id as string;
            existingContactName = winnerByPhone.name as string | null;
          } else {
            const byEmail = selectActiveByEmail();
            const { data: winnerByEmail } = byEmail ? await byEmail : { data: null };
            contactId = (winnerByEmail?.id as string | undefined) ?? undefined;
            existingContactName = (winnerByEmail?.name as string | null | undefined) ?? undefined;
          }
        } else {
          logger.error("[webhooks.inbound] contact insert failed", {
            webhookSourceId: source.id,
            organizationId: source.organization_id,
            errorCode: insertErr.code,
            errorMessage: insertErr.message,
          });
        }
      } else {
        contactId = (created?.id as string | undefined) ?? undefined;
        contatoNasceuAqui = contactId !== undefined;
      }
    }
  }

  /**
   * O contato que JÁ EXISTIA também recebe a resposta DESTE envio.
   *
   * O bloco acima só grava consentimento no INSERT. Quem já era contato — a
   * segunda submissão da mesma pessoa, o lead que veio antes por outro canal —
   * ficava com a resposta anterior, ou com nenhuma. Vale nos dois sentidos, e
   * o pior é o segundo: quem CONCEDEU num envio e RECUSOU no seguinte
   * continuaria marcado como tendo concedido.
   *
   * Escreve o objeto inteiro (as 3 finalidades), como o INSERT: a coluna é um
   * mapa de finalidades e este webhook só capta `marketing`; `transactional` e
   * `profiling` seguem null como o default. Só para envio do Respondi — um
   * webhook genérico não pergunta consentimento e não tem o que afirmar.
   *
   * Falha aqui não derruba a captação: o contato já está resolvido e o lead
   * ainda vai entrar. Perder o carimbo é ruim; perder a captação é pior. Fica
   * no log, como as demais bordas desta rota.
   */
  if (consentDoEnvio && contactId && !contatoNasceuAqui) {
    const { error: eConsent } = await admin
      .from("contacts")
      .update({ consent: consentDoEnvio })
      .eq("id", contactId)
      .eq("organization_id", source.organization_id);
    if (eConsent) {
      logger.error("[webhooks.inbound] consent write failed", {
        webhookSourceId: source.id,
        organizationId: source.organization_id,
        contactId,
        error: eConsent.message,
      });
    }
  }

  // Classificação inicial (só Respondi por ora — os motivos de
  // desqualificação/revisão e o campo de orçamento são específicos do form
  // "Imobiliárias e Incorporadoras"; um webhook genérico não tem
  // `custom_fields.viable_investment_range` nem `consent` estruturado do
  // mesmo jeito). Escreve em `custom_fields` do PRÓPRIO lead sendo criado —
  // não dispara automação nenhuma, não manda mensagem: é dado, não ação.
  // "revisao_humana" (conflito de identidade, spam, incoerência de
  // investimento) também não bloqueia nada — quem controla envio é
  // guarda-do-contato.ts, que não lê classificação nenhuma.
  let classificacaoInicial: ResultadoClassificacaoInicial | null = null;
  if (respondiMapped) {
    classificacaoInicial = classificarLeadInicial({
      customFields: respondiMapped.custom_fields,
      phoneNormalizado: mapped.phone,
      consentGranted: respondiMapped.consent.granted,
      consentPerguntado: respondiMapped.consent.detectedVia !== "not_found",
      contatoExistente: existingContactName !== undefined ? { name: existingContactName } : null,
      nomeDoEnvio: mapped.name,
    });
    mapped.custom_fields.classificacao_inicial_status = classificacaoInicial.status;
    if (classificacaoInicial.status === "desqualificado") {
      mapped.custom_fields.classificacao_inicial_motivo = classificacaoInicial.motivo;
    } else if (classificacaoInicial.status === "revisao_humana") {
      mapped.custom_fields.classificacao_inicial_motivo = classificacaoInicial.motivo;
    } else {
      mapped.custom_fields.classificacao_inicial_classe = classificacaoInicial.classe;
      if (classificacaoInicial.percentual !== null) {
        mapped.custom_fields.classificacao_inicial_percentual = String(
          Math.round(classificacaoInicial.percentual),
        );
      }
    }
  }

  const leadInput: CreateLeadInput & {
    custom_fields?: Record<string, unknown>;
    source_metadata?: Record<string, unknown>;
    external_id?: string;
  } = {
    pipeline_id: source.default_pipeline_id,
    // Pedido novo da Kiwify/Cakto nasce na etapa do evento ("Pago",
    // "Carrinho abandonado"), quando o funil tem uma etapa com esse nome.
    stage_id: vendaMapped
      ? (etapaDoEvento(
          vendaMapped.evento,
          await etapasDoFunil(
            admin,
            source.organization_id,
            source.default_pipeline_id as string | null,
          ),
        ) ?? source.default_stage_id)
      : source.default_stage_id,
    title: respondiMapped
      ? respondiLeadTitle(respondiMapped)
      : vendaMapped?.custom_fields.produto
        ? `${mapped.name ?? mapped.phone ?? mapped.email ?? "Comprador"} · ${vendaMapped.custom_fields.produto}`
        : (mapped.name ?? mapped.phone ?? mapped.email ?? "Lead sem nome"),
    ...(vendaMapped?.valorEmCentavos != null ? { value_cents: vendaMapped.valorEmCentavos } : {}),
    contact_id: contactId,
    tags: [],
    source: "webhook",
    custom_fields: mapped.custom_fields,
    source_metadata: { ...mapped.source_metadata, webhook_source_id: source.id },
    ...(externalId ? { external_id: externalId } : {}),
  };

  // ANTES de criar: há um follow-up vivo por contato, e o lembrete de Pix ainda
  // aberto impediria a mensagem de "pagamento confirmado" de entrar.
  if (vendaMapped) await pararCobrancaDeQuemPagou(vendaMapped, contactId);

  let lead: Record<string, unknown>;
  try {
    lead = await createLeadHandler(
      admin,
      {
        organization_id: source.organization_id,
        actor: { type: "webhook_source", id: source.id },
        requestId,
      },
      leadInput,
    );
  } catch (err) {
    if (err instanceof ApiError) {
      // Corrida do retry: dois POSTs simultâneos com o mesmo external_id
      // passam ambos pelo fast-path; o índice único derruba o segundo INSERT
      // (23505) — re-seleciona o vencedor e responde idempotente.
      if (externalId && err.message?.includes("uniq_crm_leads_org_source_external")) {
        const vencedor = await findLeadByExternalId();
        // Aviso de venda que perdeu a corrida da CRIAÇÃO ainda tem o que dizer:
        // "pedido criado" e "pagamento" chegam juntos, e o evento do segundo
        // (a compra aprovada) sumia aqui com 200 (run-11, F5).
        if (vencedor && vendaMapped) {
          return aplicarNoNegocio(vendaMapped, {
            id: vencedor.id,
            contactId: vencedor.contactId ?? contactId ?? null,
          });
        }
        if (vencedor) {
          await registrarCaptacao(admin, {
            ...fonteDaCaptacao,
            ...origemDaCaptacao,
            ...dadosDaCaptacao,
            leadId: vencedor.id,
            // O contato desta requisição quando existe (foi resolvido acima);
            // o do lead vencedor como plano B — o que importa é a linha ter
            // vínculo, para o gatilho de anonimização alcançá-la.
            contactId: contactId ?? vencedor.contactId,
            outcome: "duplicado",
          });
          return respondWithLead(vencedor.id);
        }
        // A chave é de outra fonte (corrida com a criação dela): nunca 500, que a
        // loja reenvia para sempre — recusa visível, com 200.
        await registrarCaptacao(admin, {
          ...fonteDaCaptacao,
          ...origemDaCaptacao,
          ...dadosDaCaptacao,
          contactId: contactId ?? null,
          outcome: "recusado",
          rejectReason: "negocio_de_outra_fonte",
        });
        return ok({ accepted: false, reason: "not_applied" }, { requestId });
      }
      await registrarCaptacao(admin, {
        ...fonteDaCaptacao,
        ...origemDaCaptacao,
        ...dadosDaCaptacao,
        contactId: contactId ?? null,
        outcome: "recusado",
        rejectReason: "erro_ao_criar_lead",
      });
      return fail(err.code, err.message ?? "erro", err.status, { requestId });
    }
    throw err;
  }

  // VENDA QUE JÁ NASCE GANHA. O gatilho do banco só emite `lead.won` quando o
  // status MUDA; a compra aprovada direta (cartão, sem carrinho antes) nasce na
  // etapa de ganho e ficava sem a regra "negócio ganho" e sem o aviso da venda
  // ao anúncio (run-11, F1). Mesma forma do gatilho: entidade `lead`.
  if (vendaMapped && lead.status === "won") {
    const { error: erroDoGanho } = await admin.rpc("emit_event", {
      p_event_type: "lead.won",
      p_entity_kind: "lead",
      p_entity_id: String(lead.id),
      p_payload: { lead_id: lead.id, value_cents: lead.value_cents ?? null },
      p_metadata: { request_id: requestId, source: "webhook_de_venda" },
      p_organization_id: source.organization_id,
    });
    if (erroDoGanho) {
      logger.error("[webhooks.inbound] lead.won não emitido", {
        organizationId: source.organization_id,
        leadId: String(lead.id),
        error: erroDoGanho.message,
      });
    }
  }

  await admin
    .from("webhook_sources")
    .update({ last_received_at: new Date().toISOString() })
    .eq("id", source.id);

  await audit({
    action: "webhook.lead_received",
    organizationId: source.organization_id,
    resourceType: "crm_lead",
    resourceId: String(lead.id),
    requestId,
    metadata: { webhook_source_id: source.id },
  });

  // Recusa de consentimento é sinal, não ausência de sinal (mesma regra da
  // timeline pra veto/handoff): registrada aqui pra quem olha o dossiê saber
  // POR QUE nenhuma automação de 1º toque disparou pra este lead — nunca pra
  // autorizar contato, só pra deixar a recusa visível.
  if (respondiMapped && !respondiMapped.consent.granted) {
    const atividade = await emitLeadActivity(admin, {
      organizationId: source.organization_id,
      leadId: String(lead.id),
      contactId: contactId ?? null,
      type: "consent_declined",
      sourceModule: "webhook",
      sourceId: source.id,
      actor: { type: "webhook_source", id: source.id },
      reason: "Respondente não concedeu consentimento de contato no formulário Respondi.",
      payload: {
        webhook_source_id: source.id,
        detected_via: respondiMapped.consent.detectedVia,
        raw_answer: respondiMapped.consent.rawAnswer,
      },
    });
    if (!atividade.ok) {
      logger.error("[webhooks.inbound] consent_declined activity failed", {
        webhookSourceId: source.id,
        organizationId: source.organization_id,
        leadId: String(lead.id),
        error: atividade.error,
      });
    }
  }

  // Classificação inicial: desqualificação e pedido de revisão humana também
  // são sinal, não ausência de sinal — mesmo raciocínio de consent_declined
  // acima. "classificado" com uma classe (A/B/C/D/nao_avaliado) NÃO gera
  // atividade própria: o valor já fica visível em custom_fields, e uma
  // classificação normal não é um evento que precisa de linha na timeline.
  if (classificacaoInicial && classificacaoInicial.status !== "classificado") {
    const tipo =
      classificacaoInicial.status === "desqualificado" ? "lead_disqualified" : "lead_needs_review";
    const atividadeClassificacao = await emitLeadActivity(admin, {
      organizationId: source.organization_id,
      leadId: String(lead.id),
      contactId: contactId ?? null,
      type: tipo,
      sourceModule: "webhook",
      sourceId: source.id,
      actor: { type: "webhook_source", id: source.id },
      reason:
        classificacaoInicial.status === "desqualificado"
          ? `Desqualificado na triagem inicial: ${classificacaoInicial.motivo}.`
          : `Revisão humana pedida na triagem inicial: ${classificacaoInicial.motivo}.`,
      payload: { webhook_source_id: source.id, motivo: classificacaoInicial.motivo },
    });
    if (!atividadeClassificacao.ok) {
      logger.error("[webhooks.inbound] classificacao_inicial activity failed", {
        webhookSourceId: source.id,
        organizationId: source.organization_id,
        leadId: String(lead.id),
        error: atividadeClassificacao.error,
      });
    }
  }
  await registrarCaptacao(admin, {
    ...fonteDaCaptacao,
    ...origemDaCaptacao,
    ...dadosDaCaptacao,
    leadId: String(lead.id),
    contactId: contactId ?? null,
    outcome: "criado",
  });

  // ELEGIBILIDADE DA IA (caso 1): uma submissão do Respondi é uma origem
  // elegível — autoriza o contato a ser atendido automaticamente. Só tem efeito
  // nos canais com o gate `allowlist` ligado; canal 'open' ignora a coluna.
  // Consent explicitamente NEGADO não autoriza (LGPD); `not_found` (o formulário
  // não pergunta) autoriza — mesma régua do `consentDoEnvio` acima.
  const consentNegado =
    respondiMapped != null &&
    respondiMapped.consent.detectedVia !== "not_found" &&
    !respondiMapped.consent.granted;
  if (respondiMapped && contactId && !consentNegado) {
    const formId = respondiMapped.custom_fields.respondi_form_id ?? "form";
    const submissionId = respondiMapped.custom_fields.respondi_respondent_id ?? "s";
    await autorizarContatoParaIA(admin, {
      organizationId: source.organization_id,
      contactId,
      reason: `respondi:${formId}:${submissionId}`,
    });
  }

  // Captação: drena lead.created e inscreve no fluxo neste mesmo request.
  // Sem isto, numa instalação sem cron de 1 min (relógio HTTP), o gatilho fica pending.
  await kickLocalPipeline(
    admin,
    contactId ? { organizationId: source.organization_id, contactId } : undefined,
  );

  return respondWithLead(String(lead.id));
}
