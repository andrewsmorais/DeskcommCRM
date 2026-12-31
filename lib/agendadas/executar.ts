/**
 * O HORÁRIO DA MENSAGEM AGENDADA CHEGOU (migration 0511) — roda no worker,
 * drenado do `event_log` (`mensagem_agendada.envio_requested`, com
 * `next_attempt_at` = o horário escolhido; `lib/agent-engine/edge/crm/drain.ts`).
 *
 * Três tipos, cada um pelo caminho que a tela já usa:
 *   - mensagem → `sendMessageHandler`, em nome de quem agendou (`sent_via=user`);
 *   - nota     → `conversation_notes`, com o nome de quem agendou;
 *   - chatbot  → o mesmo pedido do botão do robô (`chatbot.inicio_requested`, manual).
 *
 * Regras que não se negociam:
 *   - **uma vez só.** A linha passa de `agendada` a `processando` numa troca
 *     condicional; quem perde a corrida (evento repetido, edição que mudou o
 *     horário) não faz nada. Linha achada em `processando` é envio interrompido
 *     no meio: vira `falhou` SEM reenviar — envio em dobro é pior que não-envio
 *     (mesma régua do recover-stuck-messages).
 *   - **"enviada" só quando saiu.** Com o número desconectado a mensagem fica na
 *     fila e a linha continua `processando`: o vigia da fila manda quando ele
 *     voltar, ou desiste no prazo, e `concluirAgendadasDaFila` grava qual foi.
 *   - **quem agendou ainda responde por ela.** Membro removido, rebaixado a leitor
 *     ou contato bloqueado/anonimizado: não sai, e a conversa ganha nota dizendo
 *     por quê — falha calada seria a mensagem que o cliente esperava e nunca veio.
 */
import type pg from "pg";
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { beginServiceAtOrigin } from "@/lib/atendimento/origem";
import { audit } from "@/lib/audit";
import { inicioManual } from "@/lib/chatbot/motor";
import { deveAssinar, lerPreferenciasDeConversa, nomeQueAssina, textoAssinado } from "@/lib/conversas/preferencias";
import { grafoSchema } from "@/lib/chatbot/passos";

import type { TipoDeAgendada } from "./regras";

type Log = {
  info: (m: string, f?: Record<string, unknown>) => void;
  warn: (m: string, f?: Record<string, unknown>) => void;
};

/** `na_fila`: o número está desconectado; quem conclui é `concluirAgendadasDaFila`. */
export type DesfechoDaAgendada = "enviada" | "falhou" | "descartado" | "na_fila";

type Linha = {
  id: string;
  conversation_id: string;
  contact_id: string;
  tipo: TipoDeAgendada;
  texto: string | null;
  chatbot_flow_id: string | null;
  criado_por: string;
};

/** Papéis que podem mandar mensagem (o leitor não envia). */
const PAPEIS_QUE_ENVIAM = new Set(["agent", "manager", "admin"]);

/**
 * A MESMA régua da tela (`fn_can_view_conversation`), avaliada como quem
 * agendou. A função lê `auth.uid()`; aqui ele é posto só dentro de uma
 * transação que é desfeita em seguida. Falha na pergunta = não enxerga.
 */
async function aindaEnxerga(pool: pg.Pool, organizationId: string, conversationId: string, userId: string): Promise<boolean> {
  const cli = await pool.connect();
  try {
    await cli.query("begin");
    await cli.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: "authenticated" })]);
    const { rows } = await cli.query<{ pode: boolean | null }>(
      `select public.fn_can_view_conversation(cv.organization_id, cv.assigned_to_user_id, cv.is_private) as pode
         from conversations cv where cv.organization_id = $1 and cv.id = $2`,
      [organizationId, conversationId],
    );
    return rows[0]?.pode === true;
  } catch {
    return false;
  } finally {
    await cli.query("rollback").catch(() => {});
    cli.release();
  }
}

export async function executarMensagemAgendada(
  pool: pg.Pool,
  admin: SupabaseClient,
  agendadaId: string,
  organizationId: string,
  log: Log,
): Promise<DesfechoDaAgendada> {
  const { rows: tomadas } = await pool.query<Linha>(
    `update mensagens_agendadas set status = 'processando', updated_at = now()
      where organization_id = $1 and id = $2 and status = 'agendada'
        and enviar_em <= now() + interval '5 seconds'
      returning id, conversation_id, contact_id, tipo, texto, chatbot_flow_id, criado_por`,
    [organizationId, agendadaId],
  );
  const linha = tomadas[0];
  if (!linha) {
    // Envio interrompido no meio de uma rodada anterior: não reenvia.
    const { rows: presas } = await pool.query<Linha>(
      `update mensagens_agendadas
          set status = 'falhou', updated_at = now(),
              erro = 'O envio foi interrompido e não pôde ser confirmado. Nada foi reenviado para não duplicar.'
        where organization_id = $1 and id = $2 and status = 'processando'
          -- Na fila, esperando o número voltar, não é envio interrompido.
          and not exists (
            select 1 from messages m
             where m.organization_id = mensagens_agendadas.organization_id
               and m.conversation_id = mensagens_agendadas.conversation_id
               and m.metadata->>'agendada_id' = mensagens_agendadas.id::text
               and m.status = 'queued')
        returning id, conversation_id, contact_id, tipo, texto, chatbot_flow_id, criado_por`,
      [organizationId, agendadaId],
    );
    if (presas[0]) await notaDeFalha(pool, organizationId, presas[0], "o envio foi interrompido");
    return "descartado";
  }

  const requestId = `agendada:${linha.id}`;
  const falhar = async (motivo: string): Promise<DesfechoDaAgendada> => {
    await pool.query(
      `update mensagens_agendadas set status = 'falhou', erro = $3, updated_at = now()
        where organization_id = $1 and id = $2`,
      [organizationId, linha.id, motivo.slice(0, 500)],
    );
    await notaDeFalha(pool, organizationId, linha, motivo);
    void audit({
      action: "scheduled_message.failed",
      actorUserId: null,
      organizationId,
      resourceType: "mensagem_agendada",
      resourceId: linha.id,
      requestId,
      bypassedRls: true,
      metadata: { conversation_id: linha.conversation_id, tipo: linha.tipo, motivo: motivo.slice(0, 200) },
    });
    log.info("agendada: não saiu", { agendada_id: linha.id, tipo: linha.tipo });
    return "falhou";
  };

  const { rows: contexto } = await pool.query<{
    role: string | null;
    nome: string | null;
    is_blocked: boolean | null;
    is_anonymized: boolean | null;
    is_group: boolean | null;
    channel_session_id: string | null;
    meta: Record<string, unknown> | null;
    settings: unknown;
  }>(
    `select uo.role,
            coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name') as nome,
            u.raw_user_meta_data as meta, o.settings,
            ct.is_blocked, ct.is_anonymized, cv.is_group, cv.channel_session_id
       from conversations cv
       join contacts ct on ct.id = cv.contact_id and ct.organization_id = cv.organization_id
       join organizations o on o.id = cv.organization_id
       left join user_organizations uo
         on uo.organization_id = cv.organization_id and uo.user_id = $3
        and uo.revoked_at is null and uo.accepted_at is not null
       left join auth.users u on u.id = $3
      where cv.organization_id = $1 and cv.id = $2`,
    [organizationId, linha.conversation_id, linha.criado_por],
  );
  const c = contexto[0];
  if (!c) return falhar("A conversa não existe mais.");
  if (!c.role || !PAPEIS_QUE_ENVIAM.has(c.role))
    return falhar("Quem agendou não faz mais parte da equipe, ou não pode mais enviar mensagens.");
  // Quem agendou AINDA enxerga a conversa? Entre o agendamento e a hora, ela
  // pode ter virado privada ou passado para outra pessoa (equipe em que cada um
  // vê só as suas). Mandar em nome de quem não a vê mais seria furar a regra de
  // visibilidade por um caminho lateral (auditoria de 14/11/2026).
  if (!(await aindaEnxerga(pool, organizationId, linha.conversation_id, linha.criado_por)))
    return falhar("Quem agendou não tem mais acesso a esta conversa.");
  if (c.is_blocked) return falhar("O contato está bloqueado e não recebe mensagens.");
  if (c.is_anonymized) return falhar("O contato foi anonimizado.");

  try {
    if (linha.tipo === "mensagem") {
      // Assinatura: agendada não tem a chave "Assinar" do momento do envio, então
      // só assina quando a empresa manda assinar SEMPRE.
      const prefs = lerPreferenciasDeConversa(c.settings);
      const texto = linha.texto ?? "";
      const corpo = deveAssinar(prefs.assinatura, false) ? textoAssinado(nomeQueAssina(c.meta), texto) : texto;
      if (corpo === null) return falhar("Com a assinatura, a mensagem passa do limite do WhatsApp.");
      const enviada = await sendMessageHandler(
        admin,
        {
          organization_id: organizationId,
          actor: { type: "user", id: linha.criado_por, role: c.role },
          requestId,
        },
        {
          conversation_id: linha.conversation_id,
          type: "text",
          body: corpo,
          // O fio até a agendada: é por ele que o vigia da fila sabe que esta
          // mensagem de pessoa também é dele, e que o desfecho volta para cá.
          metadata: { agendada_id: linha.id },
        } as Parameters<typeof sendMessageHandler>[2],
      );
      if (enviada.status === "failed")
        return falhar(enviada.error_message ?? "O WhatsApp recusou a mensagem.");
      // Número desconectado: NÃO saiu. Fica "Enviando" até o vigia da fila
      // mandar (o número voltou) ou desistir (passou do prazo).
      if (enviada.status === "queued") {
        log.info("agendada: na fila, o número está desconectado", { agendada_id: linha.id });
        return "na_fila";
      }
    } else if (linha.tipo === "nota") {
      await pool.query(
        `insert into conversation_notes (organization_id, conversation_id, body, created_by_user_id, created_by_name)
         values ($1, $2, $3, $4, $5)`,
        [organizationId, linha.conversation_id, linha.texto ?? "", linha.criado_por, c.nome],
      );
    } else {
      if (c.is_group) return falhar("O chatbot não atende grupos.");
      if (!c.channel_session_id) return falhar("A conversa não tem número de WhatsApp.");
      const { rows: fluxos } = await pool.query<{ id: string; is_active: boolean; grafo: unknown }>(
        `select id, is_active, grafo from chatbot_flows where organization_id = $1 and id = $2`,
        [organizationId, linha.chatbot_flow_id],
      );
      const g = grafoSchema.safeParse(fluxos[0]?.grafo);
      if (!fluxos[0]?.is_active || !g.success || !inicioManual(g.data))
        return falhar('O chatbot foi desligado, apagado ou perdeu o passo "Iniciar manualmente".');
      const boundary = await beginServiceAtOrigin(
        admin,
        organizationId,
        linha.contact_id,
        c.channel_session_id,
      );
      await pool.query(
        `insert into event_log (organization_id, event_type, entity_kind, entity_id, payload, metadata)
         values ($1, 'chatbot.inicio_requested', 'contact', $2, $3::jsonb, $4::jsonb)`,
        [
          organizationId,
          linha.contact_id,
          JSON.stringify({
            flow_id: linha.chatbot_flow_id,
            contact_id: linha.contact_id,
            conversation_id: boundary.conversation_id,
            channel_session_id: c.channel_session_id,
            boundary,
            variaveis: {},
            regra_id: null,
            manual: true,
            iniciado_por: linha.criado_por,
          }),
          JSON.stringify({ source: "mensagem_agendada", agendada_id: linha.id, user_id: linha.criado_por }),
        ],
      );
    }
  } catch (err) {
    return falhar(
      `Não foi possível enviar: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`,
    );
  }

  await pool.query(
    `update mensagens_agendadas set status = 'enviada', enviado_em = now(), erro = null, updated_at = now()
      where organization_id = $1 and id = $2`,
    [organizationId, linha.id],
  );
  void audit({
    action: "scheduled_message.sent",
    actorUserId: linha.criado_por,
    organizationId,
    resourceType: "mensagem_agendada",
    resourceId: linha.id,
    requestId,
    bypassedRls: true,
    metadata: { conversation_id: linha.conversation_id, tipo: linha.tipo },
  });
  return "enviada";
}

/**
 * As agendadas que ficaram na fila recebem o desfecho da MENSAGEM delas, venha
 * de onde vier: o vigia mandou, o vigia desistiu, ou alguém tocou em "Tentar de
 * novo" na conversa. Chamada pelo vigia a cada rodada.
 *
 * O minuto de folga deixa fora o envio normal, que marca a própria linha.
 */
export async function concluirAgendadasDaFila(pool: pg.Pool): Promise<number> {
  const { rows } = await pool.query<Linha & { organization_id: string; status: string; erro: string | null }>(
    `update mensagens_agendadas a
        set status = case when m.status = 'failed' then 'falhou' else 'enviada' end,
            erro = case when m.status = 'failed'
                        then left(coalesce(m.error_message, 'O WhatsApp recusou a mensagem.'), 500) end,
            enviado_em = case when m.status = 'failed' then null else now() end,
            updated_at = now()
       from messages m
      where a.status = 'processando' and a.tipo = 'mensagem'
        and m.organization_id = a.organization_id
        and m.conversation_id = a.conversation_id
        and m.metadata->>'agendada_id' = a.id::text
        and m.direction = 'outbound'
        and m.status in ('failed', 'sent', 'delivered', 'read')
        and a.updated_at < now() - interval '1 minute'
      returning a.id, a.organization_id, a.conversation_id, a.contact_id, a.tipo, a.texto,
                a.chatbot_flow_id, a.criado_por, a.status, a.erro`,
  );
  for (const linha of rows) {
    const falhou = linha.status === "falhou";
    if (falhou) await notaDeFalha(pool, linha.organization_id, linha, linha.erro ?? "");
    void audit({
      action: falhou ? "scheduled_message.failed" : "scheduled_message.sent",
      actorUserId: falhou ? null : linha.criado_por,
      organizationId: linha.organization_id,
      resourceType: "mensagem_agendada",
      resourceId: linha.id,
      requestId: `agendada:${linha.id}`,
      bypassedRls: true,
      metadata: { conversation_id: linha.conversation_id, tipo: linha.tipo, pela_fila: true },
    });
  }
  return rows.length;
}

const NOME_DO_TIPO: Record<TipoDeAgendada, string> = {
  mensagem: "A mensagem agendada",
  nota: "A nota agendada",
  chatbot: "O chatbot agendado",
};

/** A falha aparece na conversa, para a equipe — o contato não vê. */
async function notaDeFalha(pool: pg.Pool, organizationId: string, linha: Linha, motivo: string) {
  await pool.query(
    `insert into conversation_notes (organization_id, conversation_id, body, created_by_name)
     values ($1, $2, $3, 'Agendamento')`,
    [organizationId, linha.conversation_id, `${NOME_DO_TIPO[linha.tipo]} não saiu: ${motivo}`.slice(0, 2000)],
  );
}
