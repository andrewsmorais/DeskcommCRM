/**
 * A agenda de OUTRA plataforma: o contrato do que a pessoa configura.
 *
 * Client-safe. Ler e mandar são independentes: quem só tem o link do calendário lê; quem
 * tem API lê e manda; quem só manda usa `nenhuma` na leitura.
 */
import { z } from "zod";

import { CABECALHOS_DA_CHAVE, METODOS_DO_WEBHOOK } from "@/lib/chatbot/passos";
import { corpoPersonalizadoValido } from "@/lib/chatbot/webhook-corpo";

export const MODOS_DE_LEITURA = ["ical", "api", "webhook", "nenhuma"] as const;
export type ModoDeLeitura = (typeof MODOS_DE_LEITURA)[number];

/** O que se pode usar em `{{...}}` no endereço e no corpo do envio. */
export const VARIAVEIS_DO_ENVIO = [
  "inicio",
  "fim",
  "data",
  "hora",
  "hora_fim",
  "duracao",
  "servico",
  "profissional",
  "cliente_nome",
  "cliente_telefone",
  "cliente_email",
  "agendamento_id",
  "id_externo",
] as const;
export type VariavelDoEnvio = (typeof VARIAVEIS_DO_ENVIO)[number];

const caminho = z.string().trim().max(160);
const url = z.string().trim().max(2000);

export const leituraSchema = z
  .object({
    url: url.default(""),
    /** Onde está a lista na resposta ("" = a própria resposta). */
    lista: caminho.default(""),
    /** Campo do início. "data+hora" junta dois campos. */
    inicio: caminho.default(""),
    fim: caminho.default(""),
    /** Sem campo de fim, quanto dura cada um. */
    duracao_min: z.number().int().min(5).max(1440).default(60),
    id: caminho.default(""),
    situacao: caminho.default(""),
    /** Valores da situação que liberam o horário, separados por vírgula. */
    cancelado: z.string().trim().max(300).default("cancelado,cancelada,canceled,cancelled"),
  })
  .strict();
export type Leitura = z.infer<typeof leituraSchema>;

const chamada = z
  .object({
    metodo: z.enum(METODOS_DO_WEBHOOK).default("POST"),
    url: url.min(1),
    corpo: z.string().max(8000).default(""),
  })
  .strict()
  .refine((c) => !c.corpo.trim() || corpoPersonalizadoValido(c.corpo), {
    message: "O corpo precisa ser um JSON válido.",
    path: ["corpo"],
  });

export const escritaSchema = z
  .object({
    marcar: chamada,
    /** Onde vem o id do agendamento na resposta de lá. Sem ele não dá para cancelar por id. */
    id_retorno: caminho.default("id"),
    remarcar: chamada.nullable().default(null),
    cancelar: chamada.nullable().default(null),
  })
  .strict();
export type Escrita = z.infer<typeof escritaSchema>;
export type Chamada = Escrita["marcar"];

const base = z
  .object({
    nome: z.string().trim().min(2).max(80),
    owner_user_id: z.string().uuid().nullable().default(null),
    ativa: z.boolean().default(true),
    leitura_modo: z.enum(MODOS_DE_LEITURA),
    leitura: leituraSchema.default(leituraSchema.parse({})),
    escrita: escritaSchema.nullable().default(null),
    /** Texto aberto: cifrado antes de gravar. Ausente = mantém a que já está; "" = tira. */
    chave: z.string().trim().max(2000).optional(),
    chave_cabecalho: z.enum(CABECALHOS_DA_CHAVE).default("Authorization"),
  })
  .strict();

export const conexaoSchema = base.superRefine((c, ctx) => {
  const falta = (campo: string, message: string) => ctx.addIssue({ code: "custom", path: ["leitura", campo], message });
  if ((c.leitura_modo === "ical" || c.leitura_modo === "api") && !c.leitura.url) falta("url", "Informe o endereço.");
  if ((c.leitura_modo === "api" || c.leitura_modo === "webhook") && !c.leitura.inicio)
    falta("inicio", "Informe o campo do início.");
  if (c.leitura_modo === "webhook" && !c.leitura.id) falta("id", "Informe o campo do código do agendamento.");
  if (c.leitura_modo === "nenhuma" && !c.escrita)
    ctx.addIssue({ code: "custom", path: ["leitura_modo"], message: "Escolha ler os horários, mandar os agendamentos, ou os dois." });
});
export type ConexaoEntrada = z.input<typeof conexaoSchema>;
export type ConexaoValida = z.infer<typeof conexaoSchema>;

/** O que volta para a tela: nunca a chave, só se existe. */
export type ConexaoNaTela = {
  id: string;
  nome: string;
  owner_user_id: string | null;
  ativa: boolean;
  leitura_modo: ModoDeLeitura;
  leitura: Leitura;
  escrita: Escrita | null;
  tem_chave: boolean;
  chave_cabecalho: (typeof CABECALHOS_DA_CHAVE)[number];
  endereco_do_aviso: string;
  situacao: "connecting" | "healthy" | "error";
  ultimo_erro: string | null;
  last_sync_at: string | null;
  envios_com_falha: number;
};

/** Os servidores citados na configuração: se mudar algum, a chave guardada não vai junto. */
export function servidoresDaConexao(c: Pick<ConexaoValida, "leitura" | "escrita">): Set<string> {
  const urls = [c.leitura.url, c.escrita?.marcar.url, c.escrita?.remarcar?.url, c.escrita?.cancelar?.url];
  const s = new Set<string>();
  for (const u of urls) {
    const origem = /^(?:https?|webcal):\/\/[^/?#]+/i.exec(u ?? "")?.[0];
    if (origem) s.add(origem.toLowerCase());
  }
  return s;
}

/** O servidor do endereço é fixo: variável ali mandaria a chave para onde o cliente escrevesse. */
export function servidorTemVariavel(u: string): boolean {
  return /^[^/]*\/\/[^/?#]*\{\{/.test(u) || !/^https?:\/\//i.test(u);
}
