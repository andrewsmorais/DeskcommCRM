/**
 * O TURNO QUE TERMINA SEM MANDAR NADA — e o cliente continua esperando.
 *
 * Texto que o modelo escreve fora de `send_message` é descartado de propósito, e um
 * modelo que responde "no papel" encerrava o turno como concluído: cliente sem
 * resposta, nenhum aviso (auditoria run-11, AG-2). O mesmo fim tinha a mensagem vetada
 * que ele não reescreveu e o teto de passos.
 *
 * Uma segunda chance, só com a ferramenta de enviar (as outras já agiram e não podem
 * agir de novo). Se ainda assim nada sair, a conversa vai para a fila humana com aviso.
 */
import type pg from 'pg';

import { insertInboxItem } from '../db/repository';
import { PESSOA_ASSUMIU } from '../guardrails/before-send';

/** O modelo devolve isto quando a mensagem do cliente não pede resposta ("ok, obrigado"). */
const SEM_RESPOSTA = 'SEM_RESPOSTA';

export const pedidoDeNovaTentativa =
  '[aviso do sistema, não é o cliente] O cliente ainda NÃO recebeu nada neste turno: texto fora de ' +
  '`send_message` não chega a ele. Chame `send_message` agora com a resposta à última mensagem, ' +
  'pronta para envio; se uma tentativa foi recusada, reescreva seguindo o motivo. Só se a mensagem ' +
  `dele não pedir resposta nenhuma (um "ok, obrigado"), escreva apenas ${SEM_RESPOSTA}.`;

export function dispensouResposta(texto: string): boolean {
  return texto.trim().replace(/[.`*"']/g, '') === SEM_RESPOSTA;
}

/**
 * Vetos que insistir não resolve e que já têm destino próprio: opt-out, pessoa no
 * comando, LGPD (escala sozinha), janela do canal e limite de envio (o job é reagendado).
 */
export function vetoQueJaTemDestino(codigo: string | null): boolean {
  return (
    codigo !== null &&
    (codigo.startsWith('lgpd_') ||
      [
        'contato_bloqueado',
        PESSOA_ASSUMIU,
        'messaging_window_closed',
        'outside_window',
        'warmup_cap',
        'daily_cap',
      ].includes(codigo))
  );
}

/**
 * Tira a conversa das mãos da IA por uma hora (é o que a põe na fila humana) e avisa.
 * Depois disso a IA volta sozinha: uma falha pontual não pode calar a conversa para
 * sempre. Conversa que já tem atendente ou acabou não é tocada.
 */
export async function passarSemRespostaParaAFila(
  db: Pick<pg.Pool, 'query'>,
  ids: { organizationId: string; conversationId: string },
): Promise<void> {
  await db.query(
    `update conversations
        set status = case when status = 'ai_handling' then 'pending' else status end,
            bot_silenced_until = greatest(bot_silenced_until, now() + interval '60 minutes'),
            last_handoff_at = now(),
            last_handoff_reason = 'A IA não conseguiu responder'
      where organization_id = $1 and id = $2
        and assigned_to_user_id is null
        and status not in ('closed', 'resolved', 'archived')`,
    [ids.organizationId, ids.conversationId],
  );
  await insertInboxItem(
    db,
    ids.organizationId,
    {
      kind: 'handoff',
      severity: 'critical',
      title: 'A IA não conseguiu responder um cliente',
      body: 'O assistente leu a mensagem e não enviou resposta. Abra a conversa e responda o cliente.',
      refKind: 'conversation',
      refId: ids.conversationId,
    },
    'kind_e_ref',
  );
}
