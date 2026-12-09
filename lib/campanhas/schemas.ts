/**
 * O que a API aceita de fora. Zod em todo input externo, como manda a doutrina —
 * e nada aqui aceita `organization_id`: a organização vem do `requireRole()`,
 * nunca do corpo.
 */
import { z } from "zod";

import { filtroDeAudienciaSchema } from "./audiencia";

/**
 * O ritmo próprio. Todos opcionais e anuláveis: `null` devolve a decisão ao
 * canal, que é o default de quem nunca abriu esta seção.
 *
 * As faixas são as do CHECK da migration 0375 — validação de entrada do
 * operador, não default de comportamento (os números de pacing são fonte única
 * em `lib/agent-engine/pacing/defaults.ts`).
 */
export const ritmoSchema = z.object({
  intervalo_segundos: z.number().int().min(1).max(86_400).nullable().optional(),
  janela_inicio_hora: z.number().int().min(0).max(23).nullable().optional(),
  janela_fim_hora: z.number().int().min(1).max(24).nullable().optional(),
  teto_diario: z.number().int().min(1).max(10_000).nullable().optional(),
  teto_horario: z.number().int().min(1).max(10_000).nullable().optional(),
  /** Teto do sorteio do intervalo (0581): "X a Y segundos antes de cada mensagem". */
  intervalo_max_segundos: z.number().int().min(1).max(86_400).nullable().optional(),
  /** "Y a Z segundos depois de cada N mensagens" (0581). */
  pausa_a_cada: z.number().int().min(1).max(1000).nullable().optional(),
  pausa_min_segundos: z.number().int().min(1).max(86_400).nullable().optional(),
  pausa_max_segundos: z.number().int().min(1).max(86_400).nullable().optional(),
  /** Horário por dia da semana (0583): "0" domingo … "6" sábado; `null` = não envia. */
  janela_por_dia: z
    .partialRecord(
      z.enum(["0", "1", "2", "3", "4", "5", "6"]),
      z
        .object({ inicio: z.number().int().min(0).max(23), fim: z.number().int().min(1).max(24) })
        .refine((j) => j.fim > j.inicio, { message: "O horário do dia precisa terminar depois de começar." })
        .nullable(),
    )
    // Pelo menos UM dia que envia (auditoria de 09/12/2026): a semana inteira
    // desligada deixava a campanha "em andamento" para sempre, sem enviar nem
    // concluir. Dia AUSENTE da lista usa o horário geral — só `null` desliga.
    .refine(
      (d) => (["0", "1", "2", "3", "4", "5", "6"] as const).some((k) => d[k] !== null),
      { message: "A campanha precisa enviar em pelo menos um dia da semana." },
    )
    .nullable()
    .optional(),
});

/** As mesmas regras do CHECK da 0581, para a recusa chegar em português e não como 23514. */
export function ritmoCoerente(r: z.infer<typeof ritmoSchema>): string | null {
  if (r.intervalo_max_segundos != null) {
    if (r.intervalo_segundos == null) return "Para sortear o intervalo, informe o mínimo também.";
    if (r.intervalo_max_segundos < r.intervalo_segundos) return "O máximo do intervalo não pode ser menor que o mínimo.";
  }
  const pausa = [r.pausa_a_cada, r.pausa_min_segundos, r.pausa_max_segundos];
  const preenchidos = pausa.filter((v) => v != null).length;
  if (preenchidos > 0 && preenchidos < 3) return "A pausa precisa dos três campos: a cada quantas mensagens, o mínimo e o máximo.";
  if (preenchidos === 3 && r.pausa_max_segundos! < r.pausa_min_segundos!) return "O máximo da pausa não pode ser menor que o mínimo.";
  return null;
}

const baseDaCampanha = {
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).nullable().optional(),
  channel_session_id: z.string().uuid(),
  message_body: z.string().trim().max(4096).nullable().optional(),
  base_legal: z.enum(["consent", "legitimate_interest"]),
  lia_ref: z.string().trim().max(120).nullable().optional(),
  audience_filter: filtroDeAudienciaSchema.optional(),
  /**
   * Os números EXTRAS do rodízio (migration 0377). O principal continua em
   * `channel_session_id`; estes entram junto. Vazio = campanha de um número só,
   * que é como toda campanha existente se comporta.
   */
  channel_session_ids: z.array(z.string().uuid()).max(10).optional(),
  /**
   * Onde o card de quem responde nasce, e quem atende (migration 0378).
   * `null` devolve a decisão ao número, que é o comportamento de sempre.
   */
  pipeline_id: z.string().uuid().nullable().optional(),
  stage_id: z.string().uuid().nullable().optional(),
  agent_id: z.string().uuid().nullable().optional(),
};

export const criarCampanhaSchema = z
  .object({ ...baseDaCampanha })
  .merge(ritmoSchema)
  .refine(
    (c) => c.base_legal !== "legitimate_interest" || (c.lia_ref ?? "").trim() !== "",
    {
      message:
        "Interesse legítimo exige a referência da avaliação (LIA) — é ela que responde a quem " +
        "perguntar com base em quê recebeu a mensagem.",
      path: ["lia_ref"],
    },
  )
  .refine((c) => c.stage_id == null || c.pipeline_id != null, {
    message: "Escolha o funil antes da etapa — etapa sem funil seria um card sem coluna.",
    path: ["stage_id"],
  })
  .refine(
    (c) =>
      c.janela_inicio_hora == null ||
      c.janela_fim_hora == null ||
      c.janela_fim_hora > c.janela_inicio_hora,
    { message: "A janela precisa terminar depois de começar.", path: ["janela_fim_hora"] },
 )
  .superRefine((c, ctx) => {
    const erro = ritmoCoerente(c);
    if (erro) ctx.addIssue({ code: "custom", message: erro, path: ["intervalo_max_segundos"] });
  });

/** Edição de rascunho: tudo opcional, e a mesma checagem de base legal na rota. */
export const editarCampanhaSchema = z
  .object({
    name: baseDaCampanha.name.optional(),
    description: baseDaCampanha.description,
    channel_session_id: baseDaCampanha.channel_session_id.optional(),
    message_body: baseDaCampanha.message_body,
    base_legal: baseDaCampanha.base_legal.optional(),
    lia_ref: baseDaCampanha.lia_ref,
    audience_filter: filtroDeAudienciaSchema.optional(),
    channel_session_ids: baseDaCampanha.channel_session_ids,
    pipeline_id: baseDaCampanha.pipeline_id,
    stage_id: baseDaCampanha.stage_id,
    agent_id: baseDaCampanha.agent_id,
  })
  .merge(ritmoSchema);

export const previaSchema = z.object({
  audience_filter: filtroDeAudienciaSchema,
  message_body: z.string().max(4096).default(""),
  campaign_id: z.string().uuid().optional(),
});

export const criarTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4096),
});

export const editarTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(4096).optional(),
});

/**
 * O telefone entra CRU e sai em hash — a normalização e o hash moram em
 * `lib/campanhas/exclusoes.ts`, para o mesmo cálculo valer na gravação e na
 * consulta. Aqui só se exige que algo tenha sido digitado.
 */
export const criarExclusaoSchema = z.object({
  address: z.string().trim().min(8).max(32),
  reason: z.string().trim().max(240).nullable().optional(),
  contact_id: z.string().uuid().nullable().optional(),
});

export const agendarSchema = z.object({ scheduled_at: z.string().datetime() });
export const testarSchema = z.object({ contact_id: z.string().uuid() });

export const listarCampanhasSchema = z.object({
  status: z.string().trim().max(20).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const listarDestinatariosSchema = z.object({
  status: z.string().trim().max(20).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * Cursor opaco `created_at|id`, o mesmo formato de `lib/schemas/lead-captures.ts`.
 * Sem HMAC, como os outros: ele só ordena, não autoriza — a organização vem do
 * papel conferido, e um cursor forjado não alcança linha de outro tenant.
 */
export function codificarCursor(c: { created_at: string; id: string }): string {
  return Buffer.from(`${c.created_at}|${c.id}`, "utf8").toString("base64url");
}

export function decodificarCursor(bruto: string): { created_at: string; id: string } | null {
  try {
    const [created_at, id] = Buffer.from(bruto, "base64url").toString("utf8").split("|");
    if (!created_at || !id) return null;
    return { created_at, id };
  } catch {
    return null;
  }
}
