import "server-only";

import { activityLabel } from "@/lib/leads/activity-vocabulary";
import { createClient } from "@/lib/supabase/server";
import { inicioDoMes, variacao } from "./periodo";

/**
 * O que a tela Início mostra, lido do banco com a SESSÃO de quem abre a tela.
 *
 * Nada aqui usa a chave de serviço: a RLS decide o que entra em cada número, do
 * mesmo jeito que decide nas telas de onde estes números vêm (Conversas, Funil,
 * Conexões, Agentes). Atendente com visão restrita vê os atendimentos que ele
 * pode ver — o painel não sabe mais do que a pessoa.
 *
 * Todo número é contagem do que JÁ existe no sistema. A tela não calcula meta,
 * previsão nem pontuação: é a decisão do dono para o design de 09/12/2026 —
 * "nada inventado".
 *
 * Falha de leitura de um bloco vira `null` naquele bloco, e a tela mostra "—":
 * a página inicial não pode cair porque uma contagem falhou.
 */

export interface Indicador {
  valor: number | null;
  /** Variação sobre o mesmo trecho do mês anterior, em %; `null` = sem base. */
  variacao: number | null;
}

export interface NumeroDeWhatsApp {
  id: string;
  nome: string;
  telefone: string | null;
  conectado: boolean;
}

export interface AgenteResumo {
  id: string;
  nome: string;
  ativo: boolean;
}

export interface AtividadeRecente {
  id: string;
  negocio: string;
  atividade: string;
  valorCents: number | null;
  moeda: string | null;
  situacao: "open" | "won" | "lost" | null;
  quando: string;
}

export interface MesDoGrafico {
  inicio: string;
  ia: number;
  equipe: number;
}

export interface ResumoDoInicio {
  atendimentos: Indicador;
  leadsNovos: Indicador;
  vendas: Indicador;
  respostasDaIa: Indicador;
  vendidoNoMesCents: number | null;
  numeros: NumeroDeWhatsApp[] | null;
  agentes: AgenteResumo[] | null;
  atividades: AtividadeRecente[] | null;
  grafico: MesDoGrafico[] | null;
}

type Cliente = Awaited<ReturnType<typeof createClient>>;

const MESES_DO_GRAFICO = 6;

async function contar(
  consulta: PromiseLike<{ count: number | null; error: unknown }>,
): Promise<number | null> {
  try {
    const { count, error } = await consulta;
    return error ? null : (count ?? 0);
  } catch {
    return null;
  }
}

function indicador(atual: number | null, anterior: number | null): Indicador {
  return {
    valor: atual,
    variacao: atual === null || anterior === null ? null : variacao(atual, anterior),
  };
}

export async function lerResumoDoInicio(
  orgId: string,
  fuso: string | null | undefined,
  agora = new Date(),
): Promise<ResumoDoInicio> {
  const sb: Cliente = await createClient();

  // "Mesmo trecho do mês anterior": comparar 9 dias de dezembro com novembro
  // INTEIRO faria todo começo de mês parecer queda.
  const inicio = inicioDoMes(agora, fuso, 0);
  const inicioAnterior = inicioDoMes(agora, fuso, 1);
  const decorrido = agora.getTime() - inicio.getTime();
  const fimComparavel = new Date(Math.min(inicioAnterior.getTime() + decorrido, inicio.getTime()));
  const iso = (d: Date) => d.toISOString();

  const conversas = (de: Date, ate: Date) =>
    contar(
      sb
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .eq("is_group", false)
        .gte("created_at", iso(de))
        .lt("created_at", iso(ate)),
    );
  const leads = (de: Date, ate: Date) =>
    contar(
      sb
        .from("crm_leads")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .gte("created_at", iso(de))
        .lt("created_at", iso(ate)),
    );
  const vendas = (de: Date, ate: Date) =>
    contar(
      sb
        .from("crm_leads")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .eq("status", "won")
        .gte("closed_at", iso(de))
        .lt("closed_at", iso(ate)),
    );
  const respostas = (de: Date, ate: Date, via: readonly string[]) =>
    contar(
      sb
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .eq("direction", "outbound")
        .in("sent_via", via as string[])
        .gte("created_at", iso(de))
        .lt("created_at", iso(ate)),
    );

  const VIA_IA = ["ai"] as const;
  // Equipe = gente: pela tela do CRM ou pelo próprio celular conectado.
  const VIA_EQUIPE = ["user", "crm", "external_device"] as const;

  const meses = Array.from({ length: MESES_DO_GRAFICO }, (_, i) => {
    const de = inicioDoMes(agora, fuso, MESES_DO_GRAFICO - 1 - i);
    const ate = i === MESES_DO_GRAFICO - 1 ? agora : inicioDoMes(agora, fuso, MESES_DO_GRAFICO - 2 - i);
    return { de, ate };
  });

  const [
    atendAtual,
    atendAnterior,
    leadsAtual,
    leadsAnterior,
    vendasAtual,
    vendasAnterior,
    iaAtual,
    iaAnterior,
    grafico,
    vendido,
    numeros,
    agentes,
    atividades,
  ] = await Promise.all([
    conversas(inicio, agora),
    conversas(inicioAnterior, fimComparavel),
    leads(inicio, agora),
    leads(inicioAnterior, fimComparavel),
    vendas(inicio, agora),
    vendas(inicioAnterior, fimComparavel),
    respostas(inicio, agora, VIA_IA),
    respostas(inicioAnterior, fimComparavel, VIA_IA),
    Promise.all(
      meses.map(async ({ de, ate }) => {
        const [ia, equipe] = await Promise.all([
          respostas(de, ate, VIA_IA),
          respostas(de, ate, VIA_EQUIPE),
        ]);
        return ia === null || equipe === null ? null : { inicio: iso(de), ia, equipe };
      }),
    ).then((l) => (l.some((m) => m === null) ? null : (l as MesDoGrafico[]))),
    (async (): Promise<number | null> => {
      try {
        const { data, error } = await sb
          .from("crm_leads")
          .select("value_cents, currency")
          .eq("organization_id", orgId)
          .eq("status", "won")
          .gte("closed_at", iso(inicio))
          .lt("closed_at", iso(agora))
          .limit(5000);
        if (error || !data) return null;
        // Só real: somar moedas diferentes daria um número sem unidade.
        return data
          .filter((l) => !l.currency || l.currency === "BRL")
          .reduce((s, l) => s + (typeof l.value_cents === "number" ? l.value_cents : 0), 0);
      } catch {
        return null;
      }
    })(),
    (async (): Promise<NumeroDeWhatsApp[] | null> => {
      try {
        const { data, error } = await sb
          .from("channel_sessions")
          .select("id, display_name, phone_number, status")
          .eq("organization_id", orgId)
          .order("created_at", { ascending: true })
          .limit(12);
        if (error || !data) return null;
        return data.map((s) => ({
          id: s.id,
          // Nome que a pessoa deu ao número em Conexões; sem ele, o rótulo genérico.
          nome: typeof s.display_name === "string" && s.display_name.trim() ? s.display_name : "WhatsApp",
          telefone: s.phone_number,
          conectado: s.status === "WORKING",
        }));
      } catch {
        return null;
      }
    })(),
    (async (): Promise<AgenteResumo[] | null> => {
      try {
        const { data, error } = await sb
          .from("ai_agents")
          .select("id, name, is_active")
          .eq("organization_id", orgId)
          .is("archived_at", null)
          .order("priority", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: true })
          .limit(6);
        if (error || !data) return null;
        return data.map((a) => ({ id: a.id, nome: a.name, ativo: a.is_active }));
      } catch {
        return null;
      }
    })(),
    (async (): Promise<AtividadeRecente[] | null> => {
      try {
        const { data, error } = await sb
          .from("crm_lead_activities")
          .select("id, type, performed_at, lead:crm_leads(title, value_cents, currency, status)")
          .eq("organization_id", orgId)
          .not("lead_id", "is", null)
          .order("performed_at", { ascending: false })
          .limit(6);
        if (error || !data) return null;
        return data.map((a) => {
          const lead = (Array.isArray(a.lead) ? a.lead[0] : a.lead) as {
            title: string | null;
            value_cents: number | null;
            currency: string | null;
            status: "open" | "won" | "lost" | null;
          } | null;
          return {
            id: a.id,
            negocio: lead?.title ?? "—",
            atividade: activityLabel(a.type),
            valorCents: lead?.value_cents ?? null,
            moeda: lead?.currency ?? null,
            situacao: lead?.status ?? null,
            quando: a.performed_at,
          };
        });
      } catch {
        return null;
      }
    })(),
  ]);

  return {
    atendimentos: indicador(atendAtual, atendAnterior),
    leadsNovos: indicador(leadsAtual, leadsAnterior),
    vendas: indicador(vendasAtual, vendasAnterior),
    respostasDaIa: indicador(iaAtual, iaAnterior),
    vendidoNoMesCents: vendido,
    numeros,
    agentes,
    atividades,
    grafico,
  };
}
