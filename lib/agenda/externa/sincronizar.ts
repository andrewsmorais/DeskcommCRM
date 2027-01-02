/**
 * Traz da plataforma do cliente o que está ocupado. Roda no relógio (a cada 5 minutos) e
 * também na hora em que alguém pergunta por horário livre, se a última leitura tiver mais
 * de um minuto: oferecer horário com retrato velho é como se marca em dobro.
 *
 * Falhou? O espelho anterior CONTINUA ocupando e a conexão fica "com erro" — a grade e o
 * agente já sabem dizer que a fonte está desatualizada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import { chamarPlataforma, explicarErro, type OpcoesDeRede } from "./chamada";
import { FormatoInesperado, lerIcal, lerJson, type Lido } from "./ler";
import { escritaSchema, leituraSchema, type Escrita, type Leitura, type ModoDeLeitura } from "./schema";

const DIA = 86_400_000;
export const DIAS_LIDOS = 62;
const VALIDADE_MS = 60_000;
/** Na terceira falha seguida (uns 15 minutos) a equipe é avisada, uma vez. */
const FALHAS_PARA_AVISAR = 3;

export type Conexao = {
  id: string;
  organization_id: string;
  owner_user_id: string | null;
  nome: string;
  leitura_modo: ModoDeLeitura;
  leitura: Leitura;
  escrita: Escrita | null;
  chave_enc: string | null;
  chave_cabecalho: string;
  falhas: number;
  created_at: string;
};
export const COLUNAS_DA_CONEXAO =
  "id, organization_id, owner_user_id, nome, leitura_modo, leitura, escrita, chave_enc, chave_cabecalho, falhas, created_at";

export function conexaoDoBanco(linha: Record<string, unknown>): Conexao | null {
  const leitura = leituraSchema.safeParse(linha.leitura ?? {});
  const escrita = linha.escrita ? escritaSchema.safeParse(linha.escrita) : null;
  if (!leitura.success || (escrita && !escrita.success)) return null;
  return { ...(linha as unknown as Conexao), leitura: leitura.data, escrita: escrita?.data ?? null };
}

export async function fusoDaEmpresa(admin: SupabaseClient, org: string): Promise<string> {
  const { data } = await admin.from("organizations").select("timezone").eq("id", org).maybeSingle();
  const tz = (data as { timezone?: unknown } | null)?.timezone;
  return typeof tz === "string" && tz.trim() ? tz.trim() : "America/Sao_Paulo";
}

/** `undefined` = há chave gravada e ela não abriu: não chamar sem ela. */
export async function abrirChave(admin: SupabaseClient, enc: string | null): Promise<string | null | undefined> {
  if (!enc) return null;
  return (await decryptWebhookSecret(admin, enc)) ?? undefined;
}

/** A leitura em si, sem gravar nada — é também o botão "Testar". */
export async function lerPlataforma(
  c: Pick<Conexao, "leitura_modo" | "leitura" | "chave_cabecalho">,
  chave: string | null,
  fuso: string,
  agora: Date,
  opts: OpcoesDeRede = {},
): Promise<{ ok: true; lido: Lido } | { ok: false; erro: string }> {
  const de = new Date(agora.getTime() - DIA);
  const ate = new Date(agora.getTime() + DIAS_LIDOS * DIA);
  const r = await chamarPlataforma(
    {
      url: c.leitura.url,
      vars: {
        de: de.toISOString().slice(0, 10),
        ate: ate.toISOString().slice(0, 10),
        de_completo: de.toISOString(),
        ate_completo: ate.toISOString(),
      },
      chave: c.leitura_modo === "api" ? chave : null,
      cabecalho: c.chave_cabecalho,
    },
    opts,
  );
  if (!r.ok) return { ok: false, erro: explicarErro(r.erro) };
  try {
    if (c.leitura_modo === "ical") return { ok: true, lido: lerIcal(r.texto, fuso, de, ate) };
    let json: unknown;
    try {
      json = JSON.parse(r.texto);
    } catch {
      return { ok: false, erro: "A plataforma não respondeu em JSON." };
    }
    return { ok: true, lido: lerJson(json, c.leitura, fuso) };
  } catch (e) {
    return { ok: false, erro: e instanceof FormatoInesperado ? e.message : "Não entendi a resposta da plataforma." };
  }
}

export async function registrarFalha(admin: SupabaseClient, c: Conexao, erro: string): Promise<void> {
  const falhas = c.falhas + 1;
  await admin
    .from("agenda_externa_conexoes")
    .update({ situacao: "error", falhas, ultimo_erro: erro, updated_at: new Date().toISOString() })
    .eq("id", c.id)
    .eq("organization_id", c.organization_id);
  if (falhas !== FALHAS_PARA_AVISAR) return;
  await admin.from("agent_inbox_items").insert({
    organization_id: c.organization_id,
    kind: "other",
    severity: "warning",
    title: `A agenda "${c.nome}" parou de atualizar`,
    body: `${erro} Os horários já lidos continuam bloqueados, mas os novos de lá não estão chegando. Confira em Configurações, Agenda de outra plataforma.`,
  });
}

export async function sincronizarConexao(
  admin: SupabaseClient,
  c: Conexao,
  opts: OpcoesDeRede & { agora?: Date } = {},
): Promise<{ ok: boolean; erro?: string; total?: number }> {
  if (c.leitura_modo !== "ical" && c.leitura_modo !== "api") return { ok: true, total: 0 };
  const chave = await abrirChave(admin, c.chave_enc);
  const r =
    chave === undefined
      ? ({ ok: false, erro: "Não consegui abrir a chave guardada. Digite a chave de novo." } as const)
      : await lerPlataforma(c, chave, await fusoDaEmpresa(admin, c.organization_id), opts.agora ?? new Date(), opts);
  if (!r.ok) {
    await registrarFalha(admin, c, r.erro);
    return { ok: false, erro: r.erro };
  }
  const { error } = await admin.rpc("fn_agenda_externa_trocar", {
    p_org: c.organization_id,
    p_conexao: c.id,
    p_itens: r.lido.ocupacoes,
  });
  if (error) {
    logger.error("[agenda-externa] gravação falhou", { conexao_id: c.id, error: error.message });
    await registrarFalha(admin, c, "Não consegui gravar os horários lidos.");
    return { ok: false, erro: "Não consegui gravar os horários lidos." };
  }
  return { ok: true, total: r.lido.ocupacoes.length };
}

/** Lê as conexões vencidas, reservando cada uma para duas consultas não irem juntas. */
export async function sincronizarVencidas(
  admin: SupabaseClient,
  filtro: { organizationId?: string; ownerUserId?: string | null; validadeMs?: number; limite?: number } = {},
  opts: OpcoesDeRede = {},
): Promise<{ lidas: number; falhas: number }> {
  const agora = new Date();
  const corte = new Date(agora.getTime() - (filtro.validadeMs ?? VALIDADE_MS)).toISOString();
  const vencida = `ultima_tentativa_at.is.null,ultima_tentativa_at.lt.${corte}`;
  let q = admin
    .from("agenda_externa_conexoes")
    .select(COLUNAS_DA_CONEXAO)
    .eq("ativa", true)
    .in("leitura_modo", ["ical", "api"])
    .or(vencida)
    .order("ultima_tentativa_at", { ascending: true, nullsFirst: true })
    .limit(filtro.limite ?? 10);
  if (filtro.organizationId) q = q.eq("organization_id", filtro.organizationId);
  const { data, error } = await q;
  if (error || !data) return { lidas: 0, falhas: 0 };
  let lidas = 0;
  let falhas = 0;
  await Promise.all(
    data.map(async (linha) => {
      const c = conexaoDoBanco(linha as Record<string, unknown>);
      if (!c) return;
      if (filtro.ownerUserId && c.owner_user_id && c.owner_user_id !== filtro.ownerUserId) return;
      const { data: minha } = await admin
        .from("agenda_externa_conexoes")
        .update({ ultima_tentativa_at: agora.toISOString() })
        .eq("id", c.id)
        .eq("organization_id", c.organization_id)
        .or(vencida)
        .select("id");
      if (!minha?.length) return;
      if ((await sincronizarConexao(admin, c, opts)).ok) lidas++;
      else falhas++;
    }),
  );
  return { lidas, falhas };
}

/**
 * Antes de responder "quais horários estão livres?". Nunca lança e nunca impede a resposta:
 * sem conexão, custa uma consulta; com falha, vale o último retrato.
 */
export async function atualizarAntesDeConsultar(organizationId: string, ownerUserId?: string | null): Promise<void> {
  try {
    await sincronizarVencidas(createAdminClient(), { organizationId, ownerUserId });
  } catch (e) {
    logger.warn("[agenda-externa] não atualizei antes da consulta", {
      organization_id: organizationId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
