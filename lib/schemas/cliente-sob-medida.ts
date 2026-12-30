import { z } from "zod";

import { documentoValido } from "@/lib/billing/documento";
import { planoSobMedidaSchema } from "@/lib/billing/plano-sob-medida-schema";

const soDigitos = (v: string) => v.replace(/\D/g, "");
const telefone = z
  .string()
  .trim()
  // Guardado sem o 55: é como o Asaas recebe e como a pessoa digita.
  .transform((v) => soDigitos(v).replace(/^55(?=\d{10,11}$)/, ""))
  .refine((v) => v.length === 10 || v.length === 11, "Informe o número com DDD.");

/** O que o dono preenche para abrir a conta de um cliente com plano sob medida. */
export const clienteSobMedidaSchema = z.object({
  nome_completo: z
    .string()
    .trim()
    .max(120)
    .regex(/\S+\s+\S+/, "Informe o nome completo."),
  /** Nome da empresa; sem ele, a conta leva o nome da pessoa. */
  empresa: z.string().trim().max(120).optional(),
  email: z.string().trim().toLowerCase().pipe(z.string().email("Confira o e-mail.")),
  documento: z
    .string()
    .trim()
    .transform(soDigitos)
    .refine(documentoValido, "CPF ou CNPJ inválido. Confira os números."),
  telefone,
  /** Número que o cliente vai conectar; ele mesmo lê o QR code. */
  whatsapp_do_agente: telefone.optional(),
  plano: planoSobMedidaSchema,
});

export type ClienteSobMedida = z.infer<typeof clienteSobMedidaSchema>;
