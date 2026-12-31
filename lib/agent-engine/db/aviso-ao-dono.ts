/**
 * O aviso TÉCNICO vai a quem pode agir: o dono da plataforma.
 *
 * Provedor, modelo, chave e saldo são dele, e a empresa cliente nem enxerga essas
 * telas (docs/chataionline/DECISOES-DO-DONO.md). Avisos assim caíam na Central de cada
 * cliente, mandando recarregar uma conta que não é dele, e o dono não ficava sabendo.
 *
 * Um aviso aberto por título na Central da empresa do dono, e um e-mail quando ele
 * nasce. Nunca lança: avisar não pode derrubar quem estava atendendo.
 */
import type pg from 'pg';

import { logger } from '@/lib/logger';

import type { Queryable } from '../queue/queue';
import { insertInboxItem } from './repository';

type Db = Pick<pg.Pool, 'query'>;

export interface AvisoAoDono {
  titulo: string;
  corpo: string;
  /** Empresa em que aconteceu: o nome dela entra no corpo. */
  organizationId?: string;
  refKind?: string;
  refId?: string;
}

/** Escreve o texto como parágrafo de e-mail, sem deixar o conteúdo virar marcação. */
const paragrafo = (texto: string): string =>
  `<p>${texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`;

export async function avisarDonoDaPlataforma(db: Db, aviso: AvisoAoDono): Promise<boolean> {
  try {
    const { rows } = await db.query<{ organization_id: string; email: string | null }>(
      `select uo.organization_id, u.email
         from platform_admins pa
         join user_organizations uo on uo.user_id = pa.user_id
          and uo.role = 'admin' and uo.revoked_at is null
         join organizations o on o.id = uo.organization_id
         left join auth.users u on u.id = pa.user_id
        where pa.scope = 'full' and pa.revoked_at is null
        order by pa.granted_at, o.created_at
        limit 1`,
    );
    const dono = rows[0];
    if (dono === undefined) {
      logger.warn('[aviso-ao-dono] nenhum dono da plataforma para avisar', { titulo: aviso.titulo });
      return false;
    }
    let corpo = aviso.corpo;
    if (aviso.organizationId !== undefined) {
      const { rows: orgs } = await db.query<{ nome: string | null }>(
        'select display_name as nome from organizations where id = $1',
        [aviso.organizationId],
      );
      if (orgs[0]?.nome) corpo += `\nEmpresa: ${orgs[0].nome}`;
    }
    const novo = await insertInboxItem(
      db,
      dono.organization_id,
      {
        kind: 'other',
        severity: 'critical',
        title: aviso.titulo,
        body: corpo,
        ...(aviso.refKind !== undefined ? { refKind: aviso.refKind } : {}),
        ...(aviso.refId !== undefined ? { refId: aviso.refId } : {}),
      },
      'kind_e_titulo',
    );
    if (novo === null) return false; // já havia um aberto: o e-mail dele já saiu
    if (dono.email) {
      const { sendEmail } = await import('@/lib/email/roteador');
      const r = await sendEmail({
        to: dono.email,
        subject: aviso.titulo,
        html: paragrafo(corpo),
        text: corpo,
      });
      if (!r.ok) logger.warn('[aviso-ao-dono] e-mail não saiu; o aviso está na Central', { erro: r.error });
    }
    return true;
  } catch (err) {
    logger.error('[aviso-ao-dono] aviso não foi registrado', {
      titulo: aviso.titulo,
      erro: err instanceof Error ? err.message.slice(0, 200) : 'desconhecido',
    });
    return false;
  }
}

/** Fecha os avisos do dono com estes títulos: o problema passou. */
export async function encerrarAvisoAoDono(db: Queryable, titulos: readonly string[]): Promise<void> {
  await db.query(
    `update agent_inbox_items i
        set status = 'resolved', resolved_at = now()
      where i.kind = 'other' and i.status = 'open' and i.title = any($1)
        and exists (
          select 1 from platform_admins pa
            join user_organizations uo on uo.user_id = pa.user_id
           where uo.organization_id = i.organization_id and pa.revoked_at is null)`,
    [titulos],
  );
}
