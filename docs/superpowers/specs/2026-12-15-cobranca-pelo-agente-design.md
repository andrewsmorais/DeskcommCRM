# Cobrança pelo agente + recuperação de quem não pagou — desenho (15/12/2026)

Pedido do dono (Andrews), 15/12/2026: o agente manda o link de pagamento e hoje fica "cego" —
não sabe se o cliente pagou, e ninguém retoma quem não pagou. Decisões dele, na conversa:

- a cobrança é criada **pela API do banco do próprio cliente** (chave colada na tela), marcada com
  o lead — nunca link fixo de copia e cola;
- estrutura única de "provedor de pagamento", um adaptador por banco: **Asaas primeiro**, depois
  Mercado Pago, InfinitePay, Kiwify e Cakto, um por vez;
- recuperação em **sequência de tempos** (ex.: 5 h, 1 dia, 3 dias) que **para sozinha** quando o
  pagamento chega;
- **as duas opções** de recuperação, por escolha do usuário: o follow-up (padrão, sem custo de IA)
  ou um **agente de recuperação** (a conversa passa para ele);
- "Hermes" não existe no CRM (só comentários que citam o projeto de onde vieram ideias). Quem escolhe
  o agente continua sendo o Roteador; o agente de recuperação usa a passagem entre agentes que já
  existe (`transferirAgenteDaConversa`, motivo `regra_de_automacao`).

## O que já existia e é reaproveitado

| Peça | Onde | Papel aqui |
|---|---|---|
| Etapas por nome de evento | `ETAPAS_DO_EVENTO` (`lib/webhooks/plataformas-de-venda.ts`) | cobrança criada → "Aguardando pagamento"; paga → "Pago" |
| Follow-up de recuperação em todos os planos | `lib/billing/followup-pelo-chatbot.ts` | o follow-up armado na etapa "Aguardando pagamento" é a sequência de tempos |
| Saída da etapa cancela o follow-up | `lib/followup/saida-da-etapa.ts` | pagou → negócio vai para "Pago" → a sequência para sozinha |
| Passagem entre agentes | `lib/agent-engine/agent/transferir-agente.ts` | agente de recuperação |
| Cifra de segredo | `fn_encrypt_oauth` (`lib/webhooks/secrets.ts`) | chave do Asaas e token do aviso |

## Peças novas

1. **Tabelas** (migration 0589, só servidor — RLS ligada sem policy, como `ad_insights_connections`):
   - `payment_connections`: uma por organização e banco. Chave cifrada, ambiente (teste/produção),
     token do endereço do aviso, token de autenticação do aviso (cifrado), teto por cobrança,
     agente de recuperação e espera até ele.
   - `payment_charges`: cada cobrança criada pelo agente, ligada a contato, negócio, conversa e
     agente; estado `pending | paid | expired | canceled | refunded`.
2. **Adaptador Asaas** (`lib/pagamentos/asaas.ts`): cria o **Checkout** do Asaas (Pix e cartão; o
   pagador preenche os próprios dados, então o agente não precisa pedir CPF), cadastra sozinho o
   webhook na conta do cliente, e confere a cobrança (`GET /v3/payments?checkoutSession=`).
   O Checkout vale no máximo 24 h; vencido, o agente gera outro quando o cliente voltar.
3. **Aviso** `POST /api/v1/webhooks/pagamentos/[token]`: o token do caminho acha a conexão; o
   cabeçalho `asaas-access-token` prova a origem. `CHECKOUT_PAID` / `PAYMENT_CONFIRMED` /
   `PAYMENT_RECEIVED` → paga; `CHECKOUT_EXPIRED` → vencida; `PAYMENT_REFUNDED` → estornada.
4. **Conferência** (cron `conferir-pagamentos`, a cada 15 min): pergunta ao banco pelas cobranças
   pendentes que o aviso não resolveu (o aviso pode falhar) e, passada a espera, entrega a conversa
   ao agente de recuperação — sempre conferindo antes que não foi paga.
5. **Ferramentas do agente**: `gerar_link_de_pagamento` e `consultar_pagamento`, só quando a
   organização conectou um banco.
6. **Tela** Configurações › Pagamentos (admin): conectar, ambiente, teto, agente de recuperação,
   e a lista das últimas cobranças.

## Planos

Aviso de pagamento e ferramentas: todos os planos (sem custo de IA além do turno que já existe).
O follow-up segue as regras de plano dele (texto fixo em todos; mensagem escrita pela IA do
Impulso para cima).
