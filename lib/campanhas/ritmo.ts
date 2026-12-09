/**
 * O ritmo PRÓPRIO da campanha, por cima do ritmo do canal.
 *
 * ═══ Por que existe um ritmo a mais ═══
 *
 * O canal protege o número no dia a dia (`channel_knobs`: throttle de 1,2 s,
 * janela, warm-up, e o teto de `channel_sessions.daily_message_limit`). Isso
 * basta para atendimento, onde cada mensagem responde alguém que escreveu. Não
 * basta para lista FRIA: 30 mensagens em 30 minutos, do mesmo número, para quem
 * nunca falou com a empresa, é o padrão que o WhatsApp bane — e número banido
 * não volta em dias, volta em semanas de warm-up.
 *
 * ═══ Por que não há tabela nova (Spec 13 §4.1) ═══
 *
 * A "proteção de envio por conexão" que a Spec 13 desenha já existe neste repo,
 * com tela (`AntiBanSheet`) e motor (`decidePacing` + `pacing_ledger`). Este
 * módulo é só o OVERRIDE da campanha, e ele só sabe ir mais devagar: o efetivo é
 * o mais restritivo entre os dois, sempre. Campos `null` herdam o canal.
 *
 * Puro de propósito: "pode mandar agora?" é a decisão mais fácil de errar em
 * silêncio, e a mais cara quando erra.
 */

import { diaDaSemanaNoFuso, horaNoFuso } from "./relogio";

export interface RitmoDaCampanha {
  intervaloSegundos: number | null;
  /** Teto do sorteio do intervalo (0581). Nulo = intervalo fixo. */
  intervaloMaxSegundos?: number | null;
  /** Pausa maior depois de cada N mensagens do dia (0581). Nulo = sem pausa. */
  pausaACada?: number | null;
  pausaMinSegundos?: number | null;
  pausaMaxSegundos?: number | null;
  janelaInicioHora: number | null;
  janelaFimHora: number | null;
  /**
   * Horário por dia da semana (0583). Chave "0" (domingo) a "6" (sábado):
   * `{inicio, fim}` = a janela daquele dia; `null` = não envia naquele dia.
   * Dia sem chave usa a janela geral acima.
   */
  janelaPorDia?: JanelaPorDia | null;
  tetoDiario: number | null;
  tetoHorario: number | null;
}

export interface JanelaDoDia {
  inicio: number;
  fim: number;
}
export type JanelaPorDia = Partial<Record<"0" | "1" | "2" | "3" | "4" | "5" | "6", JanelaDoDia | null>>;

export interface EstadoDoEnvio {
  /** Quando a ÚLTIMA mensagem desta campanha saiu. `null` = nenhuma ainda. */
  ultimoEnvio: Date | null;
  /** Quantas desta campanha já saíram no dia local de hoje. */
  enviadasHoje: number;
  /** Quantas desta campanha saíram na última hora corrida. */
  enviadasNaUltimaHora: number;
}

export type MotivoDeEspera = "intervalo" | "fora_da_janela" | "teto_diario" | "teto_horario";

export type VetoDeRitmo =
  | { pode: true }
  | { pode: false; motivo: MotivoDeEspera; detalhe: string };

/** A hora local (0-23) do instante, no fuso dado. Reexportada por conveniência. */
export { horaNoFuso as horaLocal };

/**
 * Pode mandar agora?
 *
 * A ordem dos vetos é a do mais barato para o mais caro de descobrir, mas também
 * a da mensagem mais útil: "faltam 4 min" é diferente de "hoje acabou" e de
 * "fora do horário".
 *
 * Nada aqui é falha: ritmo é ESPERA. O destinatário continua pendente e a rodada
 * seguinte tenta de novo — marcar `failed` por ritmo faria a campanha perder
 * gente por estar funcionando como projetada.
 */
export function podeMandarAgora(
  ritmo: RitmoDaCampanha,
  estado: EstadoDoEnvio,
  agora: Date,
  fuso: string,
): VetoDeRitmo {
  if (ritmo.tetoDiario !== null && estado.enviadasHoje >= ritmo.tetoDiario) {
    return {
      pode: false,
      motivo: "teto_diario",
      detalhe: `A campanha já mandou ${estado.enviadasHoje} hoje, que é o teto dela.`,
    };
  }

  if (ritmo.tetoHorario !== null && estado.enviadasNaUltimaHora >= ritmo.tetoHorario) {
    return {
      pode: false,
      motivo: "teto_horario",
      detalhe: `A campanha já mandou ${estado.enviadasNaUltimaHora} na última hora, que é o teto dela.`,
    };
  }

  const dia = String(diaDaSemanaNoFuso(agora, fuso)) as keyof JanelaPorDia;
  const doDia = ritmo.janelaPorDia && dia in ritmo.janelaPorDia ? ritmo.janelaPorDia[dia] : undefined;
  if (doDia === null) {
    return { pode: false, motivo: "fora_da_janela", detalhe: "A campanha não envia neste dia da semana." };
  }
  const inicio = doDia ? doDia.inicio : ritmo.janelaInicioHora;
  const fim = doDia ? doDia.fim : ritmo.janelaFimHora;
  if (inicio !== null && fim !== null) {
    const hora = horaNoFuso(agora, fuso);
    if (hora < inicio || hora >= fim) {
      return {
        pode: false,
        motivo: "fora_da_janela",
        detalhe: `Fora do horário da campanha (${inicio}h-${fim}h).`,
      };
    }
  }

  const exigido = esperaExigida(ritmo, estado);
  if (exigido !== null && estado.ultimoEnvio) {
    const decorrido = (agora.getTime() - estado.ultimoEnvio.getTime()) / 1000;
    if (decorrido < exigido) {
      const faltam = Math.ceil(exigido - decorrido);
      return { pode: false, motivo: "intervalo", detalhe: `Faltam ${faltam}s para o próximo envio.` };
    }
  }

  return { pode: true };
}

/**
 * Sorteio ESTÁVEL entre `min` e `max`: a semente é o horário do último envio.
 * Precisa ser o mesmo número em todo tique até a próxima mensagem sair — um
 * sorteio novo a cada minuto do cron faria a espera "andar" e quase sempre
 * cair no menor valor. Muda a cada envio, que é o que importa para o WhatsApp
 * não ver um ritmo de máquina.
 */
export function sorteioEstavel(min: number, max: number, semente: number): number {
  if (max <= min) return min;
  let x = Math.floor(Math.abs(semente)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return min + (x % (max - min + 1));
}

/**
 * Quantos segundos a próxima mensagem espera depois da anterior (0581):
 *   - o intervalo, sorteado entre `intervaloSegundos` e `intervaloMaxSegundos`;
 *   - e, quando as mensagens do dia fecham um bloco de `pausaACada`, a pausa
 *     maior, sorteada entre o mínimo e o máximo dela — vale a maior das duas.
 * Nulo quando a campanha não tem intervalo nem pausa (decide o número).
 */
export function esperaExigida(ritmo: RitmoDaCampanha, estado: EstadoDoEnvio): number | null {
  const semente = estado.ultimoEnvio ? Math.floor(estado.ultimoEnvio.getTime() / 1000) : 0;
  let exigido: number | null = null;
  if (ritmo.intervaloSegundos !== null) {
    exigido = sorteioEstavel(
      ritmo.intervaloSegundos,
      ritmo.intervaloMaxSegundos ?? ritmo.intervaloSegundos,
      semente,
    );
  }
  const { pausaACada, pausaMinSegundos, pausaMaxSegundos } = ritmo;
  if (
    pausaACada &&
    pausaMinSegundos &&
    estado.enviadasHoje > 0 &&
    estado.enviadasHoje % pausaACada === 0
  ) {
    const pausa = sorteioEstavel(pausaMinSegundos, pausaMaxSegundos ?? pausaMinSegundos, semente + 1);
    exigido = Math.max(exigido ?? 0, pausa);
  }
  return exigido;
}

/**
 * Quando faz sentido tentar de novo — o `next_attempt_at` do destinatário.
 *
 * Não é precisão de relógio: é para a fila não ser varrida a cada tique por uma
 * campanha que só volta amanhã. Erra sempre para MENOS (tenta um pouco antes),
 * porque quem tenta cedo recebe outro veto barato; quem tenta tarde perde janela.
 */
export function proximaTentativa(veto: VetoDeRitmo, agora: Date): Date | null {
  if (veto.pode) return null;
  const ms = agora.getTime();
  switch (veto.motivo) {
    case "intervalo":
      // O detalhe carrega os segundos que faltam; reconstruí-los seria duplicar
      // a conta. Um minuto é o grão do cron — abaixo disso não há ganho.
      return new Date(ms + 60_000);
    case "teto_horario":
      return new Date(ms + 10 * 60_000);
    case "fora_da_janela":
    case "teto_diario":
      return new Date(ms + 30 * 60_000);
  }
}
