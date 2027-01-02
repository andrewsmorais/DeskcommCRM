/**
 * Manda para a plataforma do cliente o que foi marcado, remarcado ou cancelado aqui.
 *
 * A decisão olha o ESTADO (o que está lá × o que está aqui), e não o nome do evento: o
 * pedido que expira sozinho e a remarcação feita com o servidor fora do ar também chegam,
 * pela varredura do relógio.
 *
 * MARCAR não se repete quando a resposta não chegou (tempo esgotado): do lado de lá o
 * horário pode ter sido criado, e repetir marcaria duas vezes. Vira aviso para a equipe.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { partesNoFuso } from "@/lib/agenda/fuso";
import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";
import { logger } from "@/lib/logger";
import { nomesDosAtendentes } from "@/lib/users/nome-do-atendente";

import { chamarPlataforma, explicarErro, type OpcoesDeRede, type Resposta } from "./chamada";
import { noCaminho } from "./ler";
import type { Chamada, VariavelDoEnvio } from "./schema";
import { abrirChave, COLUNAS_DA_CONEXAO, conexaoDoBanco, type Conexao } from "./sincronizar";

const MAX_TENTATIVAS = 5;
const PASSAGEIROS = new Set(["http_429", "http_503", "rede"]);
const LIBERADO = new Set(["cancelled", "no_show"]);

type Compromisso = {
  id: string;
  organization_id: string;
  owner_user_id: string;
  starts_at: string;
  ends_at: string;
  time_zone: string;
  status: string;
  created_at: string;
  event_type_id: string | null;
  contact_id: string | null;
};
type Vinculo = {
  id: string;
  external_id: string | null;
  situacao: string;
  enviado_inicio: string | null;
  enviado_fim: string | null;
  tentativas: number;
};
export type Passo = "nada" | "marcar" | "remarcar" | "cancelar";

const mesmoInstante = (a: string | null, b: string) => a !== null && Date.parse(a) === Date.parse(b);

/** O que falta fazer lá, olhando o que há aqui. */
export function passoQueFalta(
  c: Pick<Compromisso, "status" | "starts_at" | "ends_at">,
  v: Pick<Vinculo, "situacao" | "enviado_inicio" | "enviado_fim"> | null,
): Passo {
  const estaLa = v?.enviado_inicio != null && v.situacao !== "cancelado";
  // Faltou não libera nada do lado de lá: o horário já passou.
  if (c.status === "no_show") return "nada";
  if (c.status === "cancelled") return estaLa ? "cancelar" : "nada";
  if (!estaLa) return v?.situacao === "cancelado" ? "nada" : "marcar";
  return mesmoInstante(v!.enviado_inicio, c.starts_at) && mesmoInstante(v!.enviado_fim, c.ends_at) ? "nada" : "remarcar";
}

const dois = (n: number) => String(n).padStart(2, "0");

async function variaveis(admin: SupabaseClient, c: Compromisso, idExterno: string | null): Promise<Record<VariavelDoEnvio, string>> {
  const [tipo, contato, nomes] = await Promise.all([
    c.event_type_id
      ? admin.from("calendar_event_types").select("name").eq("id", c.event_type_id).eq("organization_id", c.organization_id).maybeSingle()
      : null,
    c.contact_id
      ? admin.from("contacts").select("name, display_name, phone_number, email").eq("id", c.contact_id).eq("organization_id", c.organization_id).maybeSingle()
      : null,
    nomesDosAtendentes([c.owner_user_id]),
  ]);
  const ct = (contato?.data ?? null) as Record<string, string | null> | null;
  const i = partesNoFuso(new Date(c.starts_at), c.time_zone);
  const f = partesNoFuso(new Date(c.ends_at), c.time_zone);
  return {
    inicio: new Date(c.starts_at).toISOString(),
    fim: new Date(c.ends_at).toISOString(),
    data: `${i.ano}-${dois(i.mes)}-${dois(i.dia)}`,
    hora: `${dois(i.hora)}:${dois(i.minuto)}`,
    hora_fim: `${dois(f.hora)}:${dois(f.minuto)}`,
    duracao: String(Math.round((Date.parse(c.ends_at) - Date.parse(c.starts_at)) / 60_000)),
    servico: String((tipo?.data as { name?: string } | null)?.name ?? ""),
    profissional: nomes.get(c.owner_user_id) ?? "",
    cliente_nome: (ct && nomeDoContato(ct)) ?? "",
    cliente_telefone: ct?.phone_number ?? "",
    cliente_email: ct?.email ?? "",
    agendamento_id: c.id,
    id_externo: idExterno ?? "",
  };
}

async function gravar(admin: SupabaseClient, v: Vinculo, org: string, campos: Record<string, unknown>): Promise<void> {
  const { error } = await admin
    .from("agenda_externa_vinculos")
    .update({ ...campos, updated_at: new Date().toISOString() })
    .eq("id", v.id)
    .eq("organization_id", org);
  if (error) logger.error("[agenda-externa] vínculo não gravado", { vinculo_id: v.id, error: error.message });
}

/** O aviso não leva nome. De quem pediu para ser esquecido, não leva nem o vínculo. */
async function avisar(admin: SupabaseClient, org: string, appointmentId: string, title: string, body: string) {
  const { data } = await admin
    .from("calendar_appointments")
    .select("contacts(is_anonymized)")
    .eq("organization_id", org)
    .eq("id", appointmentId)
    .maybeSingle();
  const esquecido = (data as { contacts?: { is_anonymized?: boolean } | null } | null)?.contacts?.is_anonymized === true;
  await admin.from("agent_inbox_items").insert({
    organization_id: org,
    kind: "other",
    severity: "critical",
    title,
    body,
    ...(esquecido ? {} : { ref_kind: "appointment", ref_id: appointmentId }),
  });
}

async function avisarEquipe(admin: SupabaseClient, conexao: Conexao, c: Compromisso, passo: Exclude<Passo, "nada">, erro: string) {
  const p = partesNoFuso(new Date(c.starts_at), c.time_zone);
  await avisar(
    admin,
    conexao.organization_id,
    c.id,
    `Não consegui ${passo} um horário em "${conexao.nome}"`,
    `O horário de ${dois(p.dia)}/${dois(p.mes)} às ${dois(p.hora)}:${dois(p.minuto)} está certo aqui, mas não chegou à outra plataforma. ${erro} Ajuste lá à mão, ou tente de novo em Configurações, Agenda de outra plataforma.`,
  );
}

function temIdNaUrlOuNoCorpo(ch: Chamada): boolean {
  return /\{\{\s*id_externo\s*\}\}/.test(ch.url + ch.corpo);
}

/** Deixa a plataforma igual ao compromisso daqui. Devolve o que aconteceu. */
export async function igualarNaPlataforma(
  admin: SupabaseClient,
  conexao: Conexao,
  c: Compromisso,
  opts: OpcoesDeRede = {},
): Promise<"nada" | "enviado" | "tentar" | "falhou"> {
  const escrita = conexao.escrita;
  if (!escrita) return "nada";
  const org = conexao.organization_id;
  const colunas = "id, external_id, situacao, enviado_inicio, enviado_fim, tentativas";
  const ler = async () =>
    (
      await admin
        .from("agenda_externa_vinculos")
        .select(colunas)
        .eq("organization_id", org)
        .eq("conexao_id", conexao.id)
        .eq("appointment_id", c.id)
        .maybeSingle()
    ).data as Vinculo | null;

  let v = await ler();
  const passo = passoQueFalta(c, v);
  if (passo === "nada") return "nada";
  // Compromisso de antes da ligação: a pessoa já o tem do outro lado, ou não o quer lá.
  if (!v && Date.parse(c.created_at) < Date.parse(conexao.created_at)) return "nada";
  if (!v) {
    await admin
      .from("agenda_externa_vinculos")
      .upsert(
        { organization_id: org, conexao_id: conexao.id, appointment_id: c.id },
        { onConflict: "conexao_id,appointment_id", ignoreDuplicates: true },
      );
    v = await ler();
    if (!v) return "falhou";
  }
  // A reserva: só um processo manda por vez. `falhou` espera alguém pedir de novo.
  const { data: minha } = await admin
    .from("agenda_externa_vinculos")
    .update({ situacao: "enviando", updated_at: new Date().toISOString() })
    .eq("id", v.id)
    .eq("organization_id", org)
    .in("situacao", ["tentar", "enviado"])
    .select("id");
  if (!minha?.length) return "nada";

  if (passo === "marcar") {
    // Já está lá no mesmo horário (foi a própria plataforma que criou aqui pela API).
    const { data: igual } = await admin
      .from("agenda_externa_ocupacoes")
      .select("external_id")
      .eq("organization_id", org)
      .eq("conexao_id", conexao.id)
      .eq("starts_at", c.starts_at)
      .eq("ends_at", c.ends_at)
      .limit(1);
    if (igual?.length) {
      await gravar(admin, v, org, {
        situacao: "enviado",
        external_id: igual[0]!.external_id,
        enviado_inicio: c.starts_at,
        enviado_fim: c.ends_at,
      });
      return "enviado";
    }
  }

  const chave = await abrirChave(admin, conexao.chave_enc);
  const chamar = async (ch: Chamada, rotulo: string): Promise<Resposta> => {
    if (chave === undefined) return { ok: false, status: null, texto: "", erro: "chave" };
    if (temIdNaUrlOuNoCorpo(ch) && !v!.external_id) return { ok: false, status: null, texto: "", erro: "sem_id" };
    return chamarPlataforma(
      {
        ...ch,
        vars: await variaveis(admin, c, v!.external_id),
        chave,
        cabecalho: conexao.chave_cabecalho,
        repeticao: `${v!.id}-${rotulo}-${Date.parse(c.starts_at)}`,
      },
      opts,
    );
  };
  const falhar = async (erro: string | undefined, qual: Exclude<Passo, "nada">, repetivel: boolean) => {
    const passageiro = PASSAGEIROS.has(erro ?? "") || (repetivel && erro === "timeout");
    const tentativas = v!.tentativas + 1;
    const explicado =
      erro === "sem_id"
        ? "A plataforma não devolveu o código do agendamento quando ele foi criado."
        : erro === "chave"
          ? "Não consegui abrir a chave guardada. Digite a chave de novo."
          : erro === "sem_chamada"
            ? "Falta configurar esse envio."
            : explicarErro(erro);
    const deNovo = passageiro && tentativas < MAX_TENTATIVAS;
    await gravar(admin, v!, org, { situacao: deNovo ? "tentar" : "falhou", tentativas, ultimo_erro: explicado });
    if (!deNovo) await avisarEquipe(admin, conexao, c, qual, explicado);
    return deNovo ? ("tentar" as const) : ("falhou" as const);
  };
  const marcar = async () => {
    const r = await chamar(escrita.marcar, "marcar");
    if (!r.ok) return falhar(r.erro, "marcar", false);
    let id: unknown;
    try {
      id = noCaminho(JSON.parse(r.texto), escrita.id_retorno);
    } catch {
      id = undefined;
    }
    await gravar(admin, v!, org, {
      situacao: "enviado",
      external_id: typeof id === "string" || typeof id === "number" ? String(id).slice(0, 300) : null,
      enviado_inicio: c.starts_at,
      enviado_fim: c.ends_at,
      tentativas: 0,
      ultimo_erro: null,
    });
    return "enviado" as const;
  };

  if (passo === "marcar") return marcar();
  if (passo === "remarcar" && escrita.remarcar) {
    const r = await chamar(escrita.remarcar, "remarcar");
    if (!r.ok) return falhar(r.erro, "remarcar", true);
    await gravar(admin, v, org, {
      situacao: "enviado",
      enviado_inicio: c.starts_at,
      enviado_fim: c.ends_at,
      tentativas: 0,
      ultimo_erro: null,
    });
    return "enviado";
  }
  // Cancelar — ou remarcar numa plataforma que só sabe criar e cancelar.
  if (!escrita.cancelar) return falhar("sem_chamada", passo, false);
  const r = await chamar(escrita.cancelar, "cancelar");
  // 404/410 ao cancelar: já não está lá, que é o que se queria.
  if (!r.ok && r.status !== 404 && r.status !== 410) return falhar(r.erro, passo, true);
  if (passo === "cancelar") {
    await gravar(admin, v, org, { situacao: "cancelado", tentativas: 0, ultimo_erro: null });
    return "enviado";
  }
  // Solta o horário velho antes de criar o novo: se cair no meio, a volta só marca.
  await gravar(admin, v, org, { situacao: "enviando", external_id: null, enviado_inicio: null, enviado_fim: null });
  return marcar();
}

const COLUNAS_DO_COMPROMISSO =
  "id, organization_id, owner_user_id, starts_at, ends_at, time_zone, status, created_at, event_type_id, contact_id";

/** Um compromisso mudou: iguala em cada plataforma ligada que vale para quem atende. */
export async function enviarCompromisso(
  admin: SupabaseClient,
  organizationId: string,
  appointmentId: string,
  opts: OpcoesDeRede = {},
): Promise<Record<string, number>> {
  const contagem: Record<string, number> = {};
  const { data: conexoes, error } = await admin
    .from("agenda_externa_conexoes")
    .select(COLUNAS_DA_CONEXAO)
    .eq("organization_id", organizationId)
    .eq("ativa", true)
    .not("escrita", "is", null);
  if (error) throw new Error(error.message);
  if (!conexoes?.length) return contagem;
  const { data: c, error: erroC } = await admin
    .from("calendar_appointments")
    .select(COLUNAS_DO_COMPROMISSO)
    .eq("organization_id", organizationId)
    .eq("id", appointmentId)
    .maybeSingle();
  if (erroC) throw new Error(erroC.message);
  if (!c) return contagem;
  const compromisso = c as Compromisso;
  for (const linha of conexoes) {
    const conexao = conexaoDoBanco(linha as Record<string, unknown>);
    if (!conexao) continue;
    // Passou para outra pessoa: nesta agenda ele deixou de existir (sem vínculo, não faz nada).
    const daqui = !conexao.owner_user_id || conexao.owner_user_id === compromisso.owner_user_id;
    const r = await igualarNaPlataforma(
      admin,
      conexao,
      daqui ? compromisso : { ...compromisso, status: "cancelled" },
      opts,
    );
    contagem[r] = (contagem[r] ?? 0) + 1;
  }
  return contagem;
}

/** A varredura: o que ficou para tentar de novo, o que mudou sem aviso e o que travou no meio. */
export async function enviarPendentes(admin: SupabaseClient, organizationId?: string): Promise<{ enviados: number; falhas: number }> {
  const agora = Date.now();
  let travados = admin
    .from("agenda_externa_vinculos")
    .update({ situacao: "falhou", ultimo_erro: "O envio foi interrompido no meio. Confira na outra plataforma." })
    .eq("situacao", "enviando")
    .lt("updated_at", new Date(agora - 5 * 60_000).toISOString());
  if (organizationId) travados = travados.eq("organization_id", organizationId);
  const { data: presos } = await travados.select("organization_id, appointment_id");
  for (const p of presos ?? []) {
    await avisar(
      admin,
      p.organization_id,
      p.appointment_id,
      "Confira um horário na outra plataforma de agenda",
      "O envio foi interrompido no meio e não sei se chegou lá. Abra o compromisso e compare.",
    );
  }
  const { data, error } = await admin.rpc("fn_agenda_externa_pendentes", { p_org: organizationId ?? null });
  if (error) throw new Error(error.message);
  let enviados = 0;
  let falhas = presos?.length ?? 0;
  for (const linha of (data ?? []) as Array<{ organization_id: string; appointment_id: string }>) {
    const r = await enviarCompromisso(admin, linha.organization_id, linha.appointment_id);
    enviados += r.enviado ?? 0;
    falhas += r.falhou ?? 0;
  }
  return { enviados, falhas };
}
