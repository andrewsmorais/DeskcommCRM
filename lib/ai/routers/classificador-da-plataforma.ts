/**
 * O MODELO DO CLASSIFICADOR DO ROTEADOR É DA PLATAFORMA.
 *
 * O roteador identifica a intenção da mensagem com um modelo de IA que roda na
 * chave da plataforma. Decisão do dono: o cliente não vê nem escolhe modelo de
 * IA (`docs/chataionline/DECISOES-DO-DONO.md`). Auditoria de 14/12/2026: a
 * tela do roteador, o GET e o PATCH deixam essas chaves só para quem é dono da
 * plataforma; o resto da `config` (fixação, confiança mínima) segue do cliente.
 */

/** As chaves de `ai_routers.config` que escolhem o modelo do classificador. */
export const CHAVES_DO_CLASSIFICADOR = ["classifier_model", "classifier_provider"] as const;

/** A config do roteador sem o modelo do classificador. */
export function semClassificador(
  config: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const saida = { ...(config ?? {}) };
  for (const chave of CHAVES_DO_CLASSIFICADOR) delete saida[chave];
  return saida;
}
