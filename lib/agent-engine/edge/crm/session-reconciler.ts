/**
 * Watchdog de sessão (Fase 4A-2) — o pedaço do Vendaval que ficou de fora do
 * porte e cuja falta causou o incidente real das mensagens presas: o webhook
 * session.status se perde num restart e o espelho `channel_sessions` diverge do
 * WAHA real; como o envio exige WORKING no espelho, respostas ficam `queued`
 * para sempre.
 *
 * Três deveres, um tick:
 *   1. RECONCILIADOR: lê o status REAL das sessões na API do WAHA e corrige o
 *      espelho quando divergir (a fonte da verdade do status é o WAHA);
 *   2. RETOMA: sessão STOPPED que ainda é nossa (não arquivada) volta a subir.
 *      Restart de container, OOM e sono do Docker deixam a credencial no disco
 *      e a sessão parada — o envio exige WORKING, então inbound e auto-resposta
 *      morrem até alguém clicar Reconectar. FAILED não entra: pode ser banimento,
 *      e religar sozinho piora; SCAN_QR_CODE também não — tem gente no celular.
 *   3. REDRIVE: mensagem presa em `queued` (número fora do ar) cuja sessão voltou a
 *      WORKING é reenviada, com espaçamento anti-rajada, e marcada `sent`. Entram
 *      as da IA, da automação e do sistema, e a mensagem AGENDADA por pessoa. O
 *      que esta fila garante:
 *        - **nunca duas vezes**: a linha é reservada (`MARCA_DO_VIGIA`) antes de
 *          falar com o canal; reserva sem desfecho vira falha, não reenvio;
 *        - **nada velho**: passou de `REDRIVE_IDADE_MAXIMA_MS`, a pessoa é avisada
 *          em vez de o cliente receber uma resposta fora de hora;
 *        - **a proteção do número vale aqui**: horário, teto diário e espaçamento;
 *        - **nenhuma empresa trava a outra**: a vaga roda por organização;
 *        - **foto não vira legenda**: tudo que não é texto simples sai pelo mesmo
 *          `sendMessageHandler` do envio normal.
 *
 * Regra dura nº 4 respeitada: message-plane nunca fala com o WAHA — este módulo
 * é o WATCHDOG (admin-plane), o único lugar do engine autorizado a falar com o
 * WAHA diretamente (o envio normal segue via sendMessageHandler).
 */
import type pg from 'pg';

import { chatIdFromWaMessageId, parseWahaMessageId, wahaEchoExternalIds } from '@/lib/waha/message-id';
import { chatIndividualDaMensagem, chatSegueNaFicha } from '@/lib/waha/ultima-recebida';
import { lerNumerosDeTeste, numeroPodeTestar, preGoLiveAtivo } from '@/lib/ai/elegibilidade/pre-go-live';

import { sendMessageHandler } from '@/app/api/v1/messages/_handler';
import { concluirAgendadasDaFila } from '@/lib/agendadas/executar';
import type { Actor } from '@/lib/api/handlers/types';
import { ApiError } from '@/lib/api/types';
import { escolhasDoEnvio } from '@/lib/channels/escolhas';
import { MARCA_DO_VIGIA } from '@/lib/messaging/reenvio';
import { createAdminClient } from '@/lib/supabase/admin';

import type { Logger } from '../../obs/logger';
import { decidePacing } from '../../pacing/engine';
import { loadChannelKnobs, loadPacingState, recordSend } from '../../pacing/store';

export interface WatchdogConfig {
  wahaBaseUrl: string;
  wahaApiKey: string;
  /** intervalo do tick (knob WATCHDOG_INTERVAL_MS) */
  intervalMs: number;
  /** idade mínima de uma queued para redrive — evita corrida com o insert do handler */
  redriveMinAgeMs: number;
  /** teto de redrives por tick (anti-rajada) */
  redriveBatchSize: number;
  /** espaçamento entre redrives (base + jitter) */
  redriveSpacingMs: number;
  /** idade em que a presa vira falha visível em vez de sair atrasada */
  redriveMaxAgeMs?: number;
  /** relógio da janela de envio — injetável no teste */
  agora?: () => Date;
  /** o envio completo (mídia, cartão, menu, citação) — injetável no teste */
  enviarCompleto?: (m: QueuedRow) => Promise<DesfechoDoEnvioCompleto>;
}

/**
 * Seis horas: cobre uma queda de conexão comum e ainda chega no mesmo assunto.
 * Mais que isso, o cliente recebe uma resposta que ninguém espera mais.
 */
export const REDRIVE_IDADE_MAXIMA_MS = 6 * 60 * 60 * 1000;

/** Reserva sem desfecho há mais que isto = o processo morreu no meio do envio. */
const RESERVA_VENCIDA_MS = 5 * 60 * 1000;

/** Até quando a linha espera a proteção do número (horário, teto do dia). ISO-8601 em UTC. */
const MARCA_DE_ESPERA = 'reenvio_adiado_ate';

export interface DesfechoDoEnvioCompleto {
  status: string;
  error_code?: string | null;
  error_message?: string | null;
}

interface WahaSession {
  name: string;
  status: string;
}

/**
 * Só STOPPED: a credencial no disco ainda vale e o start a reaproveita.
 * FAILED pode ser banimento — religar sozinho é o que o vigia de saúde recusa.
 * SCAN_QR_CODE tem alguém no celular; STARTING já está subindo.
 */
export function deveRetomarSessao(status: string): boolean {
  return status.toUpperCase() === 'STOPPED';
}

async function startWahaSession(cfg: WatchdogConfig, name: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${cfg.wahaBaseUrl}/api/sessions/${encodeURIComponent(name)}/start`,
      {
        method: 'POST',
        headers: { 'X-Api-Key': cfg.wahaApiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(15_000),
      },
    );
    // 422/409 = já está subindo ou WORKING — o efeito que queremos.
    return res.ok || res.status === 422 || res.status === 409;
  } catch {
    return false;
  }
}

async function fetchWahaSessions(cfg: WatchdogConfig): Promise<WahaSession[] | null> {
  try {
    const res = await fetch(`${cfg.wahaBaseUrl}/api/sessions?all=true`, {
      headers: { 'X-Api-Key': cfg.wahaApiKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as WahaSession[];
    return Array.isArray(data) ? data : null;
  } catch {
    return null; // WAHA fora: tick pula (transiente) — nunca derruba o worker
  }
}

/** Corrige o espelho channel_sessions para o status REAL do WAHA e retoma STOPPED. */
export async function reconcileSessions(
  pool: pg.Pool,
  cfg: WatchdogConfig,
  log: Logger,
): Promise<number> {
  const sessions = await fetchWahaSessions(cfg);
  if (sessions === null) {
    log.warn('watchdog: WAHA indisponível — tick de reconciliação pulado', {});
    return 0;
  }
  let fixed = 0;
  for (const s of sessions) {
    const wahaStatus = (s.status ?? '').toUpperCase();
    // Arquivada não é nossa: a exclusão desloga o aparelho. Uma sessão STOPPED
    // órfã no transporte não pode voltar a receber mensagem num canal que a UI
    // já não mostra.
    const { rows: nossas } = await pool.query<{ id: string; status: string }>(
      // `to_jsonb(cs) ->> 'archived_at'` em vez de `cs.archived_at`, como em
      // `agent/followup-turn.ts:254` e pelo mesmo motivo: a coluna nasce na
      // migration 0106 e, num clone que subiu o código sem aplicá-la,
      // referenciá-la direto derruba o tick INTEIRO com 42703 — levando junto o
      // redrive das mensagens em fila, que roda depois desta função.
      `select cs.id, cs.status from channel_sessions cs
       where cs.waha_session_name = $1 and to_jsonb(cs) ->> 'archived_at' is null`,
      [s.name],
    );
    if (nossas.length === 0) continue;

    let nextStatus = wahaStatus;
    if (deveRetomarSessao(wahaStatus)) {
      const started = await startWahaSession(cfg, s.name);
      if (started) {
        nextStatus = 'STARTING';
        // O info sai só quando o espelho REALMENTE muda (logo abaixo, no
        // `returning`). Aqui ele sairia a cada tick de 60 s enquanto a sessão
        // continuasse parada — 1440 linhas por dia repetindo a mesma boa
        // notícia é o caminho mais curto para o operador parar de ler o log.
      }
    }

    const { rows } = await pool.query<{ id: string; status: string }>(
      `update channel_sessions
          set status = $2, updated_at = now()
        where waha_session_name = $1
          and to_jsonb(channel_sessions) ->> 'archived_at' is null
          and status is distinct from $2
       returning id, status`,
      [s.name, nextStatus],
    );
    for (const row of rows) {
      fixed += 1;
      log.warn('watchdog: espelho de sessão reconciliado com o WAHA real', {
        channel_session_id: row.id,
        waha_session: s.name,
        status: nextStatus,
      });
    }
  }
  return fixed;
}

export interface QueuedRow {
  id: string;
  organization_id: string;
  /** A limpeza do eco só procura na conversa da própria mensagem. */
  conversation_id: string;
  channel_session_id: string;
  /** Ficha da mensagem: a regra do telefone extra parte dela. */
  contact_id: string | null;
  sent_via: string;
  sent_by_user_id: string | null;
  type: string;
  body: string | null;
  media_url: string | null;
  media_storage_path: string | null;
  media_mime: string | null;
  media_size_bytes: string | number | null;
  reply_to_message_id: string | null;
  metadata: Record<string, unknown> | null;
  daily_message_limit: number | null;
  waha_session_name: string;
  wa_identity: string | null;
  wa_lid: string | null;
  phone_number: string | null;
  is_group: boolean;
  group_chat_id: string | null;
}

/**
 * chatId do WAHA a partir da identidade do contato — MESMA REGRA de
 * `resolveWahaChatId` (lib/waha/send.ts), e as duas precisam continuar iguais:
 * este caminho reenvia o que aquele deixou preso, e divergir aqui faria o
 * redrive mandar a mensagem para um endereço diferente do envio original.
 *
 * `wa_lid` na frente pelo motivo da 0122: `wa_identity` é GERADA com o telefone
 * antes do lid, então o contato @lid que ganhou número passa a bater na linha do
 * `phone:` e a conversa mudaria de canal no reenvio.
 *
 * `ultimoRecebido` é o chat da última mensagem recebida, só quando a ficha tem
 * telefone extra (`ultimaRecebidaDaFicha`). Vem logo depois do grupo, como em
 * `resolveWahaChatId`: sem isso o reenvio sairia pelo principal.
 */
function chatIdOf(m: QueuedRow, ultimoRecebido: string | null): string | null {
  if (m.is_group && m.group_chat_id) return m.group_chat_id;
  if (ultimoRecebido) return ultimoRecebido;
  if (m.wa_lid) return `${m.wa_lid}@lid`;
  if (m.wa_identity?.startsWith('lid:')) return `${m.wa_identity.slice(4)}@lid`;
  if (m.wa_identity?.startsWith('phone:+')) return `${m.wa_identity.slice(7)}@c.us`;
  if (m.phone_number) return `${m.phone_number.replace('+', '')}@c.us`;
  return null;
}

/**
 * O chat da última mensagem RECEBIDA da conversa, quando a ficha tem telefone
 * extra. MESMA REGRA de `chatIdDaUltimaRecebida` (lib/waha/ultima-recebida.ts),
 * em SQL, porque este processo tem só o `pg` cru. Ficha sem extra devolve null
 * depois de UMA consulta barata e a regra de sempre segue.
 *
 * Qualquer erro vira null com `warn`: o reenvio não pode parar por isso.
 */
async function ultimaRecebidaDaFicha(
  pool: pg.Pool,
  m: QueuedRow,
  log: Logger,
): Promise<string | null> {
  if (m.is_group || !m.contact_id) return null;
  try {
    const { rows: extras } = await pool.query<{ phone_number: string; wa_lid: string | null }>(
      `select phone_number, wa_lid from contact_phones
       where organization_id = $1 and contact_id = $2`,
      [m.organization_id, m.contact_id],
    );
    if (extras.length === 0) return null;
    const { rows: recebidas } = await pool.query<{ external_id: string | null }>(
      `select external_id from messages
       where organization_id = $1 and conversation_id = $2
         and direction = 'inbound' and external_id is not null
       order by created_at desc
       limit 1`,
      [m.organization_id, m.conversation_id],
    );
    const externalId = recebidas[0]?.external_id;
    if (!externalId) return null;
    const chat = chatIndividualDaMensagem(chatIdFromWaMessageId(externalId));
    if (!chat) return null;
    // `@lid` só vale se ainda estiver ligado à ficha (principal ou extra).
    const { rows: principal } = await pool.query<{ wa_lid: string | null }>(
      `select wa_lid from contacts where organization_id = $1 and id = $2`,
      [m.organization_id, m.contact_id],
    );
    const lids = [principal[0]?.wa_lid, ...extras.map((e) => e.wa_lid)];
    return chatSegueNaFicha(chat, [m.phone_number, ...extras.map((e) => e.phone_number)], lids)
      ? chat
      : null;
  } catch (err) {
    // Só a organização no log: o chat e o contato carregam telefone.
    log.warn('watchdog: endereço da última recebida indisponível; segue pela regra de hoje', {
      organization_id: m.organization_id,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 120),
    });
    return null;
  }
}

/**
 * Marca `sent` a mensagem que o WAHA acabou de aceitar.
 *
 * Devolve `true` quando o id NÃO pôde ser gravado porque o eco dela já o ocupa.
 * No WEBJS o eco grava o `_serialized`, exatamente a string que o envio devolve,
 * e o unique `(organization_id, external_id)` recusa uma segunda linha com o
 * mesmo id. Antes, essa recusa caía no `catch` do laço como "erro transiente —
 * mantida queued", e o cliente recebia a mesma mensagem de novo a cada tick — a
 * armadilha medida na issue #196 do ChatAI Online. Aqui a mensagem sai `sent` sem
 * o id, e quem o grava é `stampExternalIdAfterEcho`, depois que o eco sai.
 *
 * Qualquer outro erro sobe como antes: sem conseguir escrever no banco, não há
 * como marcar nada daqui.
 */
async function markRedriveSent(
  pool: pg.Pool,
  m: QueuedRow,
  externalId: string | null,
): Promise<boolean> {
  try {
    await pool.query(
      `update messages
       set status = 'sent', ack = 0,
           external_id = coalesce($2, external_id),
           metadata = (metadata - '${MARCA_DO_VIGIA}') || '{"redrive":"watchdog"}'::jsonb
       where id = $1 and organization_id = $3 and status = 'queued'`,
      [m.id, externalId, m.organization_id],
    );
    return false;
  } catch (err) {
    if ((err as { code?: unknown }).code !== '23505') throw err;
    await pool.query(
      `update messages
       set status = 'sent', ack = 0,
           metadata = (metadata - '${MARCA_DO_VIGIA}') || '{"redrive":"watchdog"}'::jsonb
       where id = $1 and organization_id = $2 and status = 'queued'`,
      [m.id, m.organization_id],
    );
    return true;
  }
}

/**
 * Apaga a linha que o webhook criou para o eco desta mensagem reenviada.
 *
 * O escopo é o mesmo, e deliberadamente estreito, da limpeza do envio normal:
 * mesma organização, mesma conversa, só o que veio do celular
 * (`external_device`) e nunca a própria linha. O id cru do WhatsApp pode colidir
 * entre mensagens diferentes; restringir à conversa mantém o estrago de uma
 * colisão no único lugar onde ela seria de fato esta mensagem.
 *
 * BLINDADO: a mensagem já saiu e já está `sent`. Não conseguir apagar deixa a
 * duplicata na tela, que é o mundo de antes desta função — deixar a exceção
 * subir faria o laço registrar como falha uma entrega que deu certo.
 */
async function removeRedriveEcho(
  pool: pg.Pool,
  m: QueuedRow,
  externalId: string,
  chatId: string,
  log: Logger,
): Promise<void> {
  try {
    await pool.query(
      `delete from messages
       where organization_id = $1
         and conversation_id = $2
         and sent_via = 'external_device'
         and external_id = any($3::text[])
         and id <> $4`,
      [m.organization_id, m.conversation_id, wahaEchoExternalIds(externalId, chatId), m.id],
    );
  } catch (err) {
    log.warn('watchdog: não consegui remover o eco da mensagem reenviada', {
      message_id: m.id,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 120),
    });
  }
}

/**
 * Grava o id que o eco ocupava, agora que o eco saiu.
 *
 * Sem o id, o `message.ack` do webhook nunca encontra a linha e a mensagem trava
 * em `sent`: sem entregue, sem lida. `external_id is null` garante que isto nunca
 * sobrescreve um id que outro caminho já gravou.
 *
 * BLINDADO pelo mesmo motivo de `removeRedriveEcho`. Se o eco não saiu (a remoção
 * falhou), o unique recusa de novo e a mensagem fica `sent` sem id: sem ack e com
 * a duplicata na tela — mas sem reenvio.
 */
async function stampExternalIdAfterEcho(
  pool: pg.Pool,
  m: QueuedRow,
  externalId: string,
  log: Logger,
): Promise<void> {
  try {
    await pool.query(
      `update messages set external_id = $2
       where id = $1 and organization_id = $3 and external_id is null`,
      [m.id, externalId, m.organization_id],
    );
  } catch (err) {
    log.warn('watchdog: mensagem reenviada ficou sem id — o eco ainda o ocupa', {
      message_id: m.id,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 120),
    });
  }
}

/**
 * Quais presas são deste vigia: o que a máquina mandou, e a mensagem AGENDADA por
 * uma pessoa, que ninguém está olhando sair. A digitada na tela fica de fora: quem
 * escreveu vê a falha e tem o "Tentar de novo".
 */
const E_DO_VIGIA = `(
  m.sent_via in ('ai', 'automation', 'system')
  or (m.sent_via = 'user' and exists (
    select 1 from mensagens_agendadas ag
     where ag.organization_id = m.organization_id and ag.conversation_id = m.conversation_id
       and ag.status = 'processando' and ag.id::text = m.metadata->>'agendada_id'))
)`;

/** O turno dono desta mensagem ainda vai cuidar dela? (`send_ledger.id` É o id da mensagem do motor) */
const jobDoMotor = (situacoes: string) => `exists (
  select 1 from send_ledger l
    join job_queue j on j.id = l.job_id and j.organization_id = l.organization_id
   where l.id = m.id and l.organization_id = m.organization_id and j.status in (${situacoes}))`;

interface Falhada {
  id: string;
  organization_id: string;
  conversation_id: string;
  contact_id: string | null;
  sent_via: string;
  phone_number: string | null;
  /** criada há menos de um dia: só esta vira aviso (a fila antiga de uma instalação parada, não) */
  recente: boolean;
}

const FALHADA = `m.id, m.organization_id, m.conversation_id, m.contact_id, m.sent_via,
  (select c.phone_number from contacts c where c.id = m.contact_id and c.organization_id = m.organization_id) as phone_number,
  m.created_at > now() - interval '1 day' as recente`;

const TEXTO_EXPIROU =
  'O número ficou desconectado e o prazo para enviar esta mensagem passou. Ela não foi enviada.';
const TEXTO_SEM_CONFIRMACAO =
  'Não deu para confirmar se a mensagem saiu. Confira no WhatsApp do cliente antes de mandar de novo.';

/** A falha avisa quem integra (`message.failed`) — o mesmo contrato de `emitirFalhaDeEntrega`. */
async function emitirFalha(pool: pg.Pool, f: Falhada, codigo: string, texto: string, log: Logger): Promise<void> {
  try {
    await pool.query(`select public.emit_event('message.failed', 'message', $1::uuid, $2::jsonb, $3::jsonb, $4::uuid)`, [
      f.id,
      JSON.stringify({
        message_id: f.id,
        conversation_id: f.conversation_id,
        contact_id: f.contact_id,
        contact: f.phone_number,
        sent_via: f.sent_via,
        erro: { codigo, titulo: texto },
      }),
      JSON.stringify({ source: 'session-reconciler' }),
      f.organization_id,
    ]);
  } catch (err) {
    log.warn('watchdog: a falha não virou evento', {
      message_id: f.id,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 120),
    });
  }
}

/**
 * Um aviso por organização por rodada, e no máximo um a cada 15 minutos: quando o
 * número cai, o que trava não é uma mensagem, é o envio inteiro.
 */
async function avisarNaCentral(pool: pg.Pool, falhadas: Falhada[], log: Logger): Promise<void> {
  const porOrg = new Map<string, Falhada[]>();
  for (const f of falhadas) {
    if (f.recente) porOrg.set(f.organization_id, [...(porOrg.get(f.organization_id) ?? []), f]);
  }
  for (const [org, lista] of porOrg) {
    try {
      await pool.query(
        `insert into agent_inbox_items (organization_id, kind, severity, title, body, ref_kind, ref_id)
         select $1, 'message_send_stuck', 'critical', $2, $3, 'conversation', $4
          where not exists (
            select 1 from agent_inbox_items
             where organization_id = $1 and kind = 'message_send_stuck' and status = 'open'
               and created_at > now() - interval '15 minutes')`,
        [
          org,
          lista.length === 1
            ? 'Uma resposta não chegou ao cliente'
            : `${lista.length} respostas não chegaram ao cliente`,
          'A mensagem ficou esperando o número de WhatsApp e não foi enviada, ou não deu para confirmar o envio. ' +
            'Nada será reenviado sozinho: abra a conversa, veja o motivo na mensagem e decida se ainda vale mandar. ' +
            'Confira também se o número está conectado em Conexões.',
          lista[0]!.conversation_id,
        ],
      );
    } catch (err) {
      log.error('watchdog: aviso de mensagem não enviada não entrou na Central', {
        organization_id: org,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 120),
      });
    }
  }
}

/** Marca como falha uma linha que ainda está na fila. */
async function falhar(
  pool: pg.Pool,
  m: QueuedRow,
  codigo: string,
  texto: string,
  log: Logger,
): Promise<Falhada[]> {
  const { rows } = await pool.query<Falhada>(
    `update messages m
        set status = 'failed', error_code = $3, error_message = $4,
            metadata = m.metadata - '${MARCA_DO_VIGIA}'
      where m.id = $1 and m.organization_id = $2 and m.status = 'queued'
      returning ${FALHADA}`,
    [m.id, m.organization_id, codigo, texto.slice(0, 500)],
  );
  for (const f of rows) await emitirFalha(pool, f, codigo, texto, log);
  log.warn('watchdog: mensagem presa marcada como falha', { message_id: m.id, codigo });
  return rows;
}

/**
 * O que não sai mais daqui: a reserva de um processo que morreu no meio (pode ter
 * saído, então não se repete) e a presa que passou do prazo. Vale para qualquer
 * canal — a que este resgate não alcança também não pode ficar "na fila" para
 * sempre. A do motor com turno pendente fica com ele, que ainda tenta.
 */
async function desistir(pool: pg.Pool, cfg: WatchdogConfig, log: Logger): Promise<Falhada[]> {
  const falhadas: Falhada[] = [];
  const rodada = async (codigo: string, texto: string, condicao: string, ms: number) => {
    const { rows } = await pool.query<Falhada>(
      `update messages m
          set status = 'failed', error_code = $2, error_message = $3,
              metadata = m.metadata - '${MARCA_DO_VIGIA}'
        where m.id in (
          select m.id from messages m
           where m.direction = 'outbound' and m.status = 'queued' and ${E_DO_VIGIA} and ${condicao}
           order by m.created_at limit 500 for update of m skip locked)
          and m.status = 'queued'
        returning ${FALHADA}`,
      [ms, codigo, texto],
    );
    for (const f of rows) if (f.recente) await emitirFalha(pool, f, codigo, texto, log);
    if (rows.length > 0) log.warn('watchdog: mensagens presas viraram falha', { codigo, quantidade: rows.length });
    falhadas.push(...rows);
  };
  await rodada(
    'send_timeout',
    TEXTO_SEM_CONFIRMACAO,
    `m.metadata ? '${MARCA_DO_VIGIA}' and m.updated_at < now() - make_interval(secs => $1 / 1000.0)`,
    RESERVA_VENCIDA_MS,
  );
  await rodada(
    'envio_expirado',
    TEXTO_EXPIROU,
    `not (m.metadata ? '${MARCA_DO_VIGIA}') and m.created_at < now() - make_interval(secs => $1 / 1000.0)
     and not ${jobDoMotor(`'pending', 'running'`)}`,
    cfg.redriveMaxAgeMs ?? REDRIVE_IDADE_MAXIMA_MS,
  );
  return falhadas;
}

/**
 * A proteção do número, a mesma do envio normal. Horário só para o que a máquina
 * escolheu quando mandar: a integração por token não tem janela
 * (`ritmo-do-envio-por-token.ts`) e a agendada saiu na hora que a pessoa marcou.
 * Devolve quanto esperar, ou `null` depois de adiar a fila deste número.
 */
async function esperaDaProtecao(pool: pg.Pool, m: QueuedRow, agora: Date, log: Logger): Promise<number | null> {
  if (m.sent_via === 'user') return 0;
  const { knobs, numberActivatedAt } = await loadChannelKnobs(pool, m.organization_id, m.channel_session_id, log);
  const state = await loadPacingState(pool, m.organization_id, m.channel_session_id, {
    now: agora,
    timezone: knobs.timezone,
    numberActivatedAt,
  });
  const decisao = decidePacing({
    now: agora,
    knobs: m.sent_via === 'system' ? { ...knobs, windowStartHour: 0, windowEndHour: 24, allowSunday: true } : knobs,
    state,
    crmDailyLimit: m.daily_message_limit,
  });
  if (decisao.allow) return decisao.waitMs;
  // A fila INTEIRA deste número, e não só esta linha: a próxima teria a mesma
  // resposta, e cada uma ocuparia uma vaga da rodada para nada.
  await pool.query(
    `update messages m
        set metadata = m.metadata || jsonb_build_object('${MARCA_DE_ESPERA}', $4::text)
      where m.organization_id = $1 and m.channel_session_id = $2 and m.sent_via = $3
        and m.direction = 'outbound' and m.status = 'queued' and not (m.metadata ? '${MARCA_DO_VIGIA}')`,
    [m.organization_id, m.channel_session_id, m.sent_via, decisao.nextAllowedAt.toISOString()],
  );
  log.info('watchdog: a proteção do número segurou o reenvio', {
    channel_session_id: m.channel_session_id,
    motivo: decisao.code,
  });
  return null;
}

/**
 * Reserva a linha ANTES de falar com o canal. Quem perde não envia: outra rodada,
 * o turno do motor que está rodando agora, ou a pessoa que tocou em "Tentar de
 * novo" (a rota tira o `queued_reason`).
 */
async function reservar(pool: pg.Pool, m: QueuedRow): Promise<boolean> {
  const { rows } = await pool.query<{ metadata: Record<string, unknown> }>(
    `update messages m
        set metadata = (m.metadata - 'queued_reason' - '${MARCA_DE_ESPERA}')
                       || jsonb_build_object('${MARCA_DO_VIGIA}', $3::text)
      where m.id = $1 and m.organization_id = $2 and m.status = 'queued'
        and not (m.metadata ? '${MARCA_DO_VIGIA}')
        and (m.sent_via <> 'user' or m.metadata ? 'queued_reason')
        and not ${jobDoMotor(`'running'`)}
      returning m.metadata`,
    [m.id, m.organization_id, new Date().toISOString()],
  );
  if (!rows[0]) return false;
  m.metadata = rows[0].metadata;
  return true;
}

/** Conta no ritmo do número, como o envio normal. Já saiu: não contar não pode virar falha. */
async function contarNoRitmo(pool: pg.Pool, m: QueuedRow, quando: Date, log: Logger): Promise<void> {
  if (m.sent_via === 'user') return;
  await recordSend(pool, m.organization_id, m.channel_session_id, quando).catch((err: unknown) =>
    log.warn('watchdog: reenvio não contado no ritmo do número', {
      message_id: m.id,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 120),
    }),
  );
}

/** Certeza de que NÃO saiu: devolve à fila para a próxima rodada. */
async function devolverAFila(pool: pg.Pool, m: QueuedRow): Promise<void> {
  await pool.query(
    `update messages m
        set metadata = (m.metadata - '${MARCA_DO_VIGIA}')
                       || '{"queued_reason":"channel_session_not_working"}'::jsonb
      where m.id = $1 and m.organization_id = $2 and m.status = 'queued'`,
    [m.id, m.organization_id],
  );
}

/** Texto puro é o único que este processo manda direto; o resto precisa do envio completo. */
function eTextoSimples(m: QueuedRow): boolean {
  return m.type === 'text' && m.reply_to_message_id === null && escolhasDoEnvio(m.metadata) === null;
}

/** Quem é o autor, no vocabulário do envio normal (`origemDaMensagem`). */
function autorDe(m: QueuedRow): Actor {
  if (m.sent_via === 'user' && m.sent_by_user_id) return { type: 'user', id: m.sent_by_user_id };
  if (m.sent_via === 'automation') return { type: 'webhook_source', id: 'session-reconciler' };
  if (m.sent_via === 'system') return { type: 'api_token', id: 'session-reconciler' };
  const agente = m.metadata?.ai_actor_id;
  return { type: 'ai_agent', id: typeof agente === 'string' ? agente : 'agent-engine', role: 'manager' };
}

/** O MESMO caminho da tela, na mesma linha: arquivo assinado, legenda, cartão, menu, citação, eco. */
async function enviarPeloCaminhoNormal(m: QueuedRow): Promise<DesfechoDoEnvioCompleto> {
  return sendMessageHandler(
    createAdminClient(),
    {
      organization_id: m.organization_id,
      actor: autorDe(m),
      requestId: `reenvio:${m.id}`,
      internalMessageId: m.id,
    },
    {
      conversation_id: m.conversation_id,
      type: m.type,
      body: m.body ?? undefined,
      media_url: m.media_url ?? undefined,
      media_storage_path: m.media_storage_path ?? undefined,
      media_mime: m.media_mime ?? undefined,
      media_size_bytes: m.media_size_bytes === null ? undefined : Number(m.media_size_bytes),
      reply_to_message_id: m.reply_to_message_id ?? undefined,
      metadata: m.metadata ?? {},
    } as Parameters<typeof sendMessageHandler>[2],
  );
}

/** O pedido nem chegou ao WAHA: dá para tentar de novo sem risco de repetir. */
function nemChegou(err: unknown): boolean {
  const causa = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  return (
    typeof causa === 'string' &&
    ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'].includes(causa)
  );
}

/** O WAHA recusou por acesso ou por a sessão não estar pronta: nada saiu, e volta a valer sozinho. */
const RECUSA_PASSAGEIRA = new Set([401, 403, 404, 409, 422, 429]);

/** Reenvia as presas em `queued` com sessão WORKING. Devolve quantas saíram. */
export async function redriveQueued(
  pool: pg.Pool,
  cfg: WatchdogConfig,
  log: Logger,
): Promise<number> {
  const agora = cfg.agora ?? (() => new Date());
  const falhadas = await desistir(pool, cfg, log);

  const { rows } = await pool.query<QueuedRow>(
    `with fila as (
       select m.id, m.organization_id, m.conversation_id, m.channel_session_id, m.contact_id,
              m.sent_via, m.sent_by_user_id, m.type, m.body, m.media_url, m.media_storage_path,
              m.media_mime, m.media_size_bytes, m.reply_to_message_id, m.metadata, m.created_at,
              s.waha_session_name, s.daily_message_limit,
              c.wa_identity, c.wa_lid, c.phone_number, v.is_group, v.group_chat_id,
              -- A VAGA RODA POR EMPRESA: a primeira de cada uma, depois a segunda.
              -- Pela idade pura, dez presas de uma empresa seguravam a instalação.
              row_number() over (partition by m.organization_id order by m.created_at) as vez
         from messages m
         join channel_sessions s on s.id = m.channel_session_id and s.organization_id = m.organization_id
         join conversations v on v.id = m.conversation_id and v.organization_id = m.organization_id
         join contacts c on c.id = m.contact_id and c.organization_id = m.organization_id
        where m.direction = 'outbound' and m.status = 'queued' and ${E_DO_VIGIA}
          and s.status = 'WORKING'
          and c.is_blocked = false
          -- Só as sessões que ESTE resgate alcança: ele fala um transporte só. Quem
          -- conta as que ficaram de fora é o bloco logo abaixo.
          and s.waha_session_name is not null
          and not (m.metadata ? '${MARCA_DO_VIGIA}')
          and (m.sent_via <> 'user' or m.metadata ? 'queued_reason')
          -- Comparação de TEXTO, sem cast: metadata aceita valor de quem chama a API,
          -- e um valor torto não pode derrubar a rodada de todas as empresas.
          and coalesce(m.metadata->>'${MARCA_DE_ESPERA}', '') <= $3
          and m.created_at < now() - make_interval(secs => $1 / 1000.0)
     )
     select * from fila order by vez, created_at limit $2`,
    [cfg.redriveMinAgeMs, cfg.redriveBatchSize, agora().toISOString()],
  );

  // As que este resgate NÃO alcança. Não são reenviadas daqui — enviar em dobro
  // é pior que não enviar, e este processo não tem como saber se o outro
  // caminho já mandou. O que elas não podem continuar sendo é INVISÍVEIS.
  const { rows: foraDoAlcance } = await pool.query<{ n: string }>(
    `select count(*)::text as n
     from messages m
     join channel_sessions s on s.id = m.channel_session_id
     where m.sent_via in ('ai', 'automation', 'system') and m.status = 'queued'
       and s.status = 'WORKING'
       and s.waha_session_name is null
       and m.created_at < now() - make_interval(secs => $1 / 1000.0)`,
    [cfg.redriveMinAgeMs],
  );
  const presas = Number(foraDoAlcance[0]?.n ?? '0');
  if (presas > 0) {
    log.warn('watchdog: mensagens presas em canal que este resgate não alcança', {
      quantidade: presas,
    });
  }

  let sent = 0;
  const segurados = new Set<string>();
  for (const m of rows) {
    const fila = `${m.channel_session_id}:${m.sent_via}`;
    if (segurados.has(fila)) continue;
    // `reservada` separa os dois mundos do `catch`: antes dela nada saiu e a linha
    // segue na fila; depois dela a mensagem PODE ter saído, e a linha fica com a
    // reserva até virar falha — nunca volta para a fila sozinha.
    let reservada = false;
    try {
      const espera = await esperaDaProtecao(pool, m, agora(), log);
      if (espera === null) {
        segurados.add(fila);
        continue;
      }
      if (espera > 0) await new Promise((r) => setTimeout(r, espera));

      // A lista pode mudar enquanto a mensagem espera ou entre itens do lote.
      // Este redrive fala direto com o WAHA, portanto também precisa da guarda
      // do sink. Falha de leitura cai no catch e NÃO envia. Envio de pessoa não
      // passa pelo modo de teste da IA, como em `sendMessageHandler`.
      const { rows: acesso } = await pool.query<{ metadata: unknown; phone_number: string | null }>(
        `select s.metadata, c.phone_number
         from messages m
         join channel_sessions s on s.id = m.channel_session_id and s.organization_id = m.organization_id
         join contacts c on c.id = m.contact_id and c.organization_id = m.organization_id
         where m.id = $1 and m.organization_id = $2 and m.status = 'queued'`,
        [m.id, m.organization_id],
      );
      const atual = acesso[0];
      if (!atual) continue;
      if (m.sent_via !== 'user' && preGoLiveAtivo(atual.metadata) && !numeroPodeTestar(atual.phone_number ?? '', lerNumerosDeTeste(atual.metadata))) {
        await pool.query(
          `update messages set status = 'failed', error_code = 'pre_go_live',
             error_message = 'Envio automático bloqueado pelo modo de teste do canal.'
           where id = $1 and organization_id = $2 and status = 'queued'`,
          [m.id, m.organization_id],
        );
        log.info('watchdog: reenvio bloqueado pelo modo de teste', { message_id: m.id });
        continue;
      }

      const chatId = chatIdOf(m, await ultimaRecebidaDaFicha(pool, m, log));
      const temArquivo = m.media_storage_path !== null || m.media_url !== null;
      if (chatId === null) {
        falhadas.push(...(await falhar(pool, m, 'missing_phone_number', 'O contato não tem telefone para receber a mensagem.', log)));
        continue;
      }
      if (!m.body && !temArquivo && m.type !== 'contact') {
        falhadas.push(...(await falhar(pool, m, 'sem_conteudo', 'A mensagem ficou sem texto e sem arquivo, e não há o que enviar.', log)));
        continue;
      }
      if (!(await reservar(pool, m))) continue;
      reservada = true;

      if (!eTextoSimples(m)) {
        const r = await (cfg.enviarCompleto ?? enviarPeloCaminhoNormal)(m);
        if (r.status === 'queued') {
          // O próprio envio disse que o número não está pronto: nada saiu.
          await devolverAFila(pool, m);
          continue;
        }
        await pool.query(
          `update messages set metadata = (metadata - '${MARCA_DO_VIGIA}') || '{"redrive":"watchdog"}'::jsonb
            where id = $1 and organization_id = $2`,
          [m.id, m.organization_id],
        );
        if (r.status === 'failed') {
          // O envio completo já gravou o motivo e emitiu a falha; falta o aviso.
          falhadas.push({ ...m, recente: true });
          continue;
        }
        await contarNoRitmo(pool, m, agora(), log);
        sent += 1;
        log.info('watchdog: mensagem presa reenviada', { message_id: m.id, tipo: m.type });
      } else {
        const res = await fetch(`${cfg.wahaBaseUrl}/api/sendText`, {
          method: 'POST',
          headers: { 'X-Api-Key': cfg.wahaApiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ session: m.waha_session_name, chatId, text: m.body }),
          signal: AbortSignal.timeout(15_000),
        });
        if (RECUSA_PASSAGEIRA.has(res.status)) {
          await devolverAFila(pool, m);
          log.warn('watchdog: o WAHA ainda não aceita envio — mantida na fila', {
            message_id: m.id,
            status_code: res.status,
          });
          continue;
        }
        if (!res.ok) {
          falhadas.push(...(await falhar(pool, m, 'waha_error', `waha_${res.status}`, log)));
          continue;
        }
        const data = (await res.json().catch(() => null)) as unknown;
        const externalId = parseWahaMessageId(data);
        // Daqui em diante a mensagem JÁ SAIU para o cliente. Se o banco não
        // registrar, a reserva fica na linha e impede o reenvio.
        const idTakenByEcho = await markRedriveSent(pool, m, externalId);
        if (externalId !== null) {
          // O eco desta mensagem pode ter chegado pelo webhook ANTES de a linha
          // acima gravar o id: não casou com nada e virou uma segunda linha com a
          // mesma frase. Mesma limpeza que o envio normal faz
          // (`removerEcoDoProprioEnvio` em `app/api/v1/messages/_handler.ts`), com
          // a mesma lista de ids.
          await removeRedriveEcho(pool, m, externalId, chatId, log);
          if (idTakenByEcho) await stampExternalIdAfterEcho(pool, m, externalId, log);
        }
        await contarNoRitmo(pool, m, agora(), log);
        sent += 1;
        log.info('watchdog: mensagem presa reenviada', { message_id: m.id, has_external_id: externalId !== null });
      }
    } catch (err) {
      const erro = (err instanceof Error ? err.message : String(err)).slice(0, 120);
      if (!reservada) {
        log.warn('watchdog: redrive com erro transiente — mantida queued', { message_id: m.id, error: erro });
      } else if (nemChegou(err)) {
        await devolverAFila(pool, m).catch(() => {});
        log.warn('watchdog: o WAHA não atendeu — mantida na fila', { message_id: m.id, error: erro });
      } else if (err instanceof ApiError && err.status < 500) {
        // Recusa do envio completo ANTES do canal (contato bloqueado, pessoal, arquivo de fora).
        falhadas.push(...(await falhar(pool, m, err.code, err.message, log).catch(() => [])));
      } else {
        // Pode ter saído. A reserva fica, e a próxima rodada de `desistir` avisa.
        log.error('watchdog: sem confirmação do envio — não será reenviada', { message_id: m.id, error: erro });
      }
    }
    // espaçamento anti-rajada entre reenvios
    await new Promise((r) => setTimeout(r, cfg.redriveSpacingMs + Math.random() * cfg.redriveSpacingMs));
  }

  await avisarNaCentral(pool, falhadas, log);
  await concluirAgendadasDaFila(pool);
  return sent;
}

/** Loop do watchdog — reconcilia e redrive a cada tick; erro nunca derruba o worker. */
export async function runSessionWatchdogLoop(
  pool: pg.Pool,
  cfg: WatchdogConfig,
  log: Logger,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    try {
      const fixed = await reconcileSessions(pool, cfg, log);
      const redriven = await redriveQueued(pool, cfg, log);
      if (fixed + redriven > 0) {
        log.info('watchdog: tick com ação', { reconciled: fixed, redriven });
      }
    } catch (err) {
      log.error('watchdog: tick falhou', {
        error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
      });
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, cfg.intervalMs);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
    });
  }
}
