/**
 * Configuração técnica do agente: quem pode ver e mudar.
 *
 * No ChatAI Online a chave de IA é da PLATAFORMA (o custo é do dono) e o
 * cliente final não sabe o que é provedor, modelo ou chave de API. Por isso
 * estes campos só existem para o super-admin da plataforma. Para qualquer
 * outra pessoa, a tela esconde os cards e o SERVIDOR trava os valores — sem a
 * trava no servidor, esconder a tela não protegeria nada: o mesmo payload
 * chega por uma chamada direta.
 *
 * Os cinco caminhos que gravam versão de agente passam por `travarConfigTecnica`:
 * `app/app/ai/agents/[id]/_actions.ts` (rascunho e criação),
 * `app/api/v1/ai/agents/route.ts` (criação), `.../versions/route.ts` (nova
 * versão) e `.../versions/[vid]/route.ts` (edição de rascunho).
 *
 * O sexto caminho, `.../reconcile/route.ts` (recuperação do agente legado), não
 * usa o payload de versão: ele troca provedor e modelo pelos de
 * `configTecnicaDaPlataforma()` para quem não é o dono (auditoria run-6, C3).
 */
import { IDS_DE_PROVEDOR } from "@/lib/ai/pontos/provedores";

export const CAMPOS_TECNICOS = [
  "provider",
  "model",
  "credential_id",
  "operator_model",
  "max_steps",
  "token_budget",
  "cost_budget_cents",
  "history_message_window",
  "history_token_window",
] as const;

export type CampoTecnico = (typeof CAMPOS_TECNICOS)[number];

export type ConfigTecnica = {
  provider: (typeof IDS_DE_PROVEDOR)[number];
  model: string;
  credential_id: string | null;
  operator_model: string | null;
  max_steps: number;
  token_budget: number;
  cost_budget_cents: number;
  history_message_window: number;
  history_token_window: number;
};

const PROVEDOR_PADRAO = "openai";
const MODELO_PADRAO = "gpt-5.4-nano";

/**
 * O que todo agente de cliente usa. Provedor e modelo vêm do ambiente
 * (`PLATAFORMA_IA_PROVEDOR`, `PLATAFORMA_IA_MODELO`), para o dono trocar o
 * modelo de todos sem abrir agente por agente. A chave é sempre a da
 * instalação (`credential_id: null`). Provedor desconhecido no ambiente cai
 * no padrão em vez de lançar: isto roda dentro de request handler.
 */
export function configTecnicaDaPlataforma(
  ambiente: Record<string, string | undefined> = process.env,
): ConfigTecnica {
  const pedido = (ambiente.PLATAFORMA_IA_PROVEDOR ?? "").trim();
  const provider = (IDS_DE_PROVEDOR as readonly string[]).includes(pedido)
    ? (pedido as ConfigTecnica["provider"])
    : PROVEDOR_PADRAO;
  const model = (ambiente.PLATAFORMA_IA_MODELO ?? "").trim() || MODELO_PADRAO;
  return {
    provider,
    model,
    credential_id: null,
    operator_model: null,
    max_steps: 10,
    token_budget: 50_000,
    cost_budget_cents: 50,
    history_message_window: 20,
    history_token_window: 8_000,
  };
}

/**
 * Resposta das rotas de LEITURA da configuração técnica (provedores, teto,
 * uso) para quem não é dono da plataforma. Até a auditoria de 14/12/2026 a
 * trava valia só nas telas e nas gravações; a leitura direta pela API seguia
 * entregando provedor, modelo, preços e teto ao gerente do cliente.
 */
export const MENSAGEM_SO_PLATAFORMA = "Disponível só para a plataforma.";

/**
 * Tira provedor, modelo e limites de uma linha (agente ou versão) para quem
 * não é dono da plataforma. Também tira a versão publicada embutida
 * (`versao_publicada`), que a lista de agentes pede com provedor e modelo.
 */
export function ocultarConfigTecnica<T extends Record<string, unknown>>(linha: T, pode: boolean): T {
  if (pode) return linha;
  const saida: Record<string, unknown> = { ...linha };
  for (const campo of CAMPOS_TECNICOS) delete saida[campo];
  delete saida.versao_publicada;
  // O `config` legado do agente (`ai_agents.config`) guarda escolhas do CLIENTE
  // (voz, comandos do celular) e também chaves técnicas: só estas saem.
  if (saida.config && typeof saida.config === "object" && !Array.isArray(saida.config)) {
    saida.config = semChavesTecnicasDoConfig(saida.config as Record<string, unknown>);
  }
  return saida as T;
}

/** As chaves de `ai_agents.config` que são configuração técnica da plataforma. */
export const CHAVES_TECNICAS_DO_CONFIG = [
  "temperature",
  "max_tokens",
  "voice_model",
  "model",
  "provider",
  // Limites do agente (auditoria run-6, reforço): quantas mensagens de histórico
  // e quantos trechos do acervo entram no prompt pesam na conta de IA da
  // instalação — e o cliente nunca vê nem escolhe limite (DECISOES-DO-DONO).
  "context_message_window",
  "rag_top_k",
  "rag_similarity_threshold",
] as const;

export function semChavesTecnicasDoConfig(config: Record<string, unknown>): Record<string, unknown> {
  const saida = { ...config };
  for (const chave of CHAVES_TECNICAS_DO_CONFIG) delete saida[chave];
  return saida;
}

/**
 * Para quem não é dono: a IA que a versão vai usar tem chave? O cliente não vê
 * provedor, modelo nem chave, mas precisa saber se o agente vai responder.
 * Mesma régua de `travarConfigTecnica` em modo `insert`: vale a versão-base
 * (o que o dono configurou) ou, sem ela, o padrão da plataforma.
 */
export function iaProntaParaOCliente(args: {
  base?: { provider?: unknown; credential_id?: unknown } | null;
  credenciais: Array<{
    id: string;
    is_active?: boolean | null;
    validated_at?: string | null;
    validation_error?: string | null;
  }>;
  provedoresDaInstalacao: string[];
  ambiente?: Record<string, string | undefined>;
}): boolean {
  const base = args.base && typeof args.base.provider === "string" ? args.base : null;
  if (base && typeof base.credential_id === "string" && base.credential_id) {
    const c = args.credenciais.find((x) => x.id === base.credential_id);
    return Boolean(c && c.is_active !== false && c.validated_at && !c.validation_error);
  }
  const provedor = base ? String(base.provider) : configTecnicaDaPlataforma(args.ambiente).provider;
  return args.provedoresDaInstalacao.includes(provedor);
}

/**
 * Preenche os campos técnicos de um payload de versão que chegou SEM eles,
 * antes da validação, para quem não é dono da plataforma. Os campos que vierem
 * são sobrescritos do mesmo jeito: quem decide é a plataforma.
 */
export function preencherConfigTecnica(
  payload: unknown,
  opts: { pode: boolean; base?: Partial<Record<CampoTecnico, unknown>> | null },
): unknown {
  if (opts.pode || !payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  return travarConfigTecnica(payload as Record<string, unknown>, {
    pode: false,
    modo: "insert",
    base: opts.base ?? null,
  });
}

/** Só o super-admin da plataforma, fora de sessão de suporte. */
export function podeEditarConfigTecnica(user: {
  is_platform_admin?: boolean | null;
  support?: unknown;
}): boolean {
  return user.is_platform_admin === true && !user.support;
}

/**
 * Aplica a trava a um payload de versão.
 *
 * - `pode`: devolve o payload como veio.
 * - `patch`: tira os campos técnicos — o rascunho mantém o que já tinha.
 * - `insert`: os campos técnicos vêm da versão-base do agente (o que o dono
 *   configurou continua valendo) ou, sem base, do padrão da plataforma.
 */
export function travarConfigTecnica<T extends Record<string, unknown>>(
  payload: T,
  opts: {
    pode: boolean;
    modo: "insert" | "patch";
    base?: Partial<Record<CampoTecnico, unknown>> | null;
    ambiente?: Record<string, string | undefined>;
  },
): T {
  if (opts.pode) return payload;
  const saida: Record<string, unknown> = { ...payload };
  if (opts.modo === "patch") {
    for (const campo of CAMPOS_TECNICOS) delete saida[campo];
    return saida as T;
  }
  const padrao = configTecnicaDaPlataforma(opts.ambiente);
  const base = opts.base && typeof opts.base.provider === "string" ? opts.base : null;
  for (const campo of CAMPOS_TECNICOS) {
    saida[campo] = base && campo in base ? base[campo] : padrao[campo];
  }
  return saida as T;
}
