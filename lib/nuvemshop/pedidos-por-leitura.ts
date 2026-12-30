/**
 * Pedidos da loja Nuvemshop ligada pelo CÓDIGO (aplicativo sob medida).
 *
 * Por que LER, e não receber aviso: o aviso da Nuvemshop é assinado com o segredo
 * do aplicativo, e o aplicativo que o lojista cria no painel entrega só o código
 * de acesso. Aceitar aviso sem assinatura deixaria qualquer um forjar venda.
 * Então o sistema pergunta: a cada 5 minutos, `GET /orders?updated_at_min=…`.
 *
 * O cursor (`store_metadata.pedidos_desde`) anda pela data de alteração, sempre
 * 2 minutos atrás do relógio, e `pedidos_vistos` guarda o que já foi entregue
 * nessa sobra. Assim pedido alterado no segundo da leitura não se perde, e o
 * mesmo estado não é entregue duas vezes.
 *
 * Janela com pedidos demais (a loja alterou milhares de uma vez) encolhe pela
 * metade a cada rodada até caber (`pedidos_janela_ms`), e volta ao normal depois.
 * Sem isso o ponto de leitura parava ali para sempre, sem erro nenhum.
 *
 * Só entra pedido CRIADO depois da conexão (`conectada_em`): mexer num pedido
 * antigo não pode mandar "pagamento confirmado" a quem comprou meses atrás.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { NuvemshopApiError } from "./api-client";
import {
  clienteDaLoja,
  entregarNaCaptacao,
  fonteDaLoja,
  gravarNaLoja,
  marcarTokenRecusado,
  type LojaConectada,
} from "./captacao";
import { avisoDoPedido } from "./venda";

/** `store_metadata.modo` da loja ligada pelo código. */
export const MODO_CODIGO = "codigo";

const SOBRA_MS = 2 * 60_000;
/** Depois de uma parada longa, a leitura recupera em pedaços deste tamanho. */
const JANELA_MS = 6 * 3_600_000;
/** Menor pedaço. Mais de 2.000 alterações nele: o ponto anda assim mesmo. */
const JANELA_MINIMA_MS = 60_000;
const POR_PAGINA = 100;
const PAGINAS = 20;
/** A Captação aceita 60 por minuto por fonte. */
const ENTREGAS = 40;

type Pedido = Record<string, unknown>;
export type ContaDaLoja = { entregues: number; ignorados: number; falhas: number };

const instante = (v: unknown): number | null => {
  const t = Date.parse(String(v ?? ""));
  return Number.isFinite(t) ? t : null;
};
const marca = (p: Pedido) => `${String(p.id)}|${String(p.updated_at)}`;

/** Os que faltam entregar, do mais antigo para o mais novo. PURO. */
export function pedidosNovos(
  lote: Pedido[],
  conectadaEm: number,
  vistos: ReadonlySet<string>,
): Pedido[] {
  return lote
    .filter((p) => {
      const criado = instante(p.created_at);
      return (
        instante(p.updated_at) !== null &&
        criado !== null &&
        criado >= conectadaEm &&
        !vistos.has(marca(p))
      );
    })
    .sort((a, b) => instante(a.updated_at)! - instante(b.updated_at)!);
}

export async function lerPedidosDaLoja(
  admin: SupabaseClient,
  loja: LojaConectada,
  agora: number,
): Promise<ContaDaLoja> {
  const conta: ContaDaLoja = { entregues: 0, ignorados: 0, falhas: 0 };
  const conectadaEm = instante(loja.storeMetadata.conectada_em) ?? agora;
  const desde = instante(loja.storeMetadata.pedidos_desde) ?? conectadaEm;
  const guardada = Number(loja.storeMetadata.pedidos_janela_ms);
  const janela = guardada >= JANELA_MINIMA_MS && guardada < JANELA_MS ? guardada : JANELA_MS;
  const ate = Math.min(agora, desde + janela);
  const guardados = Array.isArray(loja.storeMetadata.pedidos_vistos)
    ? loja.storeMetadata.pedidos_vistos.map(String)
    : [];

  const api = await clienteDaLoja(admin, loja);
  if (!api) return { ...conta, falhas: 1 };

  const lote: Pedido[] = [];
  let leuTudo = false;
  try {
    for (let pagina = 1; pagina <= PAGINAS; pagina++) {
      const busca = new URLSearchParams({
        updated_at_min: new Date(desde).toISOString(),
        updated_at_max: new Date(ate).toISOString(),
        per_page: String(POR_PAGINA),
        page: String(pagina),
      });
      const parte = await api.list<Pedido>(`/orders?${busca}`);
      lote.push(...parte);
      if (parte.length < POR_PAGINA) {
        leuTudo = true;
        break;
      }
    }
  } catch (err) {
    if (err instanceof NuvemshopApiError && (err.status === 401 || err.status === 403)) {
      await marcarTokenRecusado(admin, loja, `api_${err.status}_ao_ler_pedidos`);
    } else {
      logger.warn("[nuvemshop-pedidos] leitura falhou", {
        organization_id: loja.organizationId,
        error: (err as Error).message,
      });
    }
    // O cursor não anda: a próxima rodada lê de novo.
    return { ...conta, falhas: 1 };
  }

  if (!leuTudo && ate - desde > JANELA_MINIMA_MS) {
    await gravarNaLoja(admin, loja, {
      pedidos_janela_ms: Math.max(JANELA_MINIMA_MS, Math.floor((ate - desde) / 2)),
    });
    return conta;
  }
  if (!leuTudo) {
    logger.error("[nuvemshop-pedidos] pedidos demais no mesmo minuto; parte ficou sem leitura", {
      organization_id: loja.organizationId,
    });
    conta.falhas++;
  }

  // Onde o cursor para.
  let cursor = Math.min(ate, agora - SOBRA_MS);
  const vistos = new Set(guardados);
  for (const pedido of pedidosNovos(lote, conectadaEm, vistos)) {
    const quando = instante(pedido.updated_at)!;
    if (conta.entregues >= ENTREGAS) {
      cursor = Math.min(cursor, quando);
      break;
    }
    const aviso = avisoDoPedido(pedido);
    if (!aviso) {
      conta.ignorados++;
      vistos.add(marca(pedido));
      continue;
    }
    const fonte = await fonteDaLoja(admin, loja);
    const entrega = fonte ? await entregarNaCaptacao(admin, fonte, aviso) : null;
    if (!entrega || entrega.tipo === "tentar_depois") {
      if (entrega?.status !== 429) conta.falhas++;
      cursor = Math.min(cursor, quando);
      break;
    }
    if (entrega.tipo === "entregue") conta.entregues++;
    else conta.ignorados++;
    vistos.add(marca(pedido));
  }
  cursor = Math.max(cursor, desde);
  // Só o que a próxima leitura ainda pode trazer de volta.
  const manter = [...vistos].filter((v) => (instante(v.slice(v.indexOf("|") + 1)) ?? 0) >= cursor);
  if (cursor !== desde || manter.join() !== guardados.join()) {
    await gravarNaLoja(admin, loja, {
      pedidos_desde: new Date(cursor).toISOString(),
      pedidos_vistos: manter,
      // Coube: a próxima tenta o dobro, até voltar ao tamanho normal.
      ...(janela < JANELA_MS ? { pedidos_janela_ms: Math.min(JANELA_MS, janela * 2) } : {}),
    });
  }
  return conta;
}
