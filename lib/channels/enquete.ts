/**
 * Escolhas como ENQUETE do WhatsApp — o "só tocar" do número por QR Code.
 *
 * ─── Por que enquete, e não botão ───────────────────────────────────────────
 *
 * No motor NOWEB do WAHA (o que este produto usa), botão é recurso obsoleto e
 * a lista não existe. A enquete existe: o NOWEB envia (`POST /api/sendPoll`) e
 * recebe o voto (`poll.vote`). Decisão do dono em 20/12/2026: o cliente só
 * toca, não escreve. Ver `docs/chataionline/menu-de-cliques.md`.
 *
 * ─── O voto volta como TEXTO da opção ──────────────────────────────────────
 *
 * `lib/waha/ingest.ts` grava o voto como mensagem do contato com o texto da
 * opção escolhida, e o chatbot já reconhece opção pelo texto
 * (`opcaoEscolhida`). Por isso as opções vão INTEIRAS: cortar uma faria o voto
 * voltar com um texto que não é opção nenhuma. Quando alguma não cabe, a
 * enquete inteira não sai — sai o texto numerado de sempre.
 *
 * ─── Plano B, sempre ────────────────────────────────────────────────────────
 *
 * `null` aqui = o adapter manda o texto numerado (o `body`, que já traz as
 * opções). O adapter também cai no texto quando o envio da enquete falha.
 */
import type { Escolhas } from "./escolhas";

/** Limites da enquete do WhatsApp (os que o aplicativo aceita). */
export const ENQUETE_MAX_OPCOES = 12;
export const ENQUETE_MIN_OPCOES = 2;
export const ENQUETE_MAX_LETRAS_DA_OPCAO = 100;
export const ENQUETE_MAX_LETRAS_DA_PERGUNTA = 255;

/** A pergunta que a enquete leva quando o passo não escreveu nenhuma. */
export const PERGUNTA_PADRAO_DA_ENQUETE = "Escolha uma opção:";

export interface PlanoDaEnquete {
  pergunta: string;
  opcoes: string[];
}

/** Como mandar estas escolhas como enquete, ou `null` (vai o texto numerado). */
export function planoDaEnquete(escolhas: Escolhas | null | undefined): PlanoDaEnquete | null {
  if (!escolhas?.enquete) return null;
  const opcoes = escolhas.opcoes.map((o) => o.trim());
  if (opcoes.length < ENQUETE_MIN_OPCOES || opcoes.length > ENQUETE_MAX_OPCOES) return null;
  if (opcoes.some((o) => o.length === 0 || o.length > ENQUETE_MAX_LETRAS_DA_OPCAO)) return null;
  // Opção repetida: o voto não diria qual das duas foi tocada.
  if (new Set(opcoes.map((o) => o.toLocaleLowerCase("pt-BR"))).size !== opcoes.length) return null;
  const pergunta = escolhas.pergunta.trim() || PERGUNTA_PADRAO_DA_ENQUETE;
  // Pergunta longa não é cortada: perderia justamente a explicação. Vai em texto.
  if (pergunta.length > ENQUETE_MAX_LETRAS_DA_PERGUNTA) return null;
  return { pergunta, opcoes };
}
