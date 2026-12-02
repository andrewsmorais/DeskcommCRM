# Detalhe dos achados — auditoria de 21/11/2026

Registros completos (evidência, trilha no código, plano de conserto) estão em `findings.json`. Este arquivo é a leitura em português. Os caminhos citados são do repositório do CRM (`wt-seguranca`), na branch `chataionline/seguranca-auditoria`.

Legenda do "Estado": **corrigido** = código, teste e fragmento de release já na branch.

---

## Parte 1 — Os 9 confirmados (todos corrigidos)

### A1 · Segredo de assinatura ilegível deixava o aviso passar · gravidade baixa
- **Onde:** `app/api/v1/webhooks/in/[token]/route.ts`.
- **O que acontecia:** quando a fonte tinha segredo mas o sistema não conseguia lê-lo naquele momento (chave mestra trocada, banco restaurado em outra instalação, falha passageira), a conferência da assinatura era pulada, o aviso entrava só pelo endereço secreto, e o histórico dizia "assinatura válida".
- **Quem podia abusar:** quem tem o endereço da fonte (inclusive membro só de leitura, pelo achado V1). Precisa de uma falha do lado do operador para começar, por isso a probabilidade é baixa.
- **Conserto:** a rota recusa com 503 e "tente de novo" (lojas reenviam sozinhas), registra `webhook.inbound_secret_unavailable` e nunca grava "assinatura válida" sem ter conferido.
- **Prova:** `tests/unit/captacao-segredo-ilegivel-falha-fechada.test.ts`.

### A2 · Plano Essencial usava captação do Impulso · gravidade média
- **Onde:** mesma rota; `lib/webhooks/lojas.ts`.
- **O que acontecia:** o plano era escolhido pela "forma" do aviso. Um `?plataforma=cartpanda` na URL, ou um campo escondido num formulário, fazia um formulário comum e um RD Station contarem como "aviso de loja" e passarem no Essencial.
- **Impacto:** perda de receita de upgrade, sem vazar dado.
- **Conserto:** a rota classifica uma vez só. Loja continua valendo em todos os planos (decisão do dono de 20/11), mas o `?plataforma` sozinho, sem evento, não conta mais. Formulários, RD Station e Respondi seguem sendo do Impulso. Aviso da CartPanda sem venda é ignorado com 200 (para a loja não desligar o webhook).
- **Prova:** `tests/unit/captacao-lojas-em-todos-os-planos.test.ts` (casos de Shopify, Kiwify, WooCommerce, CartPanda, RD Station e formulário escondido).

### A3 · Fonte sem assinatura reescrevia negócio de outra fonte · gravidade média
- **Onde:** mesma rota; `lib/webhooks/negocio-da-venda.ts`.
- **O que acontecia:** o negócio era achado por uma chave montada do corpo (que quem envia escolhe), em toda a empresa. Um envio sem assinatura a uma fonte sem segredo alterava valor, link e etapa de um negócio criado por uma fonte assinada. Reproduzido: valor 18990 virou 100.
- **Conserto:** toda busca é presa à fonte que se autenticou. Se a chave pertence a outra fonte que ainda existe, a rota responde 200 recusado e registra "negócio de outra fonte". Quando a Nuvemshop recria a fonte dela, os negócios da antiga passam para a nova (`herdarNegociosDaFonteApagada`, chamado só pela ponte da Nuvemshop). Se o banco falhar na hora de conferir, a resposta é 503.
- **Prova:** `tests/unit/captacao-negocio-preso-a-fonte.test.ts` (6 casos) e `tests/invariants/webhooks-inbound.test.ts`.

### A4 · IP do clique do Pinterest sobrevivia à anonimização (LGPD) · gravidade baixa
- **Onde:** tabela `meta_ads_click_refs`; migration **0569**.
- **O que acontecia:** o IP e o navegador de quem clicou ficavam guardados mesmo depois de anonimizar o contato.
- **Conserto:** gatilho `trg_clique_redact_contact` apaga esses dados na anonimização, e a migration limpa os contatos já anonimizados. O export de dados do titular passou a incluir os cliques ("Cliques em links de anúncio").
- **Prova:** `tests/invariants/lgpd-clique-sai-na-anonimizacao.test.ts`.
- **Lacuna conhecida:** cliques que nunca foram ligados a um contato (sem `contact_id`) guardam IP e navegador sem limpeza por tempo. É um reforço opcional.

### A5 · Troca de plano em duas requisições ao mesmo tempo · gravidade média
- **Onde:** `app/api/v1/billing/trocar-plano/route.ts`; migration **0568** (`subscriptions.troca_em_curso_ate`).
- **O que acontecia:** o sistema mudava o valor no Asaas e só depois gravava no banco. Com duas requisições (ou clique duplo), quem perdia "desfazia" o Asaas com um valor lido antes, e deixava um plano mais alto cobrado pelo preço do mais baixo (por exemplo Escala a R$ 349,90 cobrada como Essencial a R$ 89,90).
- **Conserto:** a rota reivindica a assinatura com uma trava de 90 segundos antes de qualquer efeito no Asaas, e só quem reivindicou pode compensar. Quem chega durante a trava recebe "ocupada".
- **Prova:** `tests/unit/troca-de-plano-sem-corrida.test.ts` e `app/api/v1/billing/trocar-plano/route.test.ts`.
- **Lacuna conhecida (já existia):** um limite de tempo do Asaas no meio da troca ainda pode deixar a trava até expirar.

### A6 · Rebaixar, pagar a renovação barata e desistir · gravidade média
- **Onde:** `app/api/v1/billing/trocar-plano/route.ts`; `lib/asaas.ts` (`renovacaoPagaDesde`).
- **O que acontecia:** ao agendar um rebaixamento, a cobrança de renovação já gerada ficava com o preço do plano mais baixo. Pagar essa renovação antes da data e depois desistir do rebaixamento dava um período inteiro do plano mais alto pelo preço baixo (Escala anual contra Essencial: R$ 2.496,00 por ciclo).
- **Conserto:** desistir do rebaixamento é recusado com `troca_ja_paga` quando a renovação do período já foi paga, e a leitura falha fechada (se o Asaas não responde, recusa).
- **Prova:** `lib/asaas.test.ts` e os testes da rota.

### A7 · Avisos falsos da Nuvemshop sujavam o histórico de auditoria · gravidade baixa
- **Onde:** `app/api/v1/webhooks/nuvemshop/[event]/route.ts` e as rotas `store-redact`, `customer-redact`, `customer-data-request`.
- **O que acontecia:** um chamador anônimo mandava `store_id` de uma loja conectada, sem assinatura, e o sistema gravava uma linha no histórico de auditoria (guardado por 5 anos, só acrescenta) da empresa dona dessa loja.
- **Conserto:** a assinatura é conferida primeiro, antes de procurar a loja. Se for inválida, nada é gravado no tenant e a resposta é a mesma, conectada a loja ou não.
- **Prova:** `tests/unit/nuvemshop-evento-assinatura-antes-da-loja.test.ts`.

### A8 · Carrinho abandonado reabria venda já paga · gravidade baixa
- **Onde:** `lib/webhooks/negocio-da-venda.ts`; rota de captação.
- **O que acontecia:** no formato ChatAI/Wix, sem número de pedido, a chave é telefone + produto. Um visitante que digitasse o telefone de outro cliente e abandonasse o carrinho reabria e reescrevia a venda paga dele.
- **Conserto:** negócio ganho só aceita avisos pós-venda (compra aprovada, reembolso, chargeback, assinatura). Um carrinho novo depois da compra vira negócio novo, sem tocar o ganho. A instrução do Wix na tela passou a pedir `id_do_pedido`.
- **Prova:** `tests/unit/venda-nao-reabre-negocio-ganho.test.ts` e o bloco do carrinho em `captacao-negocio-preso-a-fonte.test.ts`.

### A9 · Qualquer membro emitia eventos de negócio · gravidade média
- **Onde:** função `emit_event` do banco; migration **0570**.
- **O que acontecia:** qualquer pessoa logada, até o papel de leitura, emitia eventos como `lead.won`, `lead.stage_changed` e `nuvemshop.*`, e o sistema agia como se fossem fatos: conversões do Google Ads, follow-ups pelo WhatsApp da empresa, webhooks assinados.
- **Conserto:** eventos que só o servidor emite (`lead.won`, `lead.lost`, `contact.birthday`, `lead.date_field_due`, `lead.silent_for`, `lead.stage_stale`, `voice_call.missed`, `message.group_received`, `nuvemshop.*`) são recusados para sessão. Os eventos `lead.created`, `lead.stage_changed`, `lead.tag_added`, `contact.tag_added` e `message.failed` exigem papel de agente ou superior, e só passam quando batem com o estado gravado. Os gatilhos do próprio banco continuam emitindo.
- **Prova:** `tests/invariants/eventos-de-negocio-so-de-quem-pode.test.ts`.
- **Lacunas conhecidas (ficam registradas):** a isenção dos gatilhos é geral; uma sessão ainda pode reemitir `lead.stage_changed` que bate com o estado atual; os consumidores dos eventos ainda não desconfiam do conteúdo.

---

## Parte 2 — Suspeitas descartadas (5)

Cada uma foi conferida de forma independente e **não é falha de segurança**:

| # | O que se suspeitava | Por que foi descartada |
|---|---|---|
| R1 | Gerente do Essencial poderia se inscrever em follow-up direto pelo banco. | O produto já deixa qualquer agente ou superior colocar um contato escolhido num follow-up de texto publicado. Nada além do que a tela já permite. |
| R2 | O follow-up de etapa de recuperação do Essencial confia no nome da etapa. | É a regra do dono, de propósito ("o nome decide"). Não há ganho de direito além do desenhado. |
| R3 | Gerente contratando plano pela página de vendas, enquanto a tela de cobrança é só de admin. | Política deliberada e testada da página. O único efeito é uma assinatura pendente, que não dá nada até ser paga. |
| R4 | Remetente do WhatsApp inventa o próprio anúncio de origem (`externalAdReply`). | Atribuição declarada pela própria pessoa e só do próprio contato, igual a todas as outras entradas de atribuição (UTM no link, código `[dk1:...]`). |
| R5 | Chave do carrinho (telefone + produto) mistura o checkout de outro visitante. | Mesmo resultado de o próprio comprador abrir um segundo checkout. Fica no mesmo contato que a loja já afirmou. |

---

## Parte 3 — Os 10 que dependem de teste fora daqui

Estão em `NEEDS-VALIDATION.md`.


---

## A10 · Checkout da página lia o pedido inteiro sem limite (média) — 01/12/2026

- **Onde:** `wt-qwen-geo/src/app/api/asaas/create-payment/route.ts:24` e `tokenize-card/route.ts:19` (`req.json()` antes do Turnstile). O `src/proxy.ts` só vale para "/", então o limite de 10 MB do Next não se aplica a `/api/asaas/*`.
- **Quem:** qualquer pessoa, sem conta. O limite por IP roda antes, mas uma requisição basta.
- **Prova:** teste sem rede. Antes: as duas rotas consumiram 20.971.539 bytes de um corpo de 20 MB e só então responderam 400; um nome de empresa de 5.000 letras chegava ao banco. Depois: 413 no teto de 64 KB; com `Content-Length` grande, 0 bytes lidos. O verificador independente repetiu num servidor HTTP real do Node.
- **Conserto:** `src/lib/corpo-limitado.ts` (leitura com teto contando o que chega), limite por campo nas duas rotas e `maxLength` nos campos da tela. Commits `cd4484e` e `c8264cb` no ramo `chataionline/escala-no-checkout`. Teste: `tests/corpo-do-checkout-limitado.test.ts`.
