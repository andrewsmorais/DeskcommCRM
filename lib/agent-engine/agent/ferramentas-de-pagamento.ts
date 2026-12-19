/**
 * As duas ferramentas de COBRANÇA do agente (0589) — só existem no turno quando
 * a organização conectou um banco em Configurações › Pagamentos e a conexão
 * está ativa. Sem banco, o agente nem fica sabendo que a ferramenta existe
 * (nomear ferramenta ausente faz o modelo tentar chamá-la).
 *
 *  - `gerar_link_de_pagamento`: cria a cobrança no banco do cliente, ligada a
 *    esta conversa e ao negócio aberto do contato, e devolve o link. O negócio
 *    vai para "Aguardando pagamento" — é ali que o follow-up de recuperação se
 *    arma.
 *  - `consultar_pagamento`: a última cobrança da conversa, conferida no banco
 *    na hora se ainda pendente — para o agente responder "já caiu?" com o fato.
 *
 *  - `enviar_link_do_produto` (0592): para quem vende na Kiwify, Cakto, Hotmart
 *    ou Kirvano, ou cobra pelo link da Stone ou da Ton (0594) — o link de checkout
 *    de um produto que a empresa cadastrou, com o
 *    preço dela. Só existe quando há produto cadastrado; independe de banco.
 *
 * A organização e a conversa vêm do TURNO, nunca do modelo. A única escolha do
 * modelo é QUAL produto da lista — e o id é conferido de novo, na organização.
 */
import { z } from "zod";

import { createAdminClient } from "@/lib/supabase/admin";
import { conexaoDoAgente } from "@/lib/pagamentos/conexao";
import {
  acompanharLinkDeProduto,
  CobrancaRecusada,
  consultarCobrancaDaConversa,
  criarCobrancaParaConversa,
  VALOR_MINIMO_CENTS,
  type CobrancaParaOAgente,
} from "@/lib/pagamentos/cobrancas";
import { linkDaOrganizacao, linksDaOrganizacao, NOME_DA_PLATAFORMA } from "@/lib/pagamentos/links-de-produto";
import { emReais } from "@/lib/webhooks/plataformas-de-venda";

import { tool } from "../edge/llm/run-model-call";

export interface ContextoDasFerramentasDePagamento {
  organizationId: string;
  conversationId: string;
  agentId: string | null;
  noteRunError: (err: Error) => void;
}

/** Cada recusa em uma frase que diz ao modelo o que fazer em seguida. */
const O_QUE_FAZER: Record<CobrancaRecusada["codigo"], string> = {
  sem_banco: "A empresa não conectou um banco. Não prometa link; ofereça passar para uma pessoa da equipe.",
  banco_com_problema:
    "A conexão com o banco da empresa está com problema. Não prometa link agora; diga que um atendente vai enviar e peça ajuda humana.",
  valor_baixo: `O valor é baixo demais para cobrança (mínimo ${emReais(VALOR_MINIMO_CENTS)}). Confira o valor.`,
  valor_acima_do_teto:
    "O valor passa do limite que a empresa definiu para cobrança pelo agente. Não gere link; passe para uma pessoa da equipe.",
  valor_abaixo_do_negocio:
    "O valor é menor que o valor do negócio registrado pela empresa. Não gere link com desconto; passe para uma pessoa da equipe decidir.",
  conversa_nao_encontrada: "Não achei esta conversa. Siga atendendo sem link.",
  banco_recusou: "O banco recusou a cobrança. Não invente link; diga que vai verificar e peça ajuda humana.",
  banco_indisponivel: "O banco não respondeu agora. Tente de novo daqui a pouco, sem inventar link.",
  erro_interno: "Erro interno ao gerar a cobrança. Não invente link; siga atendendo.",
};

function paraOModelo(c: CobrancaParaOAgente) {
  return {
    link: c.link,
    valor: emReais(c.valorCents),
    descricao: c.descricao,
    estado:
      c.estado === "paid"
        ? "pago"
        : c.estado === "pending"
          ? "aguardando pagamento"
          : c.estado === "expired"
            ? "link vencido sem pagamento"
            : c.estado === "refunded"
              ? "estornado"
              : "cancelado",
    valido_ate: c.expiraEm,
    pago_em: c.pagaEm,
  };
}

/**
 * Monta as ferramentas, ou `null` quando a organização não tem nem banco ativo
 * nem produto cadastrado. Erro de leitura = sem a ferramenta (o turno segue).
 */
export async function ferramentasDePagamento(ctx: ContextoDasFerramentasDePagamento) {
  const admin = createAdminClient();
  const [conexao, produtos] = await Promise.all([
    conexaoDoAgente(admin, ctx.organizationId).catch(() => null),
    linksDaOrganizacao(admin, ctx.organizationId).catch(() => []),
  ]);
  // `unknown`: cada ferramenta tem o seu esquema; quem as junta é o turno (Object.assign).
  const ferramentas: Record<string, unknown> = {};
  if (conexao && conexao.estado === "active") Object.assign(ferramentas, ferramentasDoBanco(ctx, admin, conexao.tetoCents));
  if (produtos.length > 0) {
    ferramentas.enviar_link_do_produto = tool({
      description:
        "Devolve o link de checkout de um produto que a empresa vende (preço fixo, definido pela empresa), para você enviar ao cliente. " +
        "Use quando o cliente decidiu comprar UM destes produtos. Escolha pelo id da lista; nunca invente link nem preço. " +
        "Envie o link exatamente como veio. Produtos: " +
        produtos
          .map((pr) => `${pr.id} = ${pr.nome} (${emReais(pr.precoCents)}, ${NOME_DA_PLATAFORMA[pr.plataforma]})`)
          .join("; ") +
        ".",
      inputSchema: z.object({
        produto_id: z.string().uuid().describe("o id do produto, copiado da lista da descrição"),
      }),
      execute: async ({ produto_id }: { produto_id: string }) => {
        try {
          const produto = await linkDaOrganizacao(admin, ctx.organizationId, produto_id);
          if (!produto) {
            return {
              ok: false,
              error: { code: "produto_nao_encontrado", message: "Esse produto não está na lista. Confira o id e tente de novo." },
            };
          }
          await acompanharLinkDeProduto(admin, {
            organizationId: ctx.organizationId,
            conversationId: ctx.conversationId,
            agentId: ctx.agentId,
            produto,
          });
          return {
            ok: true,
            link: produto.link,
            produto: produto.nome,
            valor: emReais(produto.precoCents),
            message: "Envie este link ao cliente. Quando a compra for aprovada, a plataforma avisa o sistema.",
          };
        } catch (err) {
          ctx.noteRunError(err instanceof Error ? err : new Error(String(err)));
          return { ok: false, error: { code: "erro_interno", message: "Não consegui pegar o link agora. Siga atendendo sem inventar link." } };
        }
      },
    });
  }
  return Object.keys(ferramentas).length > 0 ? ferramentas : null;
}

/** As duas ferramentas do banco conectado (gerar link com valor e conferir). */
function ferramentasDoBanco(
  ctx: ContextoDasFerramentasDePagamento,
  admin: ReturnType<typeof createAdminClient>,
  tetoCents: number | null,
) {
  const teto = tetoCents !== null ? ` O limite por cobrança é ${emReais(tetoCents)}.` : "";

  return {
    gerar_link_de_pagamento: tool({
      description:
        "Gera um link de pagamento (Pix ou cartão) no banco da empresa, para ESTE cliente, e devolve o link para você enviar. " +
        "Use quando o cliente decidiu comprar e o valor está certo. O valor tem de sair das suas instruções, da base de " +
        "conhecimento ou do que a empresa definiu — NUNCA invente preço nem dê desconto que não esteja nas suas instruções. " +
        "Envie o link exatamente como veio, sem encurtar. O link vale 24 horas; se vencer, gere outro." +
        teto,
      inputSchema: z.object({
        valor_em_reais: z
          .number()
          .positive()
          .max(1_000_000)
          .describe("o valor total a cobrar, em reais (ex.: 197.90)"),
        descricao: z
          .string()
          .min(2)
          .max(200)
          .describe("o produto ou serviço pago, como o cliente vai ver na página de pagamento — sem o nome nem dados do cliente"),
      }),
      execute: async ({ valor_em_reais, descricao }: { valor_em_reais: number; descricao: string }) => {
        try {
          const cobranca = await criarCobrancaParaConversa(admin, {
            organizationId: ctx.organizationId,
            conversationId: ctx.conversationId,
            agentId: ctx.agentId,
            valorCents: Math.round(valor_em_reais * 100),
            descricao,
          });
          return {
            ok: true,
            ...paraOModelo(cobranca),
            message: cobranca.reaproveitada
              ? "Já havia um link válido deste valor para este cliente — reenvie este mesmo link."
              : "Link criado. Envie ao cliente. Quando o pagamento cair, o sistema registra sozinho.",
          };
        } catch (err) {
          if (err instanceof CobrancaRecusada) {
            return { ok: false, error: { code: err.codigo, message: O_QUE_FAZER[err.codigo] } };
          }
          ctx.noteRunError(err instanceof Error ? err : new Error(String(err)));
          return { ok: false, error: { code: "erro_interno", message: O_QUE_FAZER.erro_interno } };
        }
      },
    }),
    consultar_pagamento: tool({
      description:
        "Confere no banco se o cliente desta conversa já pagou o último link enviado. Use quando o cliente disser que pagou " +
        "ou perguntar do pagamento — responda com o resultado, nunca suponha.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const cobranca = await consultarCobrancaDaConversa(admin, ctx.organizationId, ctx.conversationId);
          if (!cobranca) {
            return { ok: true, estado: "nenhum link de pagamento foi enviado nesta conversa" };
          }
          return { ok: true, ...paraOModelo(cobranca) };
        } catch (err) {
          ctx.noteRunError(err instanceof Error ? err : new Error(String(err)));
          return {
            ok: false,
            error: {
              code: "erro_interno",
              message: "Não consegui conferir agora. Diga que vai verificar e não afirme que caiu.",
            },
          };
        }
      },
    }),
  };
}
