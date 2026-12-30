/** O que o dono escolhe num plano sob medida. Sem banco: serve à rota e à tela. */
import { z } from "zod";

import {
  LISTA_DE_EXTRAS,
  RECURSOS_ESCOLHIVEIS,
  type ExtraCobradoAParte,
  type RecursoDoPlano,
} from "@/lib/billing/catalogo";

const DATA = /^\d{4}-\d{2}-\d{2}$/;
// Plano sob medida (0579): de 1 a 1000 em cada número, inclusive abaixo do
// pacote do Escala — o preço é o que o dono combinou.
const numero = z.number().int().min(1).max(1000);

export const planoSobMedidaSchema = z
  .object({
    /** Até quando vale, quando NÃO é cobrado pelo Asaas (renovação manual). */
    ate: z.string().regex(DATA, "Data no formato AAAA-MM-DD").optional(),
    /** Valor mensal combinado, em centavos — alimenta o MRR e, com Asaas, a cobrança. */
    valor_mensal_cents: z.number().int().min(0).max(100_000_000),
    limites: z.object({
      whatsapp: numero,
      agentes_ia: numero,
      chatbots: numero,
      pipelines: numero,
      usuarios: numero,
    }),
    /** Recursos do Escala que ficam DE FORA. Ausente = mantém tudo ligado. */
    recursos_desligados: z
      .array(z.enum(RECURSOS_ESCOLHIVEIS as [RecursoDoPlano, ...RecursoDoPlano[]]))
      .optional(),
    /** Extras cobrados à parte. Ausente = não mexe nos que já estão ligados. */
    extras: z
      .array(z.enum(LISTA_DE_EXTRAS as [ExtraCobradoAParte, ...ExtraCobradoAParte[]]))
      .optional(),
    /** Cobrar todo mês pelo Asaas, com o valor combinado (recorrência mensal). */
    cobrar_no_asaas: z.boolean().optional(),
    /** Vencimento da primeira fatura no Asaas. */
    primeiro_vencimento: z.string().regex(DATA, "Data no formato AAAA-MM-DD").optional(),
    /** CPF ou CNPJ, só quando a empresa ainda não é cliente no Asaas. */
    cpf_cnpj: z.string().trim().max(20).optional(),
    /** Confirma substituir uma assinatura do Asaas ainda em vigor. */
    substituir_assinatura_asaas: z.boolean().optional(),
  })
  .superRefine((b, ctx) => {
    if (b.cobrar_no_asaas) {
      if (!b.primeiro_vencimento)
        ctx.addIssue({
          code: "custom",
          path: ["primeiro_vencimento"],
          message: "Escolha o primeiro vencimento.",
        });
      if (b.valor_mensal_cents < 500)
        ctx.addIssue({
          code: "custom",
          path: ["valor_mensal_cents"],
          message: "O Asaas cobra a partir de R$ 5,00.",
        });
    } else if (!b.ate) {
      ctx.addIssue({ code: "custom", path: ["ate"], message: "Escolha até quando o plano vale." });
    }
  });

export type PedidoDePlanoSobMedida = z.infer<typeof planoSobMedidaSchema>;
