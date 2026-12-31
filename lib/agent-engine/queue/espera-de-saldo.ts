/**
 * PROVEDOR SEM SALDO OU FORA DO AR — a resposta ESPERA, em vez de morrer.
 *
 * ## Fora do ar (auditoria run-11, AG-5)
 *
 * O texto abaixo nasceu da falta de saldo, e a queda do provedor caía no mesmo buraco:
 * 5 tentativas em dois minutos e meio, tarefa morta, cliente sem resposta. Agora erro
 * 5xx, 429 e rede (marcados por quem chamou a IA, `edge/llm/falha-passageira.ts`)
 * esperam do mesmo jeito, só que começando de perto: quase toda queda dura segundos.
 *
 * ## Quem lê o aviso
 *
 * A empresa lê que a IA está instável e o que fazer agora; provedor, saldo e erro vão
 * só ao dono da plataforma (`db/aviso-ao-dono.ts`), que é quem recarrega.
 *
 * ## O que acontecia
 *
 * Quando a conta do provedor de IA fica sem crédito, toda chamada volta
 * recusada ("Your credit balance is too low to access the Anthropic API", 400).
 * A fila tratava isso como qualquer falha: 5 tentativas com espera de 10 s a
 * 80 s — **dois minutos e meio** — e depois `dead` + `job_dead` na Central.
 * Só que saldo não volta sozinho em dois minutos e meio: volta quando alguém
 * recarrega, e isso leva o tempo de a pessoa perceber.
 *
 * Medido numa instalação real (24/09/2026): o saldo acabou às 09:48, a recarga
 * entrou às 11:02. Nesse intervalo 19 chamadas foram recusadas; um cliente foi
 * respondido 67 minutos depois (por sorte, pelo follow-up que caiu depois da
 * recarga) e outro NUNCA foi respondido pela IA — o job dele tinha morrido às
 * 09:51. Na Central, três "Uma tarefa do assistente falhou e parou de tentar",
 * que não dizem que a causa era uma só e que se resolvia com uma recarga.
 *
 * ## O que muda
 *
 *   - o job que falhou por falta de saldo volta à fila SEM gastar tentativa
 *     (`rescheduleJob`), a cada 2 min na primeira meia hora e a cada 10 min
 *     depois — quem recarrega logo é respondido logo;
 *   - a espera tem teto: `JANELA_DA_ESPERA_MS` a partir da criação do job.
 *     Passado o teto, o erro segue o caminho de sempre (`failJob` → `job_dead`),
 *     e a conversa aparece na Central como qualquer outra que falhou;
 *   - UM aviso na Central, por organização, que diz a causa e o remédio — e que
 *     some sozinho quando a primeira resposta que esperava sai (o saldo voltou);
 *   - a resposta que esperou não sai se, enquanto isso, alguém do nosso lado já
 *     respondeu o cliente (`jaNaoHaOQueResponder`): uma espera de horas deixa de
 *     ser invisível para a conversa, e a IA não pode repetir quem já atendeu.
 *
 * ## Por que 6 horas
 *
 * É o tempo de alguém ver o aviso num dia de trabalho e recarregar, e fica longe
 * da janela de 24 h do WhatsApp oficial (fora dela a resposta livre é recusada
 * pela plataforma). Uma resposta 3 h atrasada é ruim; nenhuma resposta é pior.
 */
import type pg from 'pg';

import { traduzir } from '@/lib/i18n/dicionario';
import { normalizarIdioma } from '@/lib/i18n/idiomas';

import { avisarDonoDaPlataforma, encerrarAvisoAoDono } from '../db/aviso-ao-dono';
import { insertInboxItem } from '../db/repository';
import { foiFalhaPassageiraDoProvedor } from '../edge/llm/falha-passageira';
import { redigirMensagemDoProvedor } from '../edge/llm/run-model-call';
import { rescheduleJob, type JobRow, type Queryable } from './queue';

/** Teto da espera, contado do início da espera. */
export const JANELA_DA_ESPERA_MS = 6 * 60 * 60_000;

/** No payload do job: quando ESTA espera começou. */
const CHAVE_DO_INICIO = 'espera_do_provedor_desde';

type JobEsperando = Pick<JobRow, 'created_at'> & { payload?: Record<string, unknown> };

/**
 * Desde quando a resposta espera o provedor. Não é a criação do job: um turno adiado
 * para a abertura da loja já nasce "velho", e perderia a espera inteira.
 */
function esperandoHa(job: JobEsperando, agora: number): number {
  const marcado = job.payload?.[CHAVE_DO_INICIO];
  return agora - new Date(typeof marcado === 'string' ? marcado : job.created_at).getTime();
}

/** Marca o início da espera na primeira falha do provedor. Muda também o `job` em mãos. */
export async function marcarInicioDaEspera(
  db: Queryable,
  job: Pick<JobRow, 'id' | 'last_error' | 'payload'>,
  err: unknown,
  agora: number = Date.now(),
): Promise<void> {
  if (provedorSemSaldo(err) === null && !foiFalhaPassageiraDoProvedor(err)) return;
  if (esperouPorSaldo(job) && typeof job.payload[CHAVE_DO_INICIO] === 'string') return;
  const inicio = new Date(agora).toISOString();
  job.payload = { ...job.payload, [CHAVE_DO_INICIO]: inicio };
  await db.query('update job_queue set payload = payload || $2::jsonb where id = $1', [
    job.id,
    JSON.stringify({ [CHAVE_DO_INICIO]: inicio }),
  ]);
}

/** Marca no `last_error` do job que está esperando saldo (é o que o distingue na volta). */
export const PREFIXO_DA_ESPERA = 'aguardando saldo do provedor de IA: ';

/** A mesma marca, para quem espera o provedor voltar ao ar. */
export const PREFIXO_DA_ESPERA_POR_QUEDA = 'aguardando o provedor de IA voltar: ';

/** Queda mais curta que isto se resolve sozinha: não vira aviso. */
export const QUEDA_QUE_VIRA_AVISO_MS = 3 * 60_000;

/** Título do aviso da EMPRESA, em português — a chave do dicionário. Sem provedor. */
export const TITULO_DO_AVISO = 'A IA está com uma instabilidade';

const CORPO_DO_AVISO =
  'As respostas automáticas aos clientes estão demorando. Já fomos avisados: elas saem sozinhas quando tudo voltar. Se alguém precisar de resposta agora, responda você pela conversa.';

/** Títulos do aviso do DONO. O corpo leva o provedor e o erro. */
export const TITULO_DO_DONO_SEM_SALDO = 'A conta do provedor de IA está sem saldo';
export const TITULO_DO_DONO_FORA_DO_AR = 'O provedor de IA está falhando';

/**
 * As frases com que cada provedor diz "sem crédito". São frases e não o status
 * HTTP porque o status não distingue: a Anthropic devolve 400 (o mesmo de um
 * pedido malformado) e a OpenAI devolve 429 (o mesmo de um limite de ritmo, que
 * passa sozinho e JÁ tem a espera curta da fila).
 */
const FRASES_DE_SEM_SALDO: ReadonlyArray<{ padrao: RegExp; provedor: 'anthropic' | 'openai' }> = [
  { padrao: /credit balance is too low/i, provedor: 'anthropic' },
  { padrao: /insufficient_quota|exceeded your current quota/i, provedor: 'openai' },
];

/** As mensagens do erro e das causas (o SDK às vezes embrulha o erro do provedor). */
function mensagens(err: unknown): string[] {
  const saida: string[] = [];
  let atual: unknown = err;
  for (let i = 0; i < 4 && atual !== undefined && atual !== null; i += 1) {
    saida.push(atual instanceof Error ? atual.message : String(atual));
    atual = typeof atual === 'object' ? (atual as { cause?: unknown }).cause : undefined;
  }
  return saida;
}

/** De qual provedor é a falta de saldo — `null` quando o erro é outro. */
export function provedorSemSaldo(err: unknown): 'anthropic' | 'openai' | null {
  for (const texto of mensagens(err)) {
    for (const f of FRASES_DE_SEM_SALDO) if (f.padrao.test(texto)) return f.provedor;
  }
  return null;
}

/** O job deve esperar a recarga? Só se o erro é falta de saldo e o teto não venceu. */
export function deveEsperarSaldo(
  job: JobEsperando,
  err: unknown,
  agora: number = Date.now(),
): boolean {
  if (provedorSemSaldo(err) === null) return false;
  return esperandoHa(job, agora) < JANELA_DA_ESPERA_MS;
}

/** Saldo ou queda: o job espera em vez de gastar as tentativas curtas da fila? */
export function deveEsperarProvedor(
  job: JobEsperando,
  err: unknown,
  agora: number = Date.now(),
): boolean {
  if (deveEsperarSaldo(job, err, agora)) return true;
  if (provedorSemSaldo(err) !== null || !foiFalhaPassageiraDoProvedor(err)) return false;
  return esperandoHa(job, agora) < JANELA_DA_ESPERA_MS;
}

/**
 * Quanto esperar até a próxima tentativa: 2 min na primeira meia hora (quem
 * recarrega logo é respondido logo), 10 min depois (sem encher `llm_calls` de
 * recusas durante horas).
 */
export function intervaloDaEspera(
  job: JobEsperando,
  agora: number = Date.now(),
  err?: unknown,
): number {
  const esperando = esperandoHa(job, agora);
  // Queda costuma durar segundos: nos primeiros minutos, tenta de perto.
  if (err !== undefined && provedorSemSaldo(err) === null && esperando < QUEDA_QUE_VIRA_AVISO_MS)
    return 20_000;
  return esperando < 30 * 60_000 ? 2 * 60_000 : 10 * 60_000;
}

/** Este job voltou de uma espera do provedor (saldo ou queda)? */
export function esperouPorSaldo(job: Pick<JobRow, 'last_error'>): boolean {
  const motivo = job.last_error ?? '';
  return motivo.startsWith(PREFIXO_DA_ESPERA) || motivo.startsWith(PREFIXO_DA_ESPERA_POR_QUEDA);
}

/** Devolve o job à fila sem gastar tentativa, marcado como "esperando saldo". */
export async function adiarAteORecarregar(
  db: Queryable,
  job: Pick<JobRow, 'id'> & JobEsperando,
  workerId: string,
  err: unknown,
  acquiredAt?: string,
  agora: number = Date.now(),
): Promise<JobRow | null> {
  const motivo = (mensagens(err)[0] ?? '').split('\n', 1)[0] ?? '';
  return rescheduleJob(db, job.id, workerId, {
    delayMs: intervaloDaEspera(job, agora, err),
    reason: (provedorSemSaldo(err) !== null ? PREFIXO_DA_ESPERA : PREFIXO_DA_ESPERA_POR_QUEDA) + motivo,
    acquiredAt,
  });
}

/**
 * Alguém do nosso lado já falou com o cliente depois da última mensagem dele?
 * Vale só para `inbound_turn`: é o único job que existe PARA responder uma
 * mensagem. Um follow-up que esperou continua fazendo sentido, e a resposta de
 * um caso leva a palavra de uma pessoa ao cliente.
 */
export async function jaNaoHaOQueResponder(
  db: Queryable,
  job: Pick<JobRow, 'kind' | 'organization_id' | 'payload'>,
): Promise<boolean> {
  if (job.kind !== 'inbound_turn') return false;
  const conversa = job.payload.conversation_id;
  if (typeof conversa !== 'string') return false;
  const { rows } = await db.query<{ respondida: boolean }>(
    `select (last_outbound_at is not null
             and (last_inbound_at is null or last_outbound_at >= last_inbound_at)) as respondida
       from conversations
      where id = $1 and organization_id = $2`,
    [conversa, job.organization_id],
  );
  return rows[0]?.respondida === true;
}

async function idiomaDaOrganizacao(db: Queryable, orgId: string) {
  const { rows } = await db.query<{ locale: string | null }>(
    'select locale from organizations where id = $1',
    [orgId],
  );
  return normalizarIdioma(rows[0]?.locale ?? null);
}

/**
 * Um aviso por empresa, neutro, e um só para o dono da plataforma, com a causa. A queda
 * curta não avisa ninguém: `job` diz há quanto tempo a resposta espera.
 */
export async function avisarFaltaDeSaldo(
  db: Pick<pg.Pool, 'query'>,
  orgId: string,
  err: unknown,
  job?: JobEsperando,
  agora: number = Date.now(),
): Promise<void> {
  const semSaldo = provedorSemSaldo(err);
  if (
    semSaldo === null &&
    job !== undefined &&
    esperandoHa(job, agora) < QUEDA_QUE_VIRA_AVISO_MS
  )
    return;
  const idioma = await idiomaDaOrganizacao(db, orgId);
  await insertInboxItem(
    db,
    orgId,
    {
      kind: 'other',
      severity: 'critical',
      title: traduzir(TITULO_DO_AVISO, idioma),
      body: traduzir(CORPO_DO_AVISO, idioma),
    },
    'kind_e_titulo',
  );
  await avisarDonoDaPlataforma(
    db,
    semSaldo !== null
      ? {
          titulo: TITULO_DO_DONO_SEM_SALDO,
          corpo:
            `As respostas da IA estão paradas. Recarregue o saldo na conta do provedor (${semSaldo}): ` +
            'elas saem sozinhas quando ele voltar, durante até 6 horas.',
          organizationId: orgId,
          refKind: 'ai_provider_credential',
        }
      : {
          titulo: TITULO_DO_DONO_FORA_DO_AR,
          corpo:
            'As respostas estão esperando o provedor voltar, durante até 6 horas. ' +
            `Erro: ${redigirMensagemDoProvedor(mensagens(err)[0] ?? '').slice(0, 300)}`,
          organizationId: orgId,
        },
  );
}

/**
 * O saldo voltou: a primeira resposta que esperava saiu. O aviso se fecha
 * sozinho — deixá-lo aberto diria ao dono que ainda falta recarregar.
 */
export async function encerrarAvisoDeFaltaDeSaldo(db: Queryable, orgId: string): Promise<number> {
  const idioma = await idiomaDaOrganizacao(db, orgId);
  const { rowCount } = await db.query(
    `update agent_inbox_items
        set status = 'resolved', resolved_at = now()
      where organization_id = $1 and kind = 'other' and status = 'open' and title = $2`,
    [orgId, traduzir(TITULO_DO_AVISO, idioma)],
  );
  await encerrarAvisoAoDono(db, [TITULO_DO_DONO_SEM_SALDO, TITULO_DO_DONO_FORA_DO_AR]);
  return rowCount ?? 0;
}
