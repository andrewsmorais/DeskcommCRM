import { followupGatilhoPresencaHandler } from "@/lib/followup/gatilho-presenca.handler";
import { followupGatilhoRetornoHandler } from "@/lib/followup/gatilho-retorno.handler";
/**
 * Centralised handler registration for the event_log dispatcher.
 *
 * Imported by the cron drain route (and the workers entry point) so a single
 * call wires every consumer. Keep it lightweight — no DB calls at import time.
 */

import { aiResponseHandler } from "@/workers/ai-response-worker.handler";
import { aiSentimentHandler } from "@/workers/ai-sentiment-worker.handler";
import { aiHandoffFromSentimentHandler } from "@/workers/ai-handoff-from-sentiment.handler";
import { ragIndexerHandler } from "@/workers/rag-indexer.handler";
import { lgpdExportHandler } from "@/workers/lgpd-export-worker.handler";
import { lgpdRedactHandler } from "@/workers/lgpd-redact-worker.handler";
import { automationRulesHandler } from "@/lib/automation/engine.handler";
import { followupReactivityHandler } from "@/lib/followup/reactivity.handler";
import { campanhaRespostaHandler } from "@/lib/campanhas/resposta.handler";
import { followupGatilhoEtapaHandler } from "@/lib/followup/gatilho-etapa.handler";
import { followupSaidaDaEtapaHandler } from "@/lib/followup/saida-da-etapa.handler";
import { followupGatilhoLeadHandler } from "@/lib/followup/gatilho-lead.handler";
import { followupGatilhoCasoHandler } from "@/lib/followup/gatilho-caso.handler";
import { casoNaCentralHandler } from "@/lib/escalacao/caso-na-central.handler";
import { mediaPersistHandler } from "@/workers/media-persist-worker.handler";
import { mediaDeriveHandler } from "@/workers/media-derive-worker.handler";
import { webPushInboundHandler } from "@/lib/notifications/push.handler";
import { conversaoDeQualificacaoHandler } from "@/lib/conversoes/qualificacao.handler";
import { conversaoDeVendaHandler } from "@/lib/conversoes/envio.handler";
import { avisoDeEtapaHandler } from "@/lib/leads/aviso-de-etapa.handler";
import { avisoDeCasoAoSuporteHandler } from "@/lib/escalacao/aviso-ao-suporte.handler";
import { avisoDePropostaNoWhatsAppHandler } from "@/lib/propostas/aviso-no-whatsapp.handler";
import { avisoDeAgendamentoNoWhatsAppHandler } from "@/lib/agenda/aviso-de-agendamento.handler";
import { agendaExternaHandler } from "@/lib/agenda/externa/envio.handler";
import { emailsTransacionaisHandler } from "@/lib/emails-transacionais/handler";
import { reatribuicaoHandler } from "@/lib/conversas/reatribuicao.handler";
import { registerHandler } from "@/lib/event-log/dispatcher";
import { nuvemshopPedidoHandler } from "@/lib/nuvemshop/pedido.handler";

let _registered = false;

export function ensureHandlersRegistered(): void {
  if (_registered) return;
  // Follow-up de inbound ANTES do LLM: no Hobby o drain da mensagem
  // estourava no worker de IA e o match_reply nunca lia a resposta.
  registerHandler(followupReactivityHandler);
  // Atribuição de resposta da campanha: logo depois da reatividade e ANTES do
  // LLM, pelo mesmo motivo dela — é escrita curta no banco, sem rede de
  // terceiro, e não pode ficar atrás de um consumidor que pode estourar.
  registerHandler(campanhaRespostaHandler);
  // Mesmo critério: o gatilho do cliente que volta é escrita curta no banco e
  // precisa rodar antes do LLM. Depois da reatividade, para o match_reply dos
  // fluxos já vivos ler a mensagem primeiro.
  registerHandler(followupGatilhoRetornoHandler);
  registerHandler(aiResponseHandler);
  registerHandler(aiSentimentHandler);
  registerHandler(aiHandoffFromSentimentHandler);
  registerHandler(ragIndexerHandler);
  registerHandler(lgpdExportHandler);
  registerHandler(lgpdRedactHandler);
  registerHandler(automationRulesHandler);
  // A outra metade do mesmo evento: saiu da etapa, o toque que ela armou morre
  // (vindo do produto original). A ORDEM IMPORTA: a saída roda ANTES do gatilho
  // porque o índice `idx_followup_enrollments_one_live` admite um único toque
  // vivo por contato — na ordem inversa, o card que vai de uma etapa com fluxo
  // para outra com fluxo ficaria sem follow-up nenhum.
  registerHandler(followupSaidaDaEtapaHandler);
  registerHandler(followupGatilhoEtapaHandler);
  // Escrita curta no banco (um item na Central), vizinha do gatilho de etapa
  // que consome o mesmo evento.
  registerHandler(avisoDeEtapaHandler);
  registerHandler(followupGatilhoLeadHandler);
  registerHandler(followupGatilhoCasoHandler);
  // O caso aberto na Central, na hora — escrita curta no banco (um item), ao
  // lado do outro consumidor de `ai.case_opened` que só escreve no banco, e
  // longe do aviso ao suporte, que sai por rede de terceiro.
  registerHandler(casoNaCentralHandler);
  registerHandler(followupGatilhoPresencaHandler);
  // Pedido da Nuvemshop → contato + negócio pela Captação (uma ida à API da loja).
  registerHandler(nuvemshopPedidoHandler);
  registerHandler(mediaPersistHandler);
  registerHandler(mediaDeriveHandler);
  registerHandler(webPushInboundHandler);
  // Reatribuição automática (migration 0514): tira o atendente offline da conversa.
  registerHandler(reatribuicaoHandler);
  // Penúltimo, pelo MESMO critério do último: o aviso ao suporte sai por rede de
  // terceiro (o transporte de WhatsApp) e nunca pode atrasar quem escreve no
  // banco — inclusive o `followupGatilhoCasoHandler`, que consome o MESMO evento
  // e cuja falha custa um follow-up perdido. Ele também é o único handler que
  // adia a si mesmo quando o dreno está rodando dentro de uma requisição.
  registerHandler(avisoDeCasoAoSuporteHandler);
  // Mesmo critério do de cima: sai por rede de terceiro, depois de quem só
  // escreve no banco. Consome o MESMO evento que a notificação do navegador.
  registerHandler(avisoDePropostaNoWhatsAppHandler);
  // Mesmo critério: o aviso de agendamento ao dono sai por rede de terceiro e
  // consome os mesmos `appointment.*` das automações, que escrevem no banco.
  registerHandler(avisoDeAgendamentoNoWhatsAppHandler);
  // A plataforma de agenda do cliente: rede de terceiro, como o de cima.
  registerHandler(agendaExternaHandler);
  // Por último: reportar a venda ao anúncio é o consumidor mais externo do
  // fechamento — depende de rede de terceiro e não pode atrasar quem escreve
  // no banco. Falha dele nunca segura os handlers acima.
  // E-mail de relacionamento: sai por rede de terceiro e só fala com a pessoa
  // DEPOIS de a conta/o plano já existirem — fica atrás de quem escreve no banco.
  registerHandler(emailsTransacionaisHandler);
  registerHandler(conversaoDeVendaHandler);
  registerHandler(conversaoDeQualificacaoHandler);
  _registered = true;
}
