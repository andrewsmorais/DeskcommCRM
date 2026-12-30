# Decisões do dono — ChatAI Online (leia ANTES de responder qualquer coisa)

> Escrito em português simples: o dono não lê inglês e não é programador.
> Existe porque sessões novas esquecem o que já foi decidido. **Se o dono disser "já falei isso",
> a culpa é de quem não leu este arquivo.** Confira no CÓDIGO, nunca de memória.
> Vigiado por `tests/unit/chataionline-decisoes-do-dono.test.ts`: se o código contrariar, o teste reprova.

## O modelo é a Umbler Talk

O cliente final **nunca vê** chave de API, provedor, modelo, teto de gasto nem limite de conversa do
agente. Ele só monta o agente (comportamento, estilo, o que pode fazer) e usa, **sem limite de uso de
IA**. O que a Umbler tem e o CRM tem fica igual; o que só o CRM tem continua.

## IA

- Uma chave da OpenAI para TODOS os clientes, no `.env` da VPS (`OPENAI_API_KEY`,
  `PLATAFORMA_IA_PROVEDOR`, `PLATAFORMA_IA_MODELO`). O custo é do dono.
- Só o dono da plataforma (`is_platform_admin`) vê e edita: provedor, modelo, chave, limites do agente,
  as telas **Credenciais**, **Provedores** e **Uso e orçamento**. Código: `lib/ai/agents/config-tecnica.ts`
  (`podeEditarConfigTecnica`) e `soPlataforma` em `lib/navigation/catalogo.ts`.
- Não há limite de uso de IA nos planos nem visível no card. (O teto mensal em `ai_budgets` nasce
  desligado e só o dono mexe.)
- Reserva para quando a OpenAI cair: ideia, ainda não decidida nem feita.
- Teto por resposta do agente do cliente (`mcp_agent`, `lib/agent-engine`): só os 10 passos
  (`max_steps`), para não andar em círculo numa resposta. O corte de 50 mil / 50 centavos só existe
  no motor antigo (`rag_bot`). Sem limite de mensagens nem de conversas.

## Como conferir o que o CLIENTE vê

A conta do dono (a que o `install.sh` cria, `is_platform_admin`) é **isenta** de quase tudo: vê
chave, modelo e limites do agente, não é barrada por assinatura vencida e não conta na cota de
agentes. Testar com ela dá a impressão de que "nada mudou". Para ver o que o cliente vê, entre
com uma conta de cliente (cadastro novo pela página de vendas, ou um convidado da empresa).
Prova automática: `tests/e2e/planos-pela-tela.spec.ts` (entra como admin de empresa, não dono).

## Planos (fonte: `lib/billing/catalogo.ts`; preço vem da tabela `plans`)

| | Essencial | Impulso | Escala |
|---|---|---|---|
| Preço mensal | R$ 89,90 | R$ 149,90 | a partir de R$ 349,90 |
| Números de WhatsApp | 2 | 4 | 6 |
| Agentes de IA | 1 | 2 | 3 |
| Chatbots | 1 | 2 | 3 |
| Funis | 2 | 4 | 6 |
| Usuários | 2 | 4 | 6 |

- Três planos, os três contratados pelo checkout, com 7 dias grátis **só no cartão**.
- **Em todos os planos** (25/12/2026): relatórios completos e metas, distribuição de leads
  (automática, por número e por time), permissões avançadas e telefone oculto, logs e auditoria.
- **Não anunciar** (25/12/2026): "IA ligada ao banco de dados" e "Marca própria" continuam no
  Escala, vendidos só se alguém pedir; "Atendimento prioritário" não é oferecido.
- Cada plano libera só o que o card promete (`RECURSOS_DO_PLANO`). Para isso valer na VPS,
  `EXIGIR_ASSINATURA=true` no `.env`.
- **Plano sob medida** (30/12/2026): no painel do dono ele abre a conta do cliente com nome, e-mail, CPF e telefone, escolhe
  quantidades (até 1000 de cada), recursos e extras, com ou sem cobrança; o acesso vai por e-mail e o cliente cria a senha.
- Subir de plano: paga a diferença proporcional e vale quando o pagamento confirma. Descer: o plano
  atual segue até o fim do período pago, o próximo vem mais barato, e só desce se caber no plano novo.
  Regra em `lib/billing/troca-de-plano.ts`.
- Sem campanha em massa (derruba número por QR code). WhatsApp por QR code, risco nos termos de uso.
- **Um cartão, um teste** (03/12): os 7 dias são dados uma vez por CPF/CNPJ **e** uma vez por
  cartão. Cartão que já usou o teste **não é recusado**: paga a primeira mensalidade na hora. O
  sistema guarda só a impressão do cartão (um código embaralhado), nunca o número. Página de
  vendas: `src/lib/impressao-do-cartao.ts` e `create-payment`; banco: tabela
  `cartoes_que_usaram_teste` (migration 0577).

## Confirmação de e-mail (03/12)

Conta criada pelo checkout da página de vendas **só entra no CRM depois de abrir o link** que o
CRM manda por e-mail (tela "Confirme seu e-mail", com "Enviar o link de novo" e "Sair"). Vale só
para quem veio do checkout; convite, cadastro pela tela e o dono não mudam. Código:
`lib/auth/email-a-confirmar.ts` (a regra), `lib/auth/confirmacao-de-email.ts` (o link e o envio),
`proxy.ts` e `lib/auth/require-role.ts` (a trava). **Depende do envio de e-mails da VPS ligado**
(Resend ou SMTP): sem ele, o cliente fica preso na tela de confirmação.

## Campanhas e prospecção só para quem tem o extra (09/12/2026)

O módulo "Campanhas e prospecção" da instalação continua sendo o interruptor geral, mas **não
entrega mais as campanhas a todos os clientes**: na instalação que cobra assinatura, só a empresa
com o extra **"Prospecção e campanhas (disparo em massa)"** ligado no painel do dono usa campanhas e
prospecção (menu, telas, rotas e envio). O dono liga para a **própria empresa** (com um plano sob
medida sem Asaas) para prospectar com um número separado e aquecido. Onde mora:
`lib/instalacao/disparo-em-massa.ts` (`disparoEmMassaNaOrganizacao`, `modulosDoMenuDaOrganizacao`),
`lib/billing/extras.ts` e `lib/campanhas/rodada.ts`.

## Sobre as chaves vazadas

Em 02/12 o dono decidiu **não trocar** as chaves (Asaas, OpenAI, Resend) e assume o risco. Não insistir.

## Design

Redesign **aplicado em 09/12/2026**: exatamente o painel de referência que o dono mandou em foto (letras,
tamanhos, cartões, menu em pílula), com o laranja trocado pelo roxo `#432dd7`, e tema escuro. Regras dele:
**nenhuma função entra ou sai** com a mudança de visual, e tudo continua no modelo da Umbler Talk (quem entra
cai nas Conversas). A tela "Início" com cartões de resumo, que apareceu só na prévia, **não** foi feita.
Onde mexer: `docs/chataionline/RAIZ-DO-DESIGN.md`.

## E-mails (25/12/2026)

- **Nada de e-mail repetido.** Quem escolheu um plano (cartão com teste ou pagamento que entrou) recebe **um**
  e-mail só: boas-vindas + plano. Só quem criou conta sem plano recebe as boas-vindas sozinhas.
  Regra em `lib/emails-transacionais/aplicar.ts`.
- **Sem boleto** na venda nem na cobrança: só cartão e Pix.
- **WhatsApp em destaque** no fim dos e-mails: número grande e botão que já abre a conversa.
- O dono **vê os e-mails antes** de publicar a versão nova.

## Pix e avisos de vencimento (29/12/2026)

- Teste grátis de 7 dias **só no cartão**. No Pix paga na hora (com devolução em até 7 dias).
- Aviso de vencimento **só para quem paga por Pix**: 7 dias antes, 5 dias antes e no dia, enquanto não paga. Cartão não recebe.
- O e-mail do plano diz a forma de pagamento. O e-mail do cadastro traz o link para voltar ao sistema.

## Lojas, Escala e cobrança pelo agente (30/12/2026)

- **Kirvano**: avisos de venda lidos (Pix gerado, carrinho, compra aprovada e recusada, reembolso), em todos os planos.
- **Nuvemshop**: conecta pelo endereço da loja e pelo código que o lojista gera no painel dele. A página de
  vendas só tira o "Em breve" depois do teste com uma loja de verdade.
- **Escala fica como está**: só quantidades maiores, sem recurso exclusivo anunciado.
- **"Cobrança pelo agente"** aparece no card do Essencial (já valia em todos os planos).
