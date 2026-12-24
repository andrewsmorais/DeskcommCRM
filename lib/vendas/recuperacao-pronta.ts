/**
 * RECUPERAÇÃO DE VENDAS PRONTA — o que o botão "Ativar recuperação de vendas"
 * monta num funil de loja. PURO: quem grava é a rota
 * `app/api/v1/webhook-sources/[id]/recuperacao`.
 *
 * Três fluxos de TEXTO (sem IA), que valem em todos os planos
 * (`lib/billing/followup-pelo-chatbot.ts`): carrinho abandonado, Pix ou boleto
 * não pago e pagamento confirmado. Cada um nasce na etapa com o nome do evento,
 * e é para lá que o aviso da loja leva o negócio (`etapaDoEvento`).
 *
 * Por que não é um modelo do catálogo de follow-up (`lib/followup/modelos/`):
 * aquele catálogo é de clínica e proíbe variável no texto (dado de saúde). Aqui
 * a variável é o ponto: sem `{{produto}}` e `{{link_checkout}}` a mensagem não
 * diz o que ficou no carrinho nem leva ao pagamento.
 *
 * ⚠️ NENHUM CAMINHO SOMA 24 HORAS DE ESPERA. O publish exige modelo aprovado
 * para espera longa em canal com janela, e a mensagem de loja depois de um dia
 * já fala de um carrinho que o cliente esqueceu.
 *
 * ⚠️ RESPONDEU, PAROU (`cancel_on_reply`). Quem respondeu está falando com o
 * atendimento; o lembrete não fala por cima.
 */
import type { TriggerConfig } from "@/lib/followup/api-schemas";
import type { FlowEdge, FlowGraph, FlowNode } from "@/lib/followup/graph-schema";
import { ETAPAS_DO_EVENTO, normalizar } from "@/lib/webhooks/plataformas-de-venda";

const MIN_MS = 60_000;
const HORA_MS = 60 * MIN_MS;

export type PapelDaEtapa = "carrinho" | "aguardando" | "pago";

/** O nome com que a etapa é criada quando o funil não tem nenhuma que confira. */
export const NOME_PADRAO: Record<PapelDaEtapa, string> = {
  carrinho: "Carrinho abandonado",
  aguardando: "Aguardando pagamento",
  pago: "Pago",
};

const NOMES_DO_PAPEL: Record<PapelDaEtapa, readonly string[]> = {
  carrinho: ETAPAS_DO_EVENTO.carrinho_abandonado,
  aguardando: ETAPAS_DO_EVENTO.aguardando_pagamento,
  pago: ETAPAS_DO_EVENTO.compra_aprovada.filter((n) => n !== "cliente"),
};

export interface EtapaDoFunil {
  id: string;
  name: string;
  is_won: boolean;
  is_lost: boolean;
}

/**
 * Qual etapa do funil faz cada papel. A de pago cai na etapa de ganho quando
 * nenhum nome confere, igual ao `etapaDoEvento`. `null` = falta criar.
 */
export function etapasDoPapel(etapas: EtapaDoFunil[]): Record<PapelDaEtapa, EtapaDoFunil | null> {
  const porNome = (papel: PapelDaEtapa) => {
    for (const nome of NOMES_DO_PAPEL[papel]) {
      const achada = etapas.find((e) => normalizar(e.name) === nome);
      if (achada) return achada;
    }
    return null;
  };
  return {
    carrinho: porNome("carrinho"),
    aguardando: porNome("aguardando"),
    pago: porNome("pago") ?? etapas.find((e) => e.is_won) ?? null,
  };
}

interface Toque {
  esperaAntesMs?: number;
  rotulo: string;
  texto: string;
}

export interface FluxoPronto {
  papel: PapelDaEtapa;
  /** Vira o `name` do ponteiro (único por organização). */
  nome: string;
  toques: Toque[];
}

const SAUDACAO = 'Oi, {{primeiro_nome|"tudo bem"}}!';

export const FLUXOS_PRONTOS: readonly FluxoPronto[] = [
  {
    papel: "carrinho",
    nome: "Loja · Carrinho abandonado",
    toques: [
      {
        // Meia hora: muita gente só trocou de aba ou foi buscar o cartão.
        esperaAntesMs: 30 * MIN_MS,
        rotulo: "Lembra do carrinho",
        texto: `${SAUDACAO} Vi que você deixou {{produto|"alguns itens"}} no carrinho.{{#link_checkout}} Para terminar a compra, é só usar este link: {{link_checkout}}{{/link_checkout}} Se tiver alguma dúvida, me chama aqui.`,
      },
      {
        esperaAntesMs: 20 * HORA_MS,
        rotulo: "Último lembrete",
        texto:
          "Passando para lembrar do seu carrinho 🙂{{#link_checkout}} O link continua aqui: {{link_checkout}}{{/link_checkout}} Se precisar de ajuda para finalizar, é só responder esta mensagem.",
      },
    ],
  },
  {
    papel: "aguardando",
    nome: "Loja · Pix ou boleto não pago",
    toques: [
      {
        esperaAntesMs: 15 * MIN_MS,
        rotulo: "Lembra do pagamento",
        texto: `${SAUDACAO} Recebemos o seu pedido{{#produto}} de {{produto}}{{/produto}} e ele está aguardando o pagamento.{{#pix_copia_e_cola}} Se for Pix, este é o código copia e cola: {{pix_copia_e_cola}}{{/pix_copia_e_cola}}{{#link_checkout}} Você também pode pagar por aqui: {{link_checkout}}{{/link_checkout}} Qualquer dúvida, me chama.`,
      },
      {
        esperaAntesMs: 20 * HORA_MS,
        rotulo: "Último lembrete",
        texto:
          "Seu pedido{{#produto}} de {{produto}}{{/produto}} ainda está aguardando o pagamento. Se o Pix ou o boleto venceu, me avisa aqui que a gente ajuda você a finalizar.",
      },
    ],
  },
  {
    papel: "pago",
    nome: "Loja · Pagamento confirmado",
    toques: [
      {
        rotulo: "Confirma o pagamento",
        texto: `${SAUDACAO} Seu pagamento foi confirmado 🎉 Parabéns pela compra{{#produto}} de {{produto}}{{/produto}} e obrigado pela confiança. Se precisar de alguma coisa, é só chamar aqui.`,
      },
    ],
  },
];

function aresta(source: string, target: string): FlowEdge {
  return { id: `${source}__${target}`, source, target, priority: 0, condition: { type: "always" } };
}

/** O grafo em linha: início → (espera → mensagem)… → fim. Só peças que valem em todos os planos. */
export function grafoDoFluxo(fluxo: FluxoPronto): FlowGraph {
  const nodes: FlowNode[] = [
    { id: "inicio", type: "trigger", label: "Início", position: { x: 0, y: 0 }, config: {} },
  ];
  const edges: FlowEdge[] = [];
  let anterior = "inicio";
  let x = 0;
  fluxo.toques.forEach((toque, i) => {
    if (toque.esperaAntesMs !== undefined) {
      const id = `espera-${i + 1}`;
      const minutos = Math.round(toque.esperaAntesMs / MIN_MS);
      nodes.push({
        id,
        type: "wait",
        label: minutos >= 60 ? `Espera ${Math.round(minutos / 60)} h` : `Espera ${minutos} min`,
        position: { x: (x += 260), y: 0 },
        config: { mode: "fixed", duration_ms: toque.esperaAntesMs },
      });
      edges.push(aresta(anterior, id));
      anterior = id;
    }
    const id = `msg-${i + 1}`;
    nodes.push({
      id,
      type: "action",
      label: toque.rotulo,
      position: { x: (x += 260), y: 0 },
      config: { mode: "text", body: toque.texto },
    });
    edges.push(aresta(anterior, id));
    anterior = id;
  });
  nodes.push({
    id: "fim",
    type: "end",
    label: "Fim",
    position: { x: x + 260, y: 0 },
    config: { outcome: fluxo.papel === "pago" ? "converted" : "exhausted" },
  });
  edges.push(aresta(anterior, "fim"));
  return { nodes, edges };
}

export function gatilhoDoFluxo(stageId: string): TriggerConfig {
  return { kind: "stage_change", params: { stage_id: stageId }, cancel_on_reply: true };
}
