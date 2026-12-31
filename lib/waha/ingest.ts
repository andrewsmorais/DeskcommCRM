/**
 * lib/waha/ingest.ts — pipeline de ingestão WAHA compartilhado pelos dois route
 * handlers de webhook (`/waha` global e `/waha/[token]` per-tenant).
 *
 * Fonte única da verdade para: parse de identidade WhatsApp, resolução de
 * contato/conversa e persistência de mensagem. Resolução é ATÔMICA via RPC
 * (fn_upsert_wa_contact / fn_upsert_wa_conversation) — o padrão check-then-act
 * antigo criava um contato/conversa novo a cada mensagem porque o WAHA NOWEB
 * emite `message` E `message.any` para a mesma mensagem (corrida). Ver migration
 * 0027 para o modelo de identidade canônica.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { lancarFalhaDeIngestao } from "@/lib/waha/falha-transitoria";

import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { sincronizarSaudeDaConexao } from "@/lib/channels/health";
import { marcarConversaComMensagem } from "@/lib/channels/marcar-conversa";
import { gravarReacaoDeMensagem } from "@/lib/channels/reacao";
import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";
import {
  MOTIVO_COMANDO_OFF,
  pausarIaDuravelmente,
  pausarIaPorAtendimentoManual,
} from "@/lib/escalacao/atendimento-manual";
import { agenteAceitaComandoDeCelular, lerComandoDeControle } from "@/lib/escalacao/comando-de-canal";
import { devolverAtendimentoAoAgente } from "@/lib/escalacao/retomada";
import { getWahaClient } from "@/lib/waha/client";
import { acelerarPipelineDeEventos } from "@/lib/dev/kick-local-pipeline";
import { canonicalPhoneBR } from "@/lib/channels/phone-variants";
import { estamparAtribuicaoDoContato } from "@/lib/leads/atribuicao-de-anuncio";
import { extrairEEstamparAtribuicaoGoogle } from "@/lib/plataformas-de-anuncio/google/atribuicao";
import { extrairAtribuicaoWaha } from "@/lib/waha/atribuicao-de-anuncio";
import { criarIngestDeGrupoDb, gravarMensagemDeGrupo } from "@/lib/grupos/ingest";
import { normalizePhoneForDisplay, parseVcard } from "@/lib/messaging/contact-card";
import { corpoDaLocalizacao, lerLocalizacao, type Localizacao } from "@/lib/messaging/localizacao";
import type { RemetenteDeGrupo } from "@/lib/messaging/remetente-de-grupo";
import type { createAdminClient } from "@/lib/supabase/admin";
import { ackToStatus } from "@/lib/types/messaging";
import type { WahaEnvelope, WahaPayload } from "@/lib/waha/envelope";
import { bareWaMessageId, chatIdFromWaMessageId, wahaEchoExternalIds } from "@/lib/waha/message-id";
import { logger } from "@/lib/logger";
import { escolhasDoEnvio } from "@/lib/channels/escolhas";
import { z } from "zod";
import {
  ehNumeroInternoDeAviso,
  registrarMensagemIgnorada,
} from "@/lib/escalacao/numero-interno-de-aviso";

export type Admin = ReturnType<typeof createAdminClient>;

/**
 * A pausa da IA quando uma pessoa responde pelo celular vive em
 * `lib/escalacao/atendimento-manual.ts` (`pausarIaPorAtendimentoManual`), e não
 * mais aqui. Era `silenciarBotPorRetomadaHumana`, exclusiva deste arquivo e do
 * WhatsApp; o gesto é o mesmo em qualquer canal (o Zernio tem o mesmo caminho de
 * saída-por-fora-do-CRM), e duas encarnações da mesma regra divergiriam na
 * primeira vez que alguém mexesse numa só. O helper unificado mantém o que esta
 * função garantia — prazo que expira sozinho, renovado a cada fala humana, e
 * silêncio maior NUNCA encurtado — e acrescenta o rastro de handoff.
 *
 * Os comandos `#on`/`#off` também entram por aqui, em
 * `handleOutboundFromUserPhone`, SÓ para o agente que ligou "Comandos pelo
 * celular": são lidos por `lerComandoDeControle` e escondidos do cliente com
 * `revogarComando`.
 */

/**
 * Quanto tempo um envio nosso pode ficar "em voo" antes de o eco deixar de ser
 * explicável por ele.
 *
 * 60s é folgado de propósito: o custo de errar para o lado permissivo é uma
 * digitação real do celular não silenciar a IA por um minuto; o custo de errar
 * para o outro lado é a IA muda por três horas. Os dois erros não são simétricos.
 */
const JANELA_DO_ECO_MS = 60_000;

/**
 * A mensagem `fromMe` que chegou é o eco de um envio que ESTE CRM acabou de
 * fazer — e não alguém digitando no celular?
 *
 * A prova exigida é forte: uma linha nossa na MESMA conversa, ainda sem
 * `external_id` (portanto ainda em voo), com o MESMO corpo, dentro da janela.
 * Qualquer uma dessas faltando, a resposta é "não sei" — e "não sei" silencia,
 * porque é o desfecho seguro do lado do atendente humano (#371).
 *
 * Mídia não tem corpo comparável (o eco traz `media_url`, não texto): ali a
 * prova cai para "existe envio nosso em voo do mesmo tipo na janela", que é mais
 * permissivo e assumidamente mais fraco.
 */
async function ehEcoDeEnvioNosso(
  admin: Admin,
  organizationId: string,
  conversationId: string,
  p: WahaPayload,
): Promise<boolean> {
  const desde = new Date(Date.now() - JANELA_DO_ECO_MS).toISOString();
  const { data, error } = await admin
    .from("messages")
    .select("id, body, type, external_id, status")
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    // `sent_via` separa o que NASCEU aqui do que veio do celular: a linha do
    // celular é gravada como `external_device` e nunca pode servir de álibi.
    //
    // `automation` entrou junto do carimbo novo (#652). A mensagem que a REGRA
    // manda nasceu aqui tanto quanto a da IA e a do composer; sem ela nesta
    // lista, o eco do próprio envio da regra era lido como resposta pelo celular
    // e a IA ficava pausada na conversa por causa de uma mensagem que o CRM
    // mandou sozinho. Lista e carimbo andam juntos: quem escreve estes valores é
    // `origemDaMensagem`, em `app/api/v1/messages/_handler.ts`.
    //
    // `system` ENTRA pela mesma razão, e o sintoma seria idêntico: é o valor que
    // o envio por TOKEN DE SERVIDOR grava (#866). Fora desta lista, a linha da
    // integração deixa de ser reconhecida como envio NOSSO, o eco do próprio
    // envio vira "resposta pelo celular" e cala a IA por três horas.
    .in("sent_via", ["ai", "user", "automation", "system"])
    // ⚠️ O `external_id` NÃO é filtro aqui, de propósito (trazido do produto
    // original, #3165): as duas marcas da prova — id nulo (em voo) e id igual ao
    // que o canal entregou (carimbado DURANTE a ingestão) — são decididas sobre a
    // MESMA linha desta leitura, no laço abaixo. Com `.is("external_id", null)`
    // no SQL, o carimbo do envio (`marcarEnviada`, que grava `sent` mais o id)
    // caindo entre a re-checagem pós-insert e esta decisão deixava a linha fora
    // do alcance: o eco virava "resposta pelo celular" e a IA pausava.
    // `sent` entra porque é o status gravado JUNTO do id.
    .in("status", ["queued", "sending", "sent"])
    // `updated_at`, e não `created_at`: o reenvio (`POST /messages/{id}/retry`)
    // põe na fila uma linha criada há muito tempo, e o eco dele tem de casar do
    // mesmo jeito. Para o envio novo dá no mesmo (`updated_at` nasce igual a
    // `created_at` e só cresce), então a janela só fica mais larga, nunca mais estreita.
    .gte("updated_at", desde)
    .limit(20);

  if (error) {
    // Falha de leitura não pode virar "é eco": na dúvida, silencia — o
    // desfecho seguro é o do atendente humano.
    console.error("[waha.ingest] checagem de eco falhou", error.message);
    return false;
  }

  const corpo = (p.body ?? "").trim();
  // As formas que o id desta mensagem pode ter no banco: o composto que o webhook
  // entregou e a cauda que o envio grava (`canonicalExternalId`).
  const idsDaMensagem = p.id ? [...new Set([p.id, bareWaMessageId(p.id)])] : [];
  for (const linha of data ?? []) {
    const l = linha as {
      body: string | null;
      type?: string | null;
      external_id?: string | null;
      status?: string | null;
    };
    // MARCA 2: o carimbo do envio já está NESTA linha, com o id que o canal
    // acabou de entregar. É a MESMA mensagem — o corpo nem precisa ser comparado.
    if (l.external_id != null && idsDaMensagem.includes(l.external_id)) return true;
    // MARCA 1: linha ainda EM VOO — sem id e no status de antes do canal. Linha
    // com id de OUTRA mensagem nunca foi a janela do eco desta.
    if (l.external_id != null) continue;
    if (l.status !== "queued" && l.status !== "sending") continue;
    if (p.type && p.type !== "chat") {
      // Mídia: sem corpo para comparar, a existência do envio em voo é a prova
      // possível. Mais fraco, e escrito para ninguém supor o contrário.
      if ((l.type ?? "chat") !== "chat") return true;
      continue;
    }
    if (corpo.length > 0 && (l.body ?? "").trim() === corpo) return true;
  }
  return false;
}

interface Session {
  id: string;
  organization_id: string;
  /**
   * Nome da sessão no WAHA. Só é usado para chamar o transporte de volta (ex.:
   * revogar o comando `#on`/`#off`). Opcional porque há chamadas sintéticas
   * (testes, caminhos internos) que não passam por uma linha de `channel_sessions`.
   */
  waha_session_name?: string | null;
}

/**
 * O formato do fio mora em `lib/waha/envelope.ts`, onde é um schema Zod — e o
 * tipo NASCE dele (`z.infer`). Re-exportado aqui porque este módulo era o dono
 * do tipo e quem já o importava não precisa saber que ele mudou de casa.
 */
export type { WahaEnvelope, WahaPayload } from "@/lib/waha/envelope";

export type ChatIdentity =
  | { kind: "phone"; phone: string; lid: null }
  | { kind: "lid"; phone: null; lid: string } // lid = somente dígitos
  | { kind: "group"; phone: null; lid: null }
  | { kind: "unknown"; phone: null; lid: null };

/**
 * Corta o chatId no `@` do sufixo — o que `replace(/@.*$/, "")` fazia aqui, sem
 * o custo quadrático que fez o CodeQL apontar as duas linhas (js/polynomial-redos,
 * alertas #6 e #7).
 *
 * ⚠️ NÃO troque por `indexOf("@")` nem por `lastIndexOf("@")`: nenhum dos dois é
 * equivalente. `.` não casa terminador de linha e `$` (sem /m) só casa no fim da
 * string, então o `@` que a regex achava é o PRIMEIRO **depois do ÚLTIMO
 * terminador de linha**. Em `"@@@\n@lid"` a regex devolvia `"@@@\n"`; `indexOf`
 * devolveria `""` e `lastIndexOf`, `"@@@\n@"`. Medido por varredura exaustiva
 * (37.449 strings, alfabeto `{@ a \n \r LS PS + espaço}`): esta formulação diverge
 * em 0; `indexOf` em 11.760; `lastIndexOf` em 11.798.
 *
 * Os quatro terminadores são exatamente os que `.` não casa (`\n \r U+2028 U+2029`
 * — NEL, TAB e NBSP casam, então não entram). Escritos como escape de propósito:
 * a versão com o caractere cru é indistinguível a olho da versão corrompida por
 * um copy-paste, e `tsc`/`eslint` dão verde nas duas — só a semântica muda
 * (4.582 divergências em 37.449).
 *
 * Por que era caro: o motor reinicia a tentativa a partir de CADA `@`, e quando há
 * um terminador de linha no meio todas falham — O(n²). O `endsWith("@lid")` acima
 * NÃO protege: `"@".repeat(n) + "\n@lid"` passa por ele. Medido nesta função,
 * `String.replace` sendo síncrono (trava o event loop do processo inteiro, todos
 * os tenants): 64 KB de `from` custam ~2,9 s; 256 KB, ~48 s. A entrada é externa —
 * `payload.from` vem do corpo do webhook, e `WAHA_WEBHOOK_REQUIRE_SIGNATURE` é
 * `false` por padrão. Esta varredura é linear: 1 MB em 0,7 ms.
 *
 * O que MUDOU desde que isto foi escrito: o corpo chegava por
 * `JSON.parse(rawBody) as WahaEnvelope` — cast, sem validação —, então `from`
 * podia nem ser string e o `.endsWith` acima lançava. Hoje o contrato é um
 * schema (`lib/waha/envelope.ts`) e a rota recusa antes de chegar aqui. O
 * TAMANHO continua livre, que é por isso que esta função segue linear.
 */
function semSufixoDeChat(chatId: string): string {
  const aposQuebra =
    Math.max(
      chatId.lastIndexOf("\n"),
      chatId.lastIndexOf("\r"),
      chatId.lastIndexOf("\u2028"),
      chatId.lastIndexOf("\u2029"),
    ) + 1;
  const arroba = chatId.indexOf("@", aposQuebra);
  return arroba === -1 ? chatId : chatId.slice(0, arroba);
}

/**
 * Resolve um chatId WAHA em identidade canônica:
 *  - `{number}@c.us` | `@s.whatsapp.net` -> phone E.164 ("+55...")
 *  - `{lid}@lid` -> lid (somente dígitos; número protegido pelo WhatsApp)
 *  - `@g.us` -> group (skip binding CRM — descarte ESPERADO, por doutrina)
 *  - qualquer outra coisa -> unknown (descarte que DEIXA RASTRO)
 *
 * A quarta variante existe porque este `return` final classificava tudo o que
 * não reconhecia como "grupo", e o ingest descarta grupo: "não sei ler isto"
 * virava "descarta calado" — a mesma família do defeito que sumia com a mensagem
 * digitada no celular (PR #108), inclusive o mesmo sintoma de webhook devolvendo
 * 200 sem erro. `@newsletter` e `@broadcast` já existem em produção e caíam
 * aqui; o próximo formato do WhatsApp reproduziria o caso inteiro.
 *
 * Grupo e desconhecido têm o MESMO desfecho (não viram contato) e naturezas
 * opostas: um é decisão de produto, o outro é buraco de conhecimento. Só o
 * segundo é anomalia, então só ele emite evento.
 */

export function parseChatId(chatId: string): ChatIdentity {
  if (chatId.endsWith("@g.us")) return { kind: "group", phone: null, lid: null };
  if (chatId.endsWith("@lid")) {
    return { kind: "lid", phone: null, lid: semSufixoDeChat(chatId) };
  }
  if (chatId.endsWith("@c.us") || chatId.endsWith("@s.whatsapp.net")) {
    // `replace(/^\+/, "")` fica: é ancorado em `^`, casa 1 caractere, O(1) — não é
    // o que o CodeQL apontou.
    const digits = semSufixoDeChat(chatId).replace(/^\+/, "");
    // Mesma faixa do CHECK contacts_phone_e164_format. Avisos do WhatsApp
    // (0@s.whatsapp.net) não são contatos discáveis: quem lê ignora, em vez de
    // abortar no upsert com telefone +0.
    if (!/^\d{8,15}$/.test(digits)) return { kind: "unknown", phone: null, lid: null };
    return { kind: "phone", phone: "+" + digits, lid: null };
  }
  return { kind: "unknown", phone: null, lid: null };
}

/** Só estes dois viram contato no CRM — ver a guarda de `upsertContact`. */
function ehEnderecavel(parsed: ChatIdentity): boolean {
  return parsed.kind === "phone" || parsed.kind === "lid";
}

/**
 * O SUFIXO responde "que formato é este?"; o resto identifica uma pessoa.
 *
 * Registro operacional não é cópia de dado de contato — mesma linha de
 * `markConversation`, que deliberadamente não copia o texto da mensagem. Sem
 * isso, o log de diagnóstico vira depósito de número de telefone.
 */
function sufixoDeChatId(chatId: string): string {
  const at = chatId.lastIndexOf("@");
  if (at !== -1) return chatId.slice(at);
  return chatId === "" ? "(vazio)" : "(sem @)";
}

/**
 * Um chatId que não sabemos endereçar é ANOMALIA — tem que ser contável.
 *
 * `select count(*) from event_log where event_type = 'whatsapp.chat_id_not_recognized'`
 * responde "o WhatsApp mudou de formato e estamos perdendo mensagem?", que antes
 * não tinha como ser respondido: o descarte não deixava nada para trás.
 */
async function avisarChatNaoReconhecido(
  admin: Admin,
  organizationId: string,
  sessionId: string,
  chatId: string,
  direction: "inbound" | "outbound",
): Promise<void> {
  const { error } = await admin.rpc("emit_event" as never, {
    p_event_type: "whatsapp.chat_id_not_recognized",
    p_entity_kind: "channel_session",
    p_entity_id: sessionId,
    p_payload: { sufixo: sufixoDeChatId(chatId), direction },
    p_metadata: { severity: "warn" },
    p_organization_id: organizationId,
  } as never);
  if (error) {
    console.error("[waha.ingest] o aviso de chat não reconhecido também falhou", error.message);
  }
}


export function verifyHmacSha512(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!signatureHeader) return false;
  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest("hex");
  const got = signatureHeader.replace(/^sha512=/i, "").trim();
  if (got.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}

function previewFromMessage(p: WahaPayload): string {
  const corpo = corpoRecebido(p);
  if (corpo) return corpo.slice(0, 280);
  const t = resolveMessageType(p);
  return t !== "text" ? `[${t}]` : "";
}

/** URL da mídia: WAHA novo (payload.media.url) com fallback legado (payload.mediaUrl). */
export function mediaUrlOf(p: WahaPayload): string | null {
  return p.mediaUrl ?? p.media?.url ?? null;
}

/** MIME da mídia: idem (payload.media.mimetype é o campo do NOWEB atual). */
export function mediaMimeOf(p: WahaPayload): string | null {
  return p.mimetype ?? p.media?.mimetype ?? null;
}

/**
 * `payload.timestamp` em ISO-8601, robusto à UNIDADE. O WAHA manda segundos
 * (epoch s), mas um proxy/integrador pode mandar milissegundos ou
 * nanossegundos — e `new Date(ns * 1000).toISOString()` LANÇA `RangeError:
 * Invalid time value`, derrubando o webhook inteiro (medido em 2026-09-18).
 * Aqui a unidade é inferida pela ordem de grandeza; valor ausente/ inválido cai
 * no `agora`. Nunca lança.
 */
export function dataDoTimestamp(timestamp: number | null | undefined, agora: string): string {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) {
    return agora;
  }
  // `Date` aceita até 8.64e15 ms. Segundos (~1.7e9) ×1000; ms (~1.7e12) direto;
  // ns (~1.7e18) ÷1e6. Faixas separadas por ordem de grandeza.
  const ms =
    timestamp >= 1e16
      ? timestamp / 1e6 // nanossegundos
      : timestamp >= 1e11
        ? timestamp // milissegundos
        : timestamp * 1000; // segundos
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? agora : d.toISOString();
}

/**
 * Mapeia o `type` cru do WAHA NOWEB para o vocabulário de messages.type do CRM
 * (check constraint messages_type_check). WAHA usa `chat` p/ texto, `ptt` p/
 * áudio de voz, `vcard` p/ contato, etc. Sem esse mapa o INSERT viola a
 * constraint e a mensagem some. O type cru fica em metadata.raw_type.
 */
const WA_TYPE_MAP: Record<string, string> = {
  chat: "text",
  text: "text",
  ptt: "audio",
  audio: "audio",
  image: "image",
  video: "video",
  document: "document",
  sticker: "sticker",
  location: "location",
  vcard: "contact",
  contact: "contact",
  multi_vcard: "contact",
  reaction: "reaction",
};

function mapWahaMessageType(raw: string | undefined): string {
  if (!raw) return "text";
  // Fallback "text": só chegamos ao insert com body/mídia presente (guarda acima),
  // então tratar tipo desconhecido como texto não perde a mensagem.
  return WA_TYPE_MAP[raw.toLowerCase()] ?? "text";
}

/**
 * NOWEB (WAHA 2026.x) não envia `type` no payload — o tipo real está nas
 * chaves de `_data.message` (imageMessage, stickerMessage, …). Ordem de
 * resolução: `type` explícito → chave do message → prefixo do MIME → text.
 */
const NOWEB_MESSAGE_KEY_TYPE: Record<string, string> = {
  stickerMessage: "sticker",
  imageMessage: "image",
  videoMessage: "video",
  ptvMessage: "video", // video note (bolinha)
  audioMessage: "audio",
  documentMessage: "document",
  documentWithCaptionMessage: "document",
  contactMessage: "contact",
};

export function resolveMessageType(p: WahaPayload): string {
  if (localizacaoDe(p)) return "location";
  // Vários contatos num cartão só: a tela do cartão mostra um. Vai como texto, com todos.
  if (cartoesDe(p).length > 1) return "text";
  if (p.type) return mapWahaMessageType(p.type);
  const msg = p._data?.message;
  if (msg && typeof msg === "object") {
    for (const [key, mapped] of Object.entries(NOWEB_MESSAGE_KEY_TYPE)) {
      if (key in msg) return mapped;
    }
  }
  const mime = mediaMimeOf(p);
  if (mime) {
    if (mime === "image/webp") return "sticker";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    return "document";
  }
  return "text";
}

export function notifyNameOf(p: WahaPayload): string | null {
  return p._data?.notifyName ?? p._data?.pushName ?? null;
}

/** O conteúdo NOWEB da mensagem, fora dos envelopes que só o embrulham. */
function conteudoDe(p: WahaPayload): Record<string, unknown> | null {
  let msg = objetoSimples(p._data?.message);
  for (let i = 0; msg && i < 3; i++) {
    const envelope = msg.ephemeralMessage ?? msg.viewOnceMessage ?? msg.viewOnceMessageV2;
    const dentro = objetoSimples(objetoSimples(envelope)?.message);
    if (!dentro) break;
    msg = dentro;
  }
  return msg;
}

/**
 * O pino do WhatsApp (parado ou ao vivo). O NOWEB o manda em
 * `locationMessage.degreesLatitude`, sem `body`; o WAHA também o publica em
 * `location`; o WEBJS, em `_data.lat/lng`, com a miniatura do mapa no `body`.
 */
export function localizacaoDe(p: WahaPayload): Localizacao | null {
  const msg = conteudoDe(p);
  const pino = objetoSimples(msg?.locationMessage) ?? objetoSimples(msg?.liveLocationMessage);
  return (
    (pino &&
      lerLocalizacao({
        latitude: pino.degreesLatitude,
        longitude: pino.degreesLongitude,
        name: pino.name,
        address: pino.address,
      })) ??
    lerLocalizacao(p.location) ??
    (p.type === "location" ? lerLocalizacao(p._data) : null)
  );
}

/** Os cartões de "enviar vários contatos": `contactsArrayMessage` (NOWEB) ou `vCards`. */
function cartoesDe(p: WahaPayload): string[] {
  const lista = objetoSimples(conteudoDe(p)?.contactsArrayMessage)?.contacts;
  const brutos = Array.isArray(lista)
    ? lista.map((c) => textoNaoVazio(objetoSimples(c)?.vcard) ?? textoNaoVazio(objetoSimples(c)?.displayName))
    : Array.isArray(p.vCards)
      ? p.vCards.map(textoNaoVazio)
      : [];
  return brutos.filter((c): c is string => c !== null).slice(0, 50);
}

function linhaDoCartao(cartao: string): string {
  const c = parseVcard(cartao);
  if (!c) return `👤 ${cartao}`;
  return c.phone_number ? `👤 ${c.name}: ${normalizePhoneForDisplay(c.phone_number)}` : `👤 ${c.name}`;
}

/**
 * Chaves do NOWEB que NÃO são algo que a pessoa mandou: sincronia, chave, edição,
 * reação, voto. Também ficam aqui o texto e a mídia, que têm leitura própria.
 */
const CHAVES_QUE_NAO_SAO_MENSAGEM =
  /^(protocol|senderKeyDistribution|fastRatchetKeySenderKeyDistribution|messageContextInfo|deviceSent|reaction|encReaction|pollUpdate|pollResultSnapshot|keepInChat|pinInChat|edited|secretEncrypted|encComment|encEventResponse|placeholder|stickerSyncRmr|statusMention|groupStatus|groupMention|statusNotification|messageHistory|album|call|bcall|scheduledCallEdit|requestPhoneNumber|lidMigration|newsletterAdmin|appState|initialSecurity|historySync|botInvoke|conversation|extendedText|image|sticker|video|ptv|audio|document)/;

/** O tipo que a pessoa mandou e o CRM não sabe ler, ou null. */
function tipoSemLeitura(p: WahaPayload): string | null {
  const chaves = Object.keys(conteudoDe(p) ?? {});
  return chaves.find((k) => /Message(V\d+)?$/.test(k) && !CHAVES_QUE_NAO_SAO_MENSAGEM.test(k)) ?? null;
}

const TEXTO_DE_TIPO_SEM_LEITURA =
  "[Mensagem de um tipo que o CRM ainda não mostra. Abra o WhatsApp no celular para ver.]";

/**
 * O que gravar de uma mensagem RECEBIDA. Um tipo sem leitura entra com um aviso
 * no lugar do conteúdo: calado, ninguém sabia que o cliente tinha escrito.
 */
function corpoRecebido(p: WahaPayload): string | null {
  const corpo = bodyOf(p);
  if (corpo || mediaUrlOf(p) || p.hasMedia) return corpo;
  return tipoSemLeitura(p) ? TEXTO_DE_TIPO_SEM_LEITURA : null;
}

/** Corpo textual: WAHA nem sempre preenche `body` em cartões de contato NOWEB. */
export function bodyOf(p: WahaPayload): string | null {
  // O pino ANTES do `body`: no WEBJS ele traz a miniatura do mapa em base64.
  const pino = localizacaoDe(p);
  if (pino) return corpoDaLocalizacao(pino);
  const cartoes = cartoesDe(p);
  if (cartoes.length > 1) return cartoes.map(linhaDoCartao).join("\n");
  if (p.body) return p.body;
  if (cartoes[0]) return cartoes[0];
  const msg = p._data?.message;
  if (!msg || typeof msg !== "object") return null;
  // `_data.message` é `unknown` no schema Zod (`lib/waha/envelope.ts`), de
  // propósito: a forma NOWEB varia por tipo de mensagem e exigi-la aqui só
  // criaria uma porta nova de descartar a mensagem inteira. O estreitamento é
  // explícito, no mesmo estilo do `cm as {…}` logo abaixo.
  const cm = (msg as { contactMessage?: unknown }).contactMessage;
  if (cm && typeof cm === "object") {
    const o = cm as { vcard?: string; displayName?: string };
    if (o.vcard) return o.vcard;
    if (o.displayName) return o.displayName;
  }
  return null;
}

/**
 * O telefone REAL de quem escreveu, quando o chat chega como `@lid`.
 *
 * `from` vem opaco (`100000000000001@lid`), mas `_data.key.remoteJidAlt` traz
 * `5511900000001@s.whatsapp.net`. Em grupo, o equivalente é `participantAlt`.
 *
 * Devolve E.164 (`+55…`) ou null. **Só aceita o que parece telefone**: o campo é
 * de fora, e um valor estranho aqui viraria `phone_number` — que é chave de
 * reencontro de contato e endereço de envio. Na dúvida, nulo: contato sem
 * telefone é incômodo, contato com telefone ERRADO manda mensagem para
 * estranho.
 */
export function telefoneAlternativoDe(p: WahaPayload): string | null {
  return telefoneDoJid(p._data?.key?.remoteJidAlt ?? p._data?.key?.participantAlt ?? null);
}

/**
 * O miolo de `telefoneAlternativoDe`, separado para o remetente de GRUPO usar a
 * MESMA régua sobre `participantAlt` — sem o `remoteJidAlt` na frente, que em
 * grupo não é de quem escreveu. Mesma entrada de fora, mesmas guardas.
 */
function telefoneDoJid(bruto: string | null | undefined): string | null {
  if (!bruto) return null;
  // ⚠️ `endsWith`/`indexOf` e NÃO regex — este valor vem de FORA (é campo de
  // webhook) e a versão com `/@(s\.whatsapp\.net|c\.us)$/` foi apontada pelo
  // CodeQL como ReDoS de severidade alta: o motor tenta casar a partir de CADA
  // `@` da string, então um payload com milhares deles faz o tempo explodir e
  // trava o processo que ingere as mensagens de todo mundo.
  //
  // Comparação de sufixo literal é linear e diz exatamente a mesma coisa. Um
  // teto de tamanho vem antes, porque nem trabalho linear sobre entrada
  // arbitrária é de graça.
  //
  // Só sufixos de NÚMERO: `@lid` significaria que o campo repetiu a identidade
  // opaca, e `@g.us` é grupo — nenhum dos dois é telefone de pessoa.
  if (bruto.length > 128) return null;
  if (!bruto.endsWith("@s.whatsapp.net") && !bruto.endsWith("@c.us")) return null;
  const semSufixo = bruto.slice(0, bruto.indexOf("@"));
  let digitos = "";
  for (const ch of semSufixo) {
    if (ch >= "0" && ch <= "9") digitos += ch;
  }
  // Faixa E.164: 8 a 15 dígitos. Fora disso não é número discável, e o CHECK
  // `contacts_phone_e164_format` recusaria — falhar aqui é melhor que abortar a
  // ingestão inteira da mensagem lá na frente.
  if (digitos.length < 8 || digitos.length > 15) return null;
  return `+${digitos}`;
}

/** O primeiro valor que É texto não vazio — o resto (null, número, objeto) é ignorado. */
function primeiroTexto(...valores: unknown[]): string | null {
  for (const v of valores) if (typeof v === "string" && v.length > 0) return v;
  return null;
}

const LID_DE_REMETENTE = /^\d{5,40}$/;
const TELEFONE_DE_REMETENTE = /^\+\d{8,15}$/;

/**
 * QUEM escreveu uma mensagem de grupo — tirado do AUTOR, nunca do `from` (que,
 * em grupo, é o próprio grupo). Doutrina: "Sender é `p.author`, não `p.from`".
 *
 * ─── De onde vem cada pedaço, e o que foi medido ────────────────────────────
 *
 * O autor é o primeiro texto entre `participant` e `author` (os dois que o WAHA
 * declara no `WAMessage`) e `_data.key.participant` (a chave do Baileys, que o
 * NOWEB repassa). O formato exato no webhook NÃO foi medido nesta instalação —
 * a sonda da Task 0 mediu a LISTAGEM de grupos, onde o participante vem como
 * `@lid` e o telefone mora à parte. Por isso a leitura aceita as três casas e
 * confere o tipo de cada uma.
 *
 * O telefone segue o que a conversa individual já faz (`telefoneAlternativoDe`):
 * se o autor é `@lid`, o número real vem em `_data.key.participantAlt` — medido
 * no 1:1 como 76 de 76 payloads @lid trazendo o `*Alt`. Aqui só o
 * `participantAlt` conta: o `remoteJidAlt`, em grupo, não é de quem escreveu.
 *
 * ─── Nunca lança ────────────────────────────────────────────────────────────
 *
 * Cada campo que não passa na régua do `remetenteDeGrupoSchema` vira `null`, em
 * vez de reprovar o objeto inteiro: o schema é estrito e um nome de 201
 * caracteres jogaria fora também o telefone. Sem nada aproveitável, `null` — a
 * mensagem entra do mesmo jeito, e a tela mostra "Participante".
 */
export function remetenteDoGrupo(p: WahaPayload): RemetenteDeGrupo | null {
  const autorBruto = primeiroTexto(p.participant, p.author, p._data?.key?.participant);
  // Sufixo de DISPOSITIVO (`:4`, `:12`...) que o WhatsApp multi-device às vezes
  // ancora antes do `@` — `123456:4@lid` e `5511999990000:12@s.whatsapp.net`
  // são o MESMO lid/telefone de sempre, só que com o dispositivo colado. Sem
  // remover, o teto de dígitos de `LID_DE_REMETENTE`/`TELEFONE_DE_REMETENTE`
  // reprova os dois e o remetente do grupo se perde.
  const autor = autorBruto ? autorBruto.replace(/:\d+@/, "@") : null;
  // Teto antes de qualquer varredura: é campo de fora, como o `from`.
  const id = autor && autor.length <= 128 ? parseChatId(autor) : null;

  const doAutor = id?.kind === "phone" ? canonicalPhoneBR(id.phone) : null;
  const doAlt = telefoneDoJid(primeiroTexto(p._data?.key?.participantAlt));
  const telefone = [doAutor, doAlt ? canonicalPhoneBR(doAlt) : null].find(
    (t): t is string => !!t && TELEFONE_DE_REMETENTE.test(t),
  );
  const lid = id?.kind === "lid" && LID_DE_REMETENTE.test(id.lid) ? id.lid : null;
  const nome = notifyNameOf(p)?.trim().slice(0, 200) || null;

  if (!nome && !telefone && !lid) return null;
  return { name: nome, phone: telefone ?? null, lid };
}

/**
 * O chat de GRUPO de uma mensagem `fromMe`, ou null.
 *
 * O chat do outbound sai de `to ?? id ?? from` (ver `handleOutboundFromUserPhone`),
 * e em grupo a segunda fonte engana: o id de grupo tem QUATRO segmentos
 * (`{fromMe}_{chat}_{id}_{participante}`), e `chatIdFromWaMessageId` devolve
 * `chat_id` colados — lixo que não termina em `@g.us`. O NOWEB manda o grupo em
 * `from`; o WEBJS, em `to`. Qualquer um dos dois terminando em `@g.us` basta.
 */
function grupoDoEnvio(p: WahaPayload, chatId: string): string | null {
  for (const c of [chatId, p.to, p.from]) {
    if (typeof c === "string" && c.endsWith("@g.us")) return c;
  }
  return null;
}

/**
 * Entrega a mensagem de grupo a `lib/grupos/ingest.ts`, que decide se o grupo
 * está LIGADO. Desligado: nada é escrito, como antes da feature.
 *
 * O que este caminho NÃO chama, e cada ausência é de propósito (spec
 * "grupos na inbox", tabela "Nunca dispara com grupo"): `upsertContact` (não há
 * contato por participante), a resolução de avatar/lid, a atribuição de anúncio,
 * `aplicarEfeitosPosEntrada` (opt-out, lead, agente), `acelerarPipelineDeEventos`,
 * os audits `message.received`/`message.sent` e `pausarIaPorAtendimentoManual`
 * (a IA nunca responde em grupo — não há o que pausar).
 *
 * Falha de banco SOBE, com a mesma régua da conversa individual
 * (`lancarFalhaDeIngestao`): transitória pede a reentrega ao canal, e o dedup por
 * `external_id` cuida da repetida. Engolida aqui, a mensagem do grupo sumia.
 */
async function ingerirMensagemDeGrupo(
  admin: Admin,
  session: Session,
  p: WahaPayload,
  groupChatId: string,
  direction: "inbound" | "outbound",
): Promise<void> {
  if (!p.id) return;
  const now = new Date().toISOString();
  try {
    await gravarMensagemDeGrupo(criarIngestDeGrupoDb(admin as unknown as SupabaseClient), {
      organizationId: session.organization_id,
      channelSessionId: session.id,
      groupChatId,
      direction,
      externalId: p.id,
      type: resolveMessageType(p),
      body: direction === "inbound" ? corpoRecebido(p) : bodyOf(p),
      mediaUrl: mediaUrlOf(p),
      mediaMime: mediaMimeOf(p),
      temMidia: p.hasMedia === true,
      sentAt: dataDoTimestamp(p.timestamp, now),
      // `fromMe`: quem escreveu é o dono do número — o `pushName` é o da loja.
      remetente: direction === "inbound" ? remetenteDoGrupo(p) : null,
      rawType: p.type ?? null,
    });
  } catch (err) {
    const causa = err as { code?: unknown; message?: unknown } | null;
    const detail = String(causa?.message ?? err);
    logger.error("waha.ingest: mensagem de grupo não gravada", {
      organization_id: session.organization_id,
      direcao: direction,
      detail,
    });
    lancarFalhaDeIngestao("messages.insert group", {
      code: typeof causa?.code === "string" ? causa.code : null,
      message: detail,
    });
  }
}

/**
 * Upsert atômico de contato pela identidade canônica. Retorna null se a
 * identidade for de grupo ou a RPC falhar.
 */
async function upsertContact(
  admin: Admin,
  orgId: string,
  parsed: ChatIdentity,
  chatId: string,
  notifyName: string | null,
  telefoneAlt: string | null = null,
): Promise<string | null> {
  // ALLOWLIST, não denylist — e a diferença aqui não é estilo.
  //
  // `fn_upsert_wa_contact` NÃO valida `p_kind`, e `contacts.wa_identity` é coluna
  // GERADA que só produz `phone:`/`lid:`; qualquer outro kind a deixa NULL. Como
  // o `on conflict` da RPC é `(organization_id, wa_identity) where wa_identity is
  // not null`, uma linha NULL nunca conflita — nasceria UM CONTATO NOVO A CADA
  // WEBHOOK, que é exatamente o anti-pattern que a migration 0027 veio matar.
  //
  // Com `kind === "group"` (a forma antiga), acrescentar uma variante à união
  // abria esse buraco em silêncio: o TS não reclama de um `===` que deixou de
  // cobrir todos os casos. Perguntar quem PODE passar falha fechado sozinho.
  //
  // ⚠️ SEGUNDA CAMADA, SEM COBERTURA POSSÍVEL — e isto está escrito porque medi:
  // trocar esta linha de volta pela denylist deixa a suíte inteira VERDE (35/35,
  // typecheck 0). Os dois chamadores já barram o não-endereçável antes de chegar
  // aqui, então nenhum teste consegue alcançá-la; é defesa em profundidade na
  // fronteira com uma RPC que não valida nada. Quem mexer aqui não vai ser
  // avisado por teste nenhum — só por este comentário.
  if (!ehEnderecavel(parsed)) return null;
  const { data, error } = await admin.rpc("fn_upsert_wa_contact" as never, {
    p_org: orgId,
    p_kind: parsed.kind,
    // O telefone vem de dois lugares e é UM parâmetro: do próprio chatId quando
    // ele já é um número, ou de `_data.key.remoteJidAlt` quando o chat é `@lid`.
    // Resolver aqui, e não no SQL, foi o que permitiu manter a assinatura da
    // função (e portanto os grants e os invariantes de hardening) intacta.
    p_phone: parsed.kind === "phone"
      ? canonicalPhoneBR(parsed.phone)
      : telefoneAlt
        ? canonicalPhoneBR(telefoneAlt)
        : null,
    p_lid: parsed.kind === "lid" ? parsed.lid : null,
    p_chat_id: chatId,
    p_notify: notifyName,
  } as never);
  if (error) {
    lancarFalhaDeIngestao("fn_upsert_wa_contact", error);
  }
  return (data as string) ?? null;
}

async function upsertConversation(
  admin: Admin,
  orgId: string,
  contactId: string,
  sessionId: string,
): Promise<string | null> {
  const { data, error } = await admin.rpc("fn_upsert_wa_conversation" as never, {
    p_org: orgId,
    p_contact: contactId,
    p_session: sessionId,
  } as never);
  if (error) {
    lancarFalhaDeIngestao("fn_upsert_wa_conversation", error);
  }
  return (data as string) ?? null;
}

/**
 * Carimba a conversa com a mensagem que acabou de entrar.
 *
 * ⚠️ FALHA BAIXO, MAS CONTA — e a diferença entre as duas coisas é o motivo
 * desta função existir com corpo próprio. A mensagem JÁ foi inserida quando
 * chegamos aqui; bloquear a ingestão porque o carimbo falhou deixaria o
 * histórico refém de uma coluna derivada. Então não se bloqueia.
 *
 * Mas `console.error` sozinho não é "falhar baixo": ele **não bloqueia e também
 * não conta** (anti-pattern nº 14 do CLAUDE.md, e a mesma doutrina já escrita em
 * `lib/leads/activity-write-failure.ts`). Log de servidor sem destino não vira
 * alerta de ninguém — e o efeito prático é que "a RPC falha às vezes" nunca sai
 * de OPINIÃO para NÚMERO. Em 25/07 isso custou caro: a suspeita de que esta
 * chamada falhava foi levada a sério por horas, e não havia como medi-la porque
 * cada falha tinha sumido no log de um processo que já não existia.
 *
 * O evento é o que torna a pergunta respondível: `select count(*) from event_log
 * where event_type = 'whatsapp.conversation_mark_failed'`.
 *
 * ⚠️ O CORPO MUDOU DE CASA, e o motivo está em `lib/channels/marcar-conversa.ts`:
 * Meta e Zernio chamavam a mesma RPC e tratavam a falha pior — a Meta ignorava
 * o retorno inteiro. Esta função continua existindo com a assinatura que os dois
 * chamadores daqui usam; quem decide o que fazer com a falha é uma só.
 */
async function markConversation(
  admin: Admin,
  organizationId: string,
  convId: string,
  direction: "inbound" | "outbound",
  preview: string,
  at: string,
): Promise<void> {
  await marcarConversaComMensagem(admin as unknown as SupabaseClient, {
    organizationId,
    conversationId: convId,
    direction,
    preview,
    at,
    canal: "waha",
  });
}

/**
 * Mensagem recebida (fromMe=false). Contato = remetente (`from`).
 */
async function mensagemIngeridaPorExternalId(
  admin: Admin,
  orgId: string,
  externalId: string,
): Promise<{ id: string; contact_id: string; body: string | null } | null> {
  const { data, error } = await admin
    .from("messages")
    .select("id, contact_id, body")
    .eq("organization_id", orgId)
    .eq("external_id", externalId)
    .eq("direction", "inbound")
    .maybeSingle();
  if (error) {
    logger.warn("waha.ingest: dedup sem ler mensagem existente", { detail: error.message });
    return null;
  }
  return data ?? null;
}

/** Objeto simples (não nulo, não array) — para ler o miolo cru da reação. */
function objetoSimples(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** String não-vazia, em runtime. */
function textoNaoVazio(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

/**
 * O payload é de REAÇÃO, mesmo quando chega por `message.any`? (vindo do
 * produto original) O WAHA emite `message.any` para QUALQUER mensagem nova, e a
 * reação é uma delas — sem este corte o caminho normal gravaria uma linha sem
 * emoji e sem alvo, e ainda carimbaria a conversa. A linha certa é a do ramo
 * `message.reaction`, ligada ao alvo.
 */
export function ehReacao(p: WahaPayload): boolean {
  return p.type === "reaction" || objetoSimples(p.reaction) !== null;
}

/**
 * A forma em que a ENTRADA grava `messages.external_id`: o id completo do webhook
 * (`false_<chat>_<id>`). Fonte única, usada por `handleInbound` e pelo importador
 * de histórico: as duas trilhas gravam a MESMA string, senão a unique não recusa
 * a segunda linha e a mensagem duplica.
 */
export function externalIdDeEntrada(p: WahaPayload): string | null {
  return p.id ?? null;
}

/**
 * A forma em que a SAÍDA (eco do celular) grava `messages.external_id`: o bare id.
 * Fonte única, ver `externalIdDeEntrada`.
 */
export function externalIdDeSaida(p: WahaPayload): string | null {
  return p.id ? bareWaMessageId(p.id) : null;
}

async function handleInbound(
  admin: Admin,
  session: Session,
  p: WahaPayload,
  requestId: string,
): Promise<void> {
  // Reação não é mensagem: o ramo `message.reaction` grava a linha ligada ao alvo.
  if (ehReacao(p)) return;
  const chatId = p.from ?? "";
  const parsed = parseChatId(chatId);
  if (parsed.kind === "group") {
    // Grupo só entra se estiver LIGADO em Conexões › Grupos; o resto é descartado,
    // como antes. Nada de contato por participante, pós-entrada, lead, opt-out ou
    // pipeline de IA: ver `ingerirMensagemDeGrupo` e lib/grupos/ingest.ts.
    await ingerirMensagemDeGrupo(admin, session, p, chatId, "inbound");
    return;
  }
  if (!p.id) return;
  // WAHA emite eventos vazios p/ status/read-receipt/presence — não viram mensagem.
  const texto = corpoRecebido(p);
  if (!texto && !mediaUrlOf(p) && !p.hasMedia) return;
  // Daqui para baixo era para ser uma mensagem de verdade: se o chat não é
  // endereçável, PERDEMOS uma — e isso precisa ser contável. O aviso fica depois
  // das guardas acima de propósito; antes delas, todo evento de presença viraria
  // um registro, e log que enche sozinho é log que ninguém lê.
  if (!ehEnderecavel(parsed)) {
    await avisarChatNaoReconhecido(admin, session.organization_id, session.id, chatId, "inbound");
    return;
  }

  // ── O NÚMERO INTERNO DE AVISOS NÃO VIRA ATENDIMENTO ─────────────────────
  //
  // Aqui, e não em `pos-entrada`: é o INSERT da conversa (logo abaixo) que
  // dispara o pedido de rodízio pelo banco. Cortar depois já teria criado
  // contato, conversa e uma "conversa do suporte" na fila de um atendente — e o
  // "cancelar" que alguém da equipe digitasse bloquearia esse contato.
  if (await ehNumeroInternoDeAviso(admin, session.organization_id, parsed)) {
    await registrarMensagemIgnorada(admin, session.organization_id, {
      direction: "inbound",
      sessionId: session.id,
    });
    return;
  }

  const pino = localizacaoDe(p);
  const contactId = await upsertContact(
    admin,
    session.organization_id,
    parsed,
    chatId,
    notifyNameOf(p),
    telefoneAlternativoDe(p),
  );
  if (!contactId) return;

  // Best-effort: o dado do anúncio (se houver) vai embutido na PRÓPRIA
  // mensagem que o app do cliente manda ao clicar num anúncio "Clique para o
  // WhatsApp" — não é exclusivo da API oficial. O WAHA NOWEB pode entregar
  // `externalAdReply`; formas não reconhecidas seguem silenciosas e nunca
  // derrubam o inbound.
  // `estamparAtribuicaoDoContato` só grava na primeira vez — se o
  // contato já tem atribuição, o UPDATE casa zero linhas.
  const atribuicao = extrairAtribuicaoWaha(p._data?.message);
  if (atribuicao) await estamparAtribuicaoDoContato(admin, session.organization_id, contactId, atribuicao);

  // Irmão do bloco acima, para o Google: o token vem no PRÓPRIO texto da
  // mensagem (não há payload de ad-reply equivalente para essa plataforma) —
  // ver o cabeçalho de `lib/plataformas-de-anuncio/google/atribuicao.ts`. Best-effort.
  await extrairEEstamparAtribuicaoGoogle(admin, session.organization_id, contactId, texto);

  const conversationId = await upsertConversation(admin, session.organization_id, contactId, session.id);
  if (!conversationId) return;

  const now = new Date().toISOString();
  const { data: insertedMessage, error: insertErr } = await admin
    .from("messages")
    .insert({
      organization_id: session.organization_id,
      conversation_id: conversationId,
      channel_session_id: session.id,
      contact_id: contactId,
      external_id: p.id,
      type: resolveMessageType(p),
      direction: "inbound",
      status: "delivered",
      ack: p.ack ?? null,
      body: texto,
      media_url: mediaUrlOf(p),
      media_mime: mediaMimeOf(p),
      sent_via: "external_device",
      sent_at: dataDoTimestamp(p.timestamp, now),
      delivered_at: now,
      metadata: {
        raw_type: p.type ?? tipoSemLeitura(p) ?? undefined,
        ack_name: p.ackName,
        ...(pino ? { location: pino } : {}),
      },
    })
    .select("id")
    .maybeSingle();

  // Idempotência: 23505 = unique (organization_id, external_id) já ingerido.
  if (insertErr && insertErr.code !== "23505") {
    // Era `console.error` + `return`, e a rota devolvia 200: a mensagem do
    // cliente sumia. Agora lança — transitória vira 503 (o WAHA reentrega) e
    // fica marcada para o cron `webhook-replay`. Ver `falha-transitoria.ts`.
    lancarFalhaDeIngestao("messages.insert inbound", insertErr);
  }
  if (insertErr?.code === "23505") {
    // O `return` está certo — reingerir duplicaria a mensagem do cliente. Mas
    // sair MUDO era o defeito: "5 mensagens, 4 jobs" fica indistinguível entre
    // dedup legítimo e mensagem perdida por outro caminho, e a pergunta "cadê o
    // turno dessa?" passa a não ter resposta no log.
    //
    // Não é erro, é evento esperado — por isso `info` e não `error`. O que ele
    // paga é a CONTAGEM: sem a linha, o silêncio de um dedup normal e o de uma
    // perda têm a mesma cara.
    logger.info("waha.ingest: inbound ja ingerido, dedup por external_id", {
      organization_id: session.organization_id,
      conversation_id: conversationId,
      external_id: p.id,
      direcao: "inbound",
    });
    // A 1ª entrega pode ter gravado a mensagem e estourado o tempo ANTES de
    // `aplicarEfeitosPosEntrada` — a reentrega cai aqui. Reacelerar só o
    // pipeline (sem re-despachar o agente) destrava o match_reply.
    const existente = await mensagemIngeridaPorExternalId(admin, session.organization_id, p.id);
    if (existente) {
      try {
        await acelerarPipelineDeEventos(admin, {
          organizationId: session.organization_id,
          contactId: existente.contact_id,
          messageId: existente.id,
          texto: existente.body,
        });
      } catch (err) {
        logger.warn("waha.ingest: dedup nao reacelerou pipeline", {
          organization_id: session.organization_id,
          external_id: p.id,
          detail: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return;
  }

  await markConversation(admin, session.organization_id, conversationId, "inbound", previewFromMessage(p), dataDoTimestamp(p.timestamp, now));

  await audit({
    action: "message.received",
    organizationId: session.organization_id,
    resourceType: "message",
    requestId,
    metadata: { conversation_id: conversationId, type: p.type, external_id: p.id },
  });

  // ── OS EFEITOS DE NEGÓCIO, agora ATRÁS DO SEAM ──────────────────────────────
  //
  // Opt-out, nascimento do lead e despacho do agente moravam AQUI DENTRO, em
  // linha. Enquanto este era o único canal isso não incomodava; quando entrou o
  // número oficial, ele passou a gravar a mensagem e não fazer nenhum dos três —
  // sem erro e sem log. Medido: 806 despachos deste lado, 0 do outro.
  //
  // A ordem dos três é regra de negócio e está documentada em
  // `lib/channels/pos-entrada.ts`, junto com o motivo de cada posição. O
  // comportamento aqui é o MESMO de antes, campo a campo — o que mudou é quem o
  // executa.
  await aplicarEfeitosPosEntrada(admin, {
    organizationId: session.organization_id,
    contactId,
    conversationId,
    messageId: insertedMessage?.id ?? null,
    channelSessionId: session.id,
    texto,
    nomeDoContato: notifyNameOf(p),
    requestId,
    origem: "waha_webhook",
  });

  // ── POR QUE NÃO SE EMITE `message.received` AQUI ────────────────────────────
  //
  // Porque o BANCO já emite. O gatilho `trg_messages_emit_event` roda AFTER
  // INSERT em `messages`, sem filtrar canal, e chama `fn_emit_message_event`.
  // Esta função emitia a SEGUNDA cópia — só neste canal.
  //
  // Medido em produção antes de sair: 805 mensagens com DOIS eventos deste lado
  // e 30 com UM do outro. Os quatro consumidores registrados rodavam nas duas
  // linhas, então cada mensagem daqui era classificada duas vezes pelo modelo de
  // sentimento (duas chamadas pagas), a automação do usuário disparava duas
  // vezes, e a chave de idempotência do follow-up não protegia porque inclui o
  // id da LINHA de evento — que é diferente nas duas.
  //
  // O critério de aceite escrito em `docs/stories/epics/EPIC-03-inbox-messaging.md`
  // já dizia "2 events 'message.received'? NÃO — só 1". O duplicado gêmeo, o de
  // leads, foi aposentado na migration 0043; este passou despercebido porque a
  // guarda de `entity_kind` não separa os dois emissores (ambos usam "message").
  //
  // Quem precisar do preview do corpo: ele está na própria linha de `messages`,
  // alcançável pelo `message_id` que o gatilho manda.
  if (insertedMessage?.id) {
    const inboundMessageId = insertedMessage.id;
    if (mediaUrlOf(p)) {
      admin
        .rpc("emit_event" as never, {
          p_event_type: "media.persist_requested",
          p_entity_kind: "message",
          p_entity_id: inboundMessageId,
          p_payload: { message_id: inboundMessageId, conversation_id: conversationId },
          p_metadata: { source: "waha_webhook", request_id: requestId },
          p_organization_id: session.organization_id,
        } as never)
        .then(({ error }) => {
          if (error) console.error("[waha.ingest] emit media.persist_requested failed", error.message);
        });
    }
  }
}

/**
 * Esconde do cliente os comandos de controle (`#on`/`#off`).
 *
 * O operador digita o comando no MESMO chat do cliente — o celular dele é o
 * número do bot —, então sem revogar o cliente recebe literalmente "#off".
 * `DELETE .../messages/{id}` com `fromMe: true` é "apagar para todos" no WAHA.
 *
 * BEST-EFFORT de propósito: a mensagem JÁ está gravada e o efeito (pausar/ligar)
 * JÁ foi aplicado quando chegamos aqui. Falhar em revogar só deixa o comando
 * visível — não pode derrubar a ingestão nem desfazer a decisão.
 */
async function revogarComando(
  session: Session,
  chatId: string,
  messageId: string | undefined,
): Promise<void> {
  if (!messageId) return;
  const sessionName = session.waha_session_name;
  if (!sessionName) return;
  const client = getWahaClient();
  if (!client) return;
  try {
    await client.deleteMessage(sessionName, chatId, messageId);
  } catch (err) {
    logger.warn("[waha.ingest] não consegui revogar o comando do celular", {
      organization_id: session.organization_id,
      message_id: messageId,
      detail: err instanceof Error ? err.message.slice(0, 160) : "erro",
    });
  }
}

/**
 * fromMe=true: operador respondeu direto do WhatsApp dele (não pelo composer).
 * Contato = destinatário (`to`). `from` é o próprio número do operador — nunca
 * vira contato. Registrado como outbound p/ o operador ver o histórico completo.
 */
async function handleOutboundFromUserPhone(
  admin: Admin,
  session: Session,
  p: WahaPayload,
  requestId: string,
): Promise<void> {
  // Idem: o eco da reação que o operador fez pelo celular também chega aqui.
  if (ehReacao(p)) return;
  // De onde sai o chat, em ordem de confiança:
  //   1. `to`  — o WEBJS manda; é o destinatário explícito.
  //   2. o id  — `{fromMe}_{chatId}_{bareId}` carrega o chat em qualquer engine.
  //   3. `from`— no NOWEB, mensagem fromMe traz o CHAT em `from` (não o número
  //              do operador, como acontece no WEBJS).
  //
  // O NOWEB (engine padrão do kit) **não manda `to`** aqui. Com `p.to ?? ""` o
  // chatId ficava vazio e a guarda abaixo descartava a mensagem em silêncio —
  // toda mensagem que o dono digitava no celular sumia do CRM, enquanto as
  // enviadas pelo composer e pela IA apareciam (essas nascem no banco antes do
  // webhook, então não dependiam deste caminho). O sintoma era "respondi pelo
  // celular e o CRM não mostra", sem nenhum erro em log: o webhook devolvia 200.
  const chatId = p.to ?? chatIdFromWaMessageId(p.id ?? "") ?? p.from ?? "";
  const parsed = parseChatId(chatId);
  // Grupo NÃO sai aqui: ele segue até o dedup do eco, logo abaixo, e só então
  // desvia. A resposta que o atendente mandou pela inbox volta por este webhook
  // como `fromMe`, e só o dedup por `external_id` a reconhece como nossa.
  const grupo = grupoDoEnvio(p, chatId);
  if (!p.id) return;
  if (!bodyOf(p) && !mediaUrlOf(p) && !p.hasMedia) return;
  // Idem inbound. Aqui o caso que mais dói é o chatId vazio: é literalmente o
  // defeito do #108 — mensagem que o dono digitou no celular sem `to`, sem id
  // composto e sem `from`. Se voltar a acontecer por um formato novo, agora sai
  // um evento em vez de silêncio.
  //
  // A metade `!chatId` da guarda anterior sai daqui junto: ela era condição
  // MORTA (varri 12 valores de `to` e nenhum a disparava, porque o único falsy
  // já era classificado como grupo uma linha acima) e voltaria a viver como
  // duplicata desta guarda, descartando calado justamente o caso que se quer ver.
  //
  // Grupo pula as duas guardas de endereço: ele não é endereçável como pessoa
  // (e não é anomalia — não emite aviso), e o número interno de avisos é sempre
  // uma pessoa.
  if (!grupo && !ehEnderecavel(parsed)) {
    await avisarChatNaoReconhecido(admin, session.organization_id, session.id, chatId, "outbound");
    return;
  }

  // ── O NÚMERO INTERNO DE AVISOS NÃO VIRA ATENDIMENTO ─────────────────────
  //
  // ANTES do dedup por `external_id` e do `upsertContact`. O aviso sai por
  // TRANSPORTE DIRETO e não grava linha em `messages`, então o reconhecimento
  // de eco não o reconhece como nosso — sem este corte, o próprio aviso que
  // acabou de sair voltaria pelo webhook, viraria conversa com o número do
  // plantão e ainda chamaria `pausarIaPorAtendimentoManual` no fim.
  if (!grupo && (await ehNumeroInternoDeAviso(admin, session.organization_id, parsed))) {
    await registrarMensagemIgnorada(admin, session.organization_id, {
      direction: "outbound",
      sessionId: session.id,
    });
    return;
  }

  // ECO DO PRÓPRIO ENVIO — não duplicar.
  //
  // Toda mensagem que o CRM manda (composer ou IA) volta pelo webhook como
  // `fromMe=true`. O SELECT abaixo é CHECK-THEN-ACT — leitura e depois
  // escrita, sem transação —, então ele só enxerga o mundo de ANTES: se o
  // envio carimbar o `external_id` nesse intervalo, o SELECT não vê e o INSERT
  // roda solto. Fechar a janela é trabalho do `unique (organization_id,
  // external_id)` + da captura do `23505` que este mesmo handler já faz — a
  // mesma rede do inbound.
  //
  // Mas o unique só age se os DOIS lados gravarem a MESMA string. É o que
  // estava errado: o envio grava o id "bare" (`3EB0…`) e este eco chegava com
  // o composto (`true_<chat>_3EB0…`). Strings distintas, nenhuma colisão,
  // `23505` nunca disparava — e nascia a segunda linha com a mesma frase.
  //
  // Por isso o INSERT lá embaixo grava `bare`, não `p.id`: a forma canônica, a
  // mesma que o envio grava e a mesma que `handleAck` e `wahaEchoExternalIds`
  // (que traz o bare nos candidatos) já consultam. `tests/unit/
  // dedup-external-id-waha.test.ts` é a catraca: reprova com o id cru.
  //
  // Antes isto não aparecia por acidente: sem `to`, esta função voltava cedo e
  // o eco era descartado junto com as mensagens legítimas do celular. Ao
  // consertar aquele caminho, a duplicação ficou exposta.
  //
  // Mesmo par de candidatos que o `handleAck` usa — cobre NOWEB (bare) e WEBJS
  // (full) sem depender do engine.
  const bare = bareWaMessageId(p.id);
  const idCandidates = bare === p.id ? [p.id] : [p.id, bare];
  const { data: jaRegistrada } = await admin
    .from("messages")
    .select("id")
    .eq("organization_id", session.organization_id)
    .in("external_id", idCandidates)
    .limit(1)
    .maybeSingle();
  if (jaRegistrada) return; // nasceu no envio; quem atualiza o status é o ack

  // O desvio de GRUPO mora aqui, DEPOIS do dedup do eco e ANTES de qualquer
  // efeito da conversa individual (contato, pausa da IA, audit).
  //
  // O eco AINDA EM VOO (linha nossa sem `external_id`) não é recusado aqui, de
  // propósito, igual à conversa individual: `ehEcoDeEnvioNosso` decide só o
  // silêncio da IA, nunca o INSERT — "quem reaproveitar esta condição para pular
  // o INSERT reabre o #108" (ver o bloco no fim desta função).
  if (grupo) {
    await ingerirMensagemDeGrupo(admin, session, p, grupo, "outbound");
    return;
  }

  // fromMe: o pushName do payload é o do OPERADOR, não do destinatário —
  // repassá-lo batizaria o contato do cliente com o nome da loja (e o
  // `coalesce` do fn_upsert_wa_contact congelaria o nome errado).
  //
  // O TELEFONE, ao contrário, vai: aqui `_data.key.remoteJid` é o chat do
  // DESTINATÁRIO, então `remoteJidAlt` é o número do cliente, não o da loja.
  // Medido na produção — inbound 56/56 e outbound 20/20 trazem o campo, e as
  // amostras de outbound mostram o número do cliente. Nome e telefone vêm de
  // lugares diferentes do mesmo payload, e só um deles inverte no envio.
  const contactId = await upsertContact(
    admin,
    session.organization_id,
    parsed,
    chatId,
    null,
    telefoneAlternativoDe(p),
  );
  if (!contactId) return;
  const conversationId = await upsertConversation(admin, session.organization_id, contactId, session.id);
  if (!conversationId) return;

  // Comando de controle vindo do celular (`#on`/`#off`). Só a mensagem INTEIRA
  // conta (ver `lib/escalacao/comando-de-canal.ts`). Reconhecer não é aplicar:
  // quem decide se vale é o interruptor do agente, lá embaixo.
  const comando = lerComandoDeControle(bodyOf(p));
  const pino = localizacaoDe(p);

  const now = new Date().toISOString();
  const { data: insertedOutbound, error: insertErr } = await admin
    .from("messages")
    .insert({
      organization_id: session.organization_id,
      conversation_id: conversationId,
      channel_session_id: session.id,
      contact_id: contactId,
      external_id: bare,
      type: resolveMessageType(p),
      direction: "outbound",
      status: "sent",
      ack: p.ack ?? null,
      body: bodyOf(p),
      media_url: mediaUrlOf(p),
      media_mime: mediaMimeOf(p),
      sent_via: "external_device",
      sent_at: dataDoTimestamp(p.timestamp, now),
      metadata: { raw_type: p.type, fromMe: true, ...(pino ? { location: pino } : {}) },
    })
    .select("id")
    .maybeSingle();
  if (insertErr && insertErr.code !== "23505") {
    lancarFalhaDeIngestao("messages.insert outbound", insertErr);
  }
  if (insertErr?.code === "23505") {
    // Mesma razão do inbound: dedup é esperado, invisível não.
    logger.info("waha.ingest: outbound ja ingerido, dedup por external_id", {
      organization_id: session.organization_id,
      // A forma GRAVADA — é ela que a linha existente carimpa e que o grep por
      // `external_id` tem de achar; `p.id` é só o que o webhook entregou.
      external_id: bare,
      direcao: "outbound",
    });
    return;
  }

  await markConversation(admin, session.organization_id, conversationId, "outbound", previewFromMessage(p), now);

  // ── CONTROLE DO AUTOMÁTICO NESTA CONVERSA ─────────────────────────────────
  //
  // Três desfechos para uma mensagem `fromMe` que NÃO é eco:
  //   - `#off`         → pausa DURÁVEL (só `#on` ou a tela do CRM religam)
  //   - `#on`          → devolve o atendimento à IA (limpa as 3 travas)
  //   - mensagem normal → pausa (uma pessoa assumiu pelo celular)
  // Os dois comandos e a pausa DURÁVEL da mensagem normal só existem para o
  // agente que ligou "Comandos pelo celular". Desligado (o padrão), nada muda:
  // `#on`/`#off` são texto comum e a pausa tem prazo (`PRAZO_DO_SILENCIO_MS`).
  //
  // ⚠️ A GUARDA DE ECO VEM PRIMEIRO, e a ordem importa. O eco de um envio nosso
  // (composer/IA) chega por este mesmo caminho com `fromMe`, e não pode ser lido
  // como comando nem como "humano assumiu". O `jaRegistrada` acima NÃO basta: o
  // envio grava a linha ANTES de falar com o canal (`status='queued'`,
  // `external_id` NULL), e nessa janela o dedup não casa — o eco chega e esta
  // função concluía "humano assumiu". A tela mostrava "Automático pausado", um
  // estado legítimo que ninguém investiga. (issue #519, consertada no #521)
  //
  // As DUAS decisões que eram uma só se separam aqui, e em direções OPOSTAS de
  // propósito:
  //   gravar a linha   -> tolerante (na dúvida grava; perder mensagem é pior que
  //                                  duplicar — é o #108, que já custou caro)
  //   mexer no automa. -> ESTRITO   (na dúvida NÃO age; calar/ligar a IA por
  //                                  engano é pior que não agir)
  // Quem reaproveitar esta condição para pular o INSERT reabre o #108.
  const ehEco = await ehEcoDeEnvioNosso(admin, session.organization_id, conversationId, p);
  let comandoAplicado: typeof comando = null;
  if (!ehEco) {
    let revogar = true;
    // C-076: o interruptor é do agente que atende ESTA conversa
    // (`ai_agents.config.aceita_comandos_celular`, ligado na tela). FAIL-CLOSED:
    // falha de leitura ⇒ desligado ⇒ o comportamento de antes do recurso.
    const aceita = await agenteAceitaComandoDeCelular(admin, session.organization_id, conversationId);
    comandoAplicado = aceita ? comando : null;
    if (comandoAplicado === "off") {
      await pausarIaDuravelmente(admin, {
        organizationId: session.organization_id,
        conversationId,
        canal: "waha",
        motivo: MOTIVO_COMANDO_OFF,
      });
    } else if (comandoAplicado === "on") {
      const devolucao = await devolverAtendimentoAoAgente(
        {
          supabase: admin,
          organizationId: session.organization_id,
          actor: { type: "webhook_source", id: session.id },
          requestId,
        },
        { conversationId },
      );
      if (!devolucao.ok) {
        // O `#on` fica VISÍVEL no chat: é o único sinal de que o atendente
        // precisa repetir (ou devolver pela tela).
        revogar = false;
        logger.warn("waha.ingest: #on do celular nao devolveu o atendimento ao agente", {
          organization_id: session.organization_id,
          conversation_id: conversationId,
          erro: devolucao.erro,
          detalhe: devolucao.detalhe,
        });
      }
    } else {
      await pausarIaPorAtendimentoManual(admin, {
        organizationId: session.organization_id,
        conversationId,
        canal: "waha",
        duravel: aceita,
      });
    }
    // O comando não é fala de atendimento: esconde do cliente depois de aplicar.
    if (comandoAplicado && revogar) await revogarComando(session, chatId, p.id);
  }

  await audit({
    action: "message.sent",
    organizationId: session.organization_id,
    resourceType: "message",
    requestId,
    metadata: {
      conversation_id: conversationId,
      type: p.type,
      external_id: p.id,
      from_user_phone: true,
      ...(comandoAplicado ? { control_command: comandoAplicado } : {}),
    },
  });

  if (insertedOutbound?.id && mediaUrlOf(p)) {
    admin
      .rpc("emit_event" as never, {
        p_event_type: "media.persist_requested",
        p_entity_kind: "message",
        p_entity_id: insertedOutbound.id,
        p_payload: { message_id: insertedOutbound.id, conversation_id: conversationId },
        p_metadata: { source: "waha_webhook", request_id: requestId },
        p_organization_id: session.organization_id,
      } as never)
      .then(({ error }) => {
        if (error) console.error("[waha.ingest] emit media.persist_requested failed", error.message);
      });
  }
}

async function handleAck(admin: Admin, session: Session, p: WahaPayload): Promise<void> {
  if (!p.id) return;
  const ack = p.ack ?? 0;
  const status = ackToStatus(ack);
  const now = new Date().toISOString();

  const update: Record<string, unknown> = { ack, status };
  if (ack >= 2) update.delivered_at = now;
  if (ack >= 3) update.read_at = now;

  // O ack do WAHA 2026.x vem como `{fromMe}_{chatId}_{bareId}`. O NOWEB grava
  // `external_id` = bareId (id interno), o WEBJS grava o `_serialized` completo.
  // Casar as duas formas cobre ambos os engines sem tocar no external_id de
  // inbound (que é full e sustenta o dedup 23505).
  const bare = bareWaMessageId(p.id);
  const candidates = bare === p.id ? [p.id] : [p.id, bare];
  // SÓ AVANÇA: os acks podem chegar fora de ordem, e um "entregue" atrasado
  // desfazia a "lida". Erro (-1) só vale para o que ainda não foi entregue.
  const { error } = await admin
    .from("messages")
    .update(update)
    .eq("organization_id", session.organization_id)
    .in("external_id", candidates)
    .or(ack < 0 ? "ack.is.null,ack.lt.2" : ack === 0 ? "ack.lt.0" : `ack.is.null,ack.lt.${ack}`);
  if (error) lancarFalhaDeIngestao("messages.update ack", error);
}

interface SessionStatusRow extends Session {
  is_warmup_complete: boolean | null;
  warmup_started_at: string | null;
}

async function handleSessionStatus(
  admin: Admin,
  session: SessionStatusRow,
  p: WahaPayload,
): Promise<void> {
  const status = (p.status ?? "").toUpperCase() || null;
  if (!status) return;
  const allowed = new Set(["STARTING", "SCAN_QR_CODE", "WORKING", "STOPPED", "FAILED"]);
  if (!allowed.has(status)) return;
  const now = new Date().toISOString();

  const update: Record<string, unknown> = { status, last_status_change_at: now };
  if (status === "WORKING" && session.warmup_started_at && !session.is_warmup_complete) {
    // Só `warmup_completed_at`: `is_warmup_complete` é `GENERATED ALWAYS AS
    // (warmup_completed_at IS NOT NULL)`, e atribuir a ela abortava o UPDATE
    // INTEIRO — inclusive o `status`, que nada tem a ver com warm-up. Ou seja: a
    // sessão que terminava o aquecimento parava de atualizar o próprio estado, e
    // o espelho do canal congelava sem erro visível.
    update.warmup_completed_at = now;
  }
  await admin.from("channel_sessions").update(update).eq("id", session.id);

  // ─── E agora alguém precisa SABER ────────────────────────────────────────
  //
  // Até aqui esta função gravava o estado numa coluna e não contava a ninguém.
  // Foi assim que uma desconexão real passou horas despercebida: o evento
  // chegou, a coluna atualizou, e o dono só descobriu ao estranhar que ninguém
  // escrevia. O estado certo no lugar que ninguém olha não vale nada.
  //
  // O apelido é buscado aqui, e não recebido: com dois números ligados, um aviso
  // que não diz QUAL conexão caiu obriga o operador a adivinhar. É uma consulta
  // a mais num evento raro — status muda algumas vezes por dia, não por minuto.
  const { data: apelidoRow } = await admin
    .from("channel_sessions")
    .select("display_name, phone_number")
    .eq("id", session.id)
    .maybeSingle();

  await sincronizarSaudeDaConexao(
    admin,
    { id: session.id, organization_id: session.organization_id, status },
    // Veio do próprio transporte: se ele conseguiu nos contar, está alcançável.
    { reachable: true, status, detail: null },
    (apelidoRow?.display_name as string | null) ??
      (apelidoRow?.phone_number as string | null) ??
      "sem nome",
  );
}

/**
 * Muda a mensagem ALVO de uma edição ou de um "apagar para todos".
 *
 * A do cliente está gravada com o id composto (`false_<chat>_<id>`), a nossa só
 * com a cauda, e o evento pode trazer qualquer um dos dois: casar só pela cauda
 * nunca achava a mensagem do cliente. Como na reação (`gravarReacaoDeMensagem`):
 * primeiro as formas exatas; se nenhuma casar, pelo final do id.
 */
async function mudarMensagemAlvo(
  admin: Admin,
  session: Session,
  p: WahaPayload,
  alvo: string,
  mudanca: Record<string, unknown>,
): Promise<void> {
  const emGrupo = p.from?.endsWith("@g.us") === true;
  // Em grupo o id composto termina no participante, e não no id da mensagem.
  const cauda = emGrupo && alvo.includes("_") ? alvo : bareWaMessageId(alvo);
  const autor = primeiroTexto(p.participant, p.author, p._data?.key?.participant);
  const formas = new Set([alvo, cauda]);
  for (const chat of [p.from, p.to]) {
    if (!chat?.includes("@")) continue;
    for (const lado of ["false", "true"]) {
      formas.add(`${lado}_${chat}_${cauda}`);
      if (emGrupo && autor) formas.add(`${lado}_${chat}_${cauda}_${autor}`);
    }
  }
  const escrever = () =>
    admin
      .from("messages")
      .update(mudanca)
      .eq("organization_id", session.organization_id);
  const exata = await escrever().in("external_id", [...formas]).select("id");
  if (exata.error) lancarFalhaDeIngestao("messages.update alvo", exata.error);
  // Abaixo de 16 caracteres o LIKE casaria outra mensagem por coincidência.
  if ((exata.data ?? []).length > 0 || !/^[A-Za-z0-9]{16,}$/.test(cauda)) return;
  const peloFinal = await escrever().like("external_id", `%\\_${cauda}`).select("id");
  if (peloFinal.error) lancarFalhaDeIngestao("messages.update alvo", peloFinal.error);
}

/**
 * O autor editou a mensagem no aplicativo.
 *
 * O corpo é SOBRESCRITO, e não versionado: o que o CRM mostra tem que ser o que
 * o cliente vê agora. Guardar as versões anteriores é outra feature (histórico
 * de edição), com tela e retenção próprias — fazê-la pela metade acumularia
 * dado pessoal num campo que ninguém mostra e que a anonimização não conhece.
 *
 * `editedMessageId` é o id da mensagem ORIGINAL; o `id` do payload é o do
 * evento de edição. Casar pelo `id` não acharia nada — e o silêncio pareceria
 * "funcionou", que é exatamente o modo de falha que este arquivo já pagou caro
 * em outros lugares.
 */
async function handleMessageEdited(
  admin: Admin,
  session: Session,
  p: WahaPayload,
): Promise<void> {
  const alvo = p.editedMessageId ?? "";
  const corpo = typeof p.body === "string" ? p.body : null;
  if (!alvo || corpo === null) return;

  await mudarMensagemAlvo(admin, session, p, alvo, { body: corpo, edited_at: new Date().toISOString() });
}

/**
 * O autor apagou a mensagem ("apagar para todos").
 *
 * A linha NÃO é removida: sumir com ela apagaria o contexto das vizinhas — uma
 * resposta passaria a responder ao nada — e o histórico de quem atendeu. O
 * corpo também não é limpo aqui: quem decide o que mostrar é a tela, e apagar o
 * texto no banco impediria o próprio atendente de entender, depois, o que tinha
 * sido combinado antes do arrependimento.
 */
async function handleMessageRevoked(
  admin: Admin,
  session: Session,
  p: WahaPayload,
): Promise<void> {
  const alvo = p.revokedMessageId ?? "";
  if (!alvo) return;

  await mudarMensagemAlvo(admin, session, p, alvo, { revoked_at: new Date().toISOString() });
}

/**
 * Quem REAGIU — a chave que a remoção usa para apagar SÓ o gesto deste autor.
 * Em grupo o autor vem no `participant`; no 1:1 é o `from`. Em `fromMe` o autor
 * é sempre o número conectado: a etiqueta `me` o identifica.
 */
function autorDaReacao(p: WahaPayload): string | null {
  if (p.fromMe === true) return "me";
  return primeiroTexto(p.participant, p.from);
}

/**
 * `message.reaction` — a reação vira linha LIGADA ao alvo, e nada mais (vindo
 * do produto original). Não carimba a conversa (última mensagem, janela de 24h,
 * não lidas), não aplica os efeitos de entrada (opt-out, lead, agente) e não
 * audita `message.received`: um 👍 não é fala. Falha de banco sobe como
 * transitória (503) e o WAHA reentrega — seguro, porque a idempotência é pela
 * chave externa da própria reação.
 */
async function handleReaction(admin: Admin, session: Session, p: WahaPayload): Promise<void> {
  const miolo = objetoSimples(p.reaction);
  const alvoId = textoNaoVazio(miolo?.messageId);
  const externalId = textoNaoVazio(p.id);
  const autor = autorDaReacao(p);
  if (!externalId || !alvoId || !autor) {
    logger.warn("waha.ingest: reação sem id de alvo ou sem autor — descartada", {
      organization_id: session.organization_id,
      external_id: externalId,
      alvo: alvoId,
    });
    return;
  }
  const chat = p.to ?? chatIdFromWaMessageId(externalId) ?? p.from ?? "";
  const cauda = bareWaMessageId(alvoId);
  const desfecho = await gravarReacaoDeMensagem(admin as unknown as SupabaseClient, {
    organizationId: session.organization_id,
    channelSessionId: session.id,
    externalId,
    alvoExternalId: alvoId,
    candidatosDoAlvo: wahaEchoExternalIds(alvoId, chat),
    // Abaixo de 16 caracteres o LIKE casaria outra mensagem por coincidência.
    sufixoDoAlvo: cauda.length >= 16 ? `_${cauda}` : null,
    // `text` vazio é a REMOÇÃO do gesto.
    emoji: typeof miolo?.text === "string" ? miolo.text.trim() : null,
    author: autor,
    direction: p.fromMe === true ? "outbound" : "inbound",
    sentAt: dataDoTimestamp(p.timestamp, new Date().toISOString()),
    sentVia: "external_device",
    canal: "waha",
  });
  if (desfecho.status === "falha") {
    lancarFalhaDeIngestao("messages.insert reaction", {
      code: desfecho.codigo ?? undefined,
      message: desfecho.motivo,
    });
  }
}

/**
 * O VOTO NUMA ENQUETE do menu do chatbot (`poll.vote`, `lib/channels/enquete.ts`).
 *
 * O voto vira uma mensagem do contato com o TEXTO da opção tocada: o chatbot já
 * reconhece opção pelo texto, e a equipe vê na conversa o que o cliente
 * escolheu. A partir do INSERT, tudo é o caminho de uma mensagem comum (o banco
 * emite `message.received`, e o drain entrega ao chatbot antes da IA).
 *
 * ─── A conversa vem da ENQUETE, não do remetente ────────────────────────────
 *
 * Quem votou pode chegar como `@lid` sem o telefone ao lado, e resolver o
 * contato por aí arriscaria criar um contato repetido. A enquete foi enviada
 * POR NÓS: a linha dela em `messages` já sabe a conversa e o contato. Voto em
 * enquete que não está lá (mandada pelo celular, de outra conversa) é ignorado
 * — e o texto só vale se for uma das opções que aquela enquete ofereceu.
 */
const votoDeEnqueteSchema = z.looseObject({
  vote: z.looseObject({
    id: z.string().min(1),
    fromMe: z.boolean().nullish(),
    selectedOptions: z.array(z.string()).nullish(),
    timestamp: z.number().nullish(),
  }),
  poll: z.looseObject({ id: z.string().min(1) }),
});

async function handlePollVote(admin: Admin, session: Session, p: WahaPayload, requestId: string): Promise<void> {
  const lido = votoDeEnqueteSchema.safeParse(p);
  if (!lido.success) return;
  const { vote, poll } = lido.data;
  // Nosso próprio voto (o dono tocou no celular) não é resposta do cliente.
  if (vote.fromMe === true) return;
  // Enquete de uma resposta só: o primeiro é o voto. Vazio = o contato DESMARCOU.
  const escolha = (vote.selectedOptions ?? [])[0]?.trim() ?? "";
  if (!escolha) return;

  const candidatos = [...new Set([poll.id, bareWaMessageId(poll.id)])];
  const { data: enquete, error: erroDaEnquete } = await admin
    .from("messages")
    .select("id, conversation_id, contact_id, metadata")
    .eq("organization_id", session.organization_id)
    .eq("channel_session_id", session.id)
    .eq("direction", "outbound")
    .in("external_id", candidatos)
    .limit(1)
    .maybeSingle();
  if (erroDaEnquete) lancarFalhaDeIngestao("messages.select poll", erroDaEnquete);
  const opcoes = escolhasDoEnvio(enquete?.metadata)?.opcoes ?? [];
  if (!enquete?.conversation_id || !enquete.contact_id || !opcoes.some((o) => o.trim() === escolha)) {
    logger.info("waha.ingest: voto em enquete que não é do menu — ignorado", {
      organization_id: session.organization_id,
      enquete_conhecida: Boolean(enquete),
    });
    return;
  }

  // O voto só vale enquanto o chatbot ESPERA uma resposta nesta conversa. Um
  // toque numa enquete antiga, com o fluxo já encerrado, cairia no agente de
  // IA como mensagem solta — e a opção "Cancelar" viraria, para ele, pedido de
  // parar (auditoria de 20/12, run-8).
  const { data: esperando, error: erroDaSessao } = await admin
    .from("chatbot_sessions")
    .select("id")
    .eq("organization_id", session.organization_id)
    .eq("conversation_id", enquete.conversation_id)
    .eq("status", "waiting_input")
    .limit(1)
    .maybeSingle();
  if (erroDaSessao) lancarFalhaDeIngestao("chatbot_sessions.select poll", erroDaSessao);
  if (!esperando) {
    logger.info("waha.ingest: voto numa enquete que o chatbot não espera mais — ignorado", {
      organization_id: session.organization_id,
      conversation_id: enquete.conversation_id,
    });
    return;
  }

  const now = new Date().toISOString();
  const quando = dataDoTimestamp(vote.timestamp ?? null, now);
  const { data: inserida, error: insertErr } = await admin
    .from("messages")
    .insert({
      organization_id: session.organization_id,
      conversation_id: enquete.conversation_id,
      channel_session_id: session.id,
      contact_id: enquete.contact_id,
      // O id do VOTO, que é uma mensagem própria do WhatsApp: trocar de voto
      // gera outro id (outra resposta), e a reentrega do mesmo voto deduplica.
      external_id: vote.id,
      type: "text",
      direction: "inbound",
      status: "delivered",
      body: escolha,
      sent_via: "external_device",
      sent_at: quando,
      delivered_at: now,
      metadata: { raw_type: "poll_vote", voto_da_enquete: { mensagem_id: enquete.id } },
    })
    .select("id")
    .maybeSingle();
  if (insertErr?.code === "23505") {
    // A reentrega do MESMO voto: não duplica a resposta nem acorda o chatbot de
    // novo. Sai com registro, como os outros caminhos de dedup deste arquivo —
    // silêncio aqui teria a mesma cara de um voto perdido.
    logger.info("waha.ingest: voto da enquete ja ingerido, dedup por external_id", {
      organization_id: session.organization_id,
      conversation_id: enquete.conversation_id,
      external_id: vote.id,
      direcao: "inbound",
    });
    return;
  }
  if (insertErr) lancarFalhaDeIngestao("messages.insert poll vote", insertErr);

  await markConversation(admin, session.organization_id, enquete.conversation_id, "inbound", escolha, quando);
  await audit({
    action: "message.received",
    organizationId: session.organization_id,
    resourceType: "message",
    requestId,
    metadata: { conversation_id: enquete.conversation_id, type: "poll_vote", external_id: vote.id },
  });
  await aplicarEfeitosPosEntrada(admin, {
    organizationId: session.organization_id,
    contactId: enquete.contact_id,
    conversationId: enquete.conversation_id,
    messageId: inserida?.id ?? null,
    channelSessionId: session.id,
    texto: escolha,
    nomeDoContato: null,
    requestId,
    origem: "waha_webhook",
    escolhaDeMenu: true,
  });
}

/**
 * Roteador único de eventos WAHA. Os dois route handlers convergem aqui após
 * resolver a sessão e validar HMAC.
 */
export async function dispatchWahaEvent(
  admin: Admin,
  session: SessionStatusRow,
  envelope: WahaEnvelope,
  requestId: string,
): Promise<void> {
  const eventType = envelope.event ?? "unknown";
  const payload: WahaPayload = envelope.payload ?? {};

  if (eventType === "message" || eventType === "message.any") {
    if (payload.fromMe) {
      await handleOutboundFromUserPhone(admin, session, payload, requestId);
    } else {
      await handleInbound(admin, session, payload, requestId);
    }
  } else if (eventType === "message.ack") {
    await handleAck(admin, session, payload);
  } else if (eventType === "message.edited") {
    await handleMessageEdited(admin, session, payload);
  } else if (eventType === "message.revoked") {
    await handleMessageRevoked(admin, session, payload);
  } else if (eventType === "message.reaction") {
    await handleReaction(admin, session, payload);
  } else if (eventType === "poll.vote") {
    await handlePollVote(admin, session, payload, requestId);
  } else if (eventType === "session.status" || eventType === "state.change") {
    await handleSessionStatus(admin, session, payload);
  }
}
