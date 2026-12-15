/**
 * O servidor MCP do assistente do dono — SÓ LEITURA (pedido do dono, 15/12/2026).
 *
 * Três ferramentas, e nenhuma escreve:
 *   · `resumo_da_plataforma` — os números da Visão geral do painel;
 *   · `buscar_pessoa` — a mesma busca da tela "Buscar pessoa";
 *   · `historico_da_pessoa` — o mesmo histórico da tela, mais os pagamentos.
 *
 * Não há ferramenta de enviar mensagem, reembolsar, cancelar, apagar ou mudar
 * plano — o dono decidiu que essas ações ficam MANUAIS, na tela ou no Asaas. Um
 * teste (`lib/admin/mcp-do-dono.test.ts`) reprova ferramenta nova cujo nome não
 * esteja na lista fechada de leitura.
 *
 * O que sai daqui vai para um chat (Telegram): o CPF/CNPJ sai mascarado. O
 * conteúdo das conversas dos clientes nunca sai (não está nem nas funções do
 * banco). Toda chamada vira `platform_admin.leitura_pelo_assistente` na
 * auditoria, em nome de quem criou a chave, com o id da chave.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import type { ChaveValida } from "@/lib/admin/chave-de-leitura";
import { ROTULO_DA_SITUACAO, ROTULO_DO_PLANO } from "@/lib/admin/metricas";
import {
  buscarPessoas,
  lerHistorico,
  lerPagamentosDaEmpresa,
  lerVisaoGeral,
  mascararDocumento,
  termoValido,
  tipoDoTermo,
  TERMO_MAXIMO,
} from "@/lib/admin/painel-do-dono";
import { audit } from "@/lib/audit";

/** A lista FECHADA de ferramentas. Toda ferramenta é leitura; o teste confere. */
export const FERRAMENTAS_DO_DONO = ["resumo_da_plataforma", "buscar_pessoa", "historico_da_pessoa"] as const;
export type FerramentaDoDono = (typeof FERRAMENTAS_DO_DONO)[number];

/** Por chave: 60 chamadas por minuto. Um assistente conversando não chega perto. */
export const TETO_POR_MINUTO = 60;

type Resposta = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const texto = (dados: unknown): Resposta => ({ content: [{ type: "text", text: JSON.stringify(dados) }] });
const erro = (mensagem: string): Resposta => ({ isError: true, content: [{ type: "text", text: mensagem }] });

const rotuloDaSituacao = (s: string) => ROTULO_DA_SITUACAO[s as keyof typeof ROTULO_DA_SITUACAO] ?? s;
const rotuloDoPlano = (p: string) => ROTULO_DO_PLANO[p] ?? p;

export function criarMcpDoDono(chave: ChaveValida, requestId: string): McpServer {
  const server = new McpServer({ name: "painel-do-dono", version: "1.0.0" });

  const registrar = async (ferramenta: FerramentaDoDono, metadata: Record<string, unknown>, organizationId?: string) => {
    await audit({
      action: "platform_admin.leitura_pelo_assistente",
      actorUserId: chave.criadaPor,
      actingAsPlatformAdmin: true,
      bypassedRls: true,
      organizationId: organizationId ?? null,
      resourceType: organizationId ? "organization" : "platform",
      resourceId: organizationId ?? null,
      requestId,
      metadata: { ferramenta, chave_id: chave.id, ...metadata },
    });
  };

  /** O teto vem antes de qualquer leitura; recusa por teto também fica registrada. */
  const dentroDoTeto = async (ferramenta: FerramentaDoDono): Promise<boolean> => {
    const r = await checkRateLimit(`plataforma-mcp:${chave.id}`, TETO_POR_MINUTO, 60);
    if (!r.allowed) await registrar(ferramenta, { recusa: "teto_por_minuto" });
    return r.allowed;
  };

  server.registerTool(
    "resumo_da_plataforma",
    {
      description:
        "Números de hoje da plataforma ChatAI Online: pessoas usando agora, assinaturas ativas, em teste, atrasadas, canceladas, reembolsadas, receita mensal (MRR), assinaturas por plano, gasto de IA nos últimos 30 dias, cadastros do mês e pagamentos recebidos por mês (últimos 12 meses). Só leitura.",
      inputSchema: {
        incluir_empresas_de_teste: z.boolean().optional().describe("Contar também as empresas marcadas como teste. Padrão: não."),
      },
    },
    async ({ incluir_empresas_de_teste }) => {
      if (!(await dentroDoTeto("resumo_da_plataforma"))) return erro("Muitas consultas seguidas. Espere um minuto.");
      const r = await lerVisaoGeral(incluir_empresas_de_teste === true);
      await registrar("resumo_da_plataforma", { ok: r.ok });
      if (!r.ok) return erro("Não consegui ler os números agora.");
      const v = r.dados;
      return texto({
        usando_agora: v.usuarios?.agora ?? null,
        usaram_hoje: v.usuarios?.hoje ?? null,
        usaram_7_dias: v.usuarios?.semana ?? null,
        empresas_por_situacao: Object.fromEntries(
          Object.entries(v.situacoes)
            .filter(([k]) => k !== "total" && k !== "mrr_cents")
            .map(([k, n]) => [rotuloDaSituacao(k), n]),
        ),
        total_de_empresas: v.situacoes.total,
        receita_mensal_reais: (v.situacoes.mrr_cents ?? 0) / 100,
        assinaturas_ativas_por_plano: v.por_plano.map((p) => ({
          plano: rotuloDoPlano(p.plano),
          pagando: p.pagando,
          em_teste: p.teste,
          receita_mensal_reais: p.mrr_cents / 100,
        })),
        gasto_de_ia_30_dias_dolares: v.ia_30_dias_usd_cents / 100,
        ultimos_30_dias: v.no_mes,
        pagamentos_por_mes: v.pagamentos?.meses ?? null,
        pagamentos_completos: v.pagamentos?.completo ?? null,
        partes_que_falharam: v.falhas,
      });
    },
  );

  server.registerTool(
    "buscar_pessoa",
    {
      description:
        "Procura um cliente da plataforma pelo nome da pessoa, nome da empresa, e-mail, telefone ou CPF/CNPJ (mínimo 3 caracteres). Devolve as empresas encontradas com plano, situação e contato; o CPF/CNPJ sai mascarado. Use o organization_id do resultado em historico_da_pessoa. Só leitura.",
      inputSchema: {
        termo: z.string().max(TERMO_MAXIMO).describe("Nome, e-mail, telefone, CPF ou CNPJ."),
      },
    },
    async ({ termo }) => {
      if (!(await dentroDoTeto("buscar_pessoa"))) return erro("Muitas consultas seguidas. Espere um minuto.");
      const valido = termoValido(termo);
      if (!valido) return erro("Escreva pelo menos 3 letras ou números.");
      const r = await buscarPessoas(valido, 20);
      // O termo é dado pessoal: a auditoria guarda o TIPO, nunca o termo.
      await registrar("buscar_pessoa", {
        tipo_do_termo: tipoDoTermo(valido),
        resultados: r.ok ? r.dados.total : null,
      });
      if (!r.ok) return erro("Não consegui buscar agora.");
      return texto({
        total: r.dados.total,
        resultados: r.dados.resultados.map((p) => ({
          organization_id: p.organization_id,
          empresa: p.empresa,
          nome: p.nome,
          email: p.email,
          telefone: p.telefone,
          documento: mascararDocumento(p.documento),
          plano: rotuloDoPlano(p.plano),
          situacao: rotuloDaSituacao(p.situacao),
          entrou_em: p.entrou_em,
          achado_em: p.onde,
        })),
      });
    },
  );

  server.registerTool(
    "historico_da_pessoa",
    {
      description:
        "O histórico completo de um cliente (empresa): situação e plano da assinatura, datas de assinatura, cancelamento e reembolso, troca de plano pendente, cobranças no Asaas, linha do tempo de cobrança, pessoas da empresa e uso do sistema (contatos, agentes, números, conversas, gasto de IA). Não traz conteúdo de conversas. Só leitura.",
      inputSchema: {
        organization_id: z.string().uuid().describe("O organization_id que buscar_pessoa devolveu."),
      },
    },
    async ({ organization_id }) => {
      if (!(await dentroDoTeto("historico_da_pessoa"))) return erro("Muitas consultas seguidas. Espere um minuto.");
      const r = await lerHistorico(organization_id);
      if (!r.ok) {
        await registrar("historico_da_pessoa", { ok: false });
        return erro("Não consegui ler o histórico agora.");
      }
      if (!r.dados) {
        await registrar("historico_da_pessoa", { encontrada: false });
        return erro("Empresa não encontrada.");
      }
      const h = r.dados;
      const pagamentos = await lerPagamentosDaEmpresa(h.clientes_no_asaas);
      await registrar("historico_da_pessoa", { encontrada: true }, h.empresa.organization_id);
      const a = h.assinatura;
      return texto({
        empresa: { ...h.empresa, documento: mascararDocumento(h.empresa.documento) },
        assinatura: a
          ? {
              ...a,
              situacao: rotuloDaSituacao(a.situacao),
              plano: rotuloDoPlano(a.plano),
              valor_contratado_reais: a.valor_contratado_cents === null ? null : a.valor_contratado_cents / 100,
            }
          : null,
        situacao: a ? rotuloDaSituacao(a.situacao) : rotuloDaSituacao(h.situacao_sem_assinatura ?? "sem_assinatura"),
        pagamentos_no_asaas: pagamentos.ok ? pagamentos.dados : `indisponível (${pagamentos.motivo})`,
        linha_do_tempo: h.linha_do_tempo,
        pessoas: h.pessoas,
        uso: {
          ...h.uso,
          ia_por_mes: h.uso.ia_por_mes.map((m) => ({ mes: m.mes, dolares: Number(m.usd_cents) / 100 })),
        },
      });
    },
  );

  return server;
}
