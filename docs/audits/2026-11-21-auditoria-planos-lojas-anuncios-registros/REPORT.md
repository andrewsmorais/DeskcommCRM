# Auditoria de segurança — ChatAI Online (21/11/2026)

Relatório em português simples. O detalhe técnico de cada achado está em `FINDINGS-DETAIL.md`, e o que ainda depende de teste no Asaas ou na instalação real está em `NEEDS-VALIDATION.md`.

> **Atualização de 30/11/2026:** três dos itens "a validar" (leitor vendo o endereço secreto da Captação, permissões avançadas fora do Escala e cota de usuários furada ao mover vínculo de empresa) foram provados no banco, **confirmados e corrigidos** (migrations 0574 a 0576). Também entraram os três reforços opcionais (migrations 0571 a 0573). Ficam 7 itens que só o dono consegue testar.

> **Atualização de 01/12/2026 — cobertura fechada.** A unidade que tinha ficado adiada (o tamanho do que o checkout da página de vendas aceita) foi auditada e conferida por um verificador independente, que também fez o papel de crítico final daquela parte. Resultado: **1 problema novo confirmado e já corrigido** (A10, abaixo) e **1 ponto novo a validar** (V11, que depende do mesmo `.env` do V1 e do V2). O verificador não achou outra rota anônima da página que leia corpo sem limite. A cobertura do escopo planejado agora está **completa**.

## Em uma frase

Foram achados **9 problemas reais, e os 9 já foram corrigidos e testados**. Outros **10 pontos não puderam ser confirmados aqui** e dependem de testar no Asaas ou numa instalação de verdade. **5 suspeitas foram descartadas** depois de conferidas.

## O que foi auditado

Pedido do dono em 20/11/2026:

- planos e cobrança (catálogo, travas, limites no banco, troca de plano, checkout e teste grátis);
- integrações de lojas (Shopify, Yampi, WooCommerce, CartPanda, Wix, Nuvemshop, Kiwify, Cakto, Hotmart) e a recuperação pelo follow-up;
- anúncios (links rastreáveis, Vendas por campanha, conversões Meta, Google, TikTok, Pinterest e Taboola).

Código auditado: o CRM (ramo `chataionline/seguranca-auditoria`, migrations 0562 a 0567 e os arquivos ligados) e a página de vendas (ramo `chataionline/escala-no-checkout`, checkout Asaas e regras de plano e teste).

Perfil: padrão. 52 de 60 agentes do orçamento usados. A verificação final (Fase 5) conferiu os 19 registros que ficaram de pé, um verificador novo para cada. Dois registros foram trocados por versões melhores e reverificados.

## Resultado

| Situação | Quantidade |
|---|---|
| Confirmado e já corrigido | 9 |
| Precisa de teste fora daqui (Asaas / instalação real) | 10 |
| Suspeita descartada | 5 |
| **Total de registros** | **24** |

Gravidade dos 9 confirmados (todos corrigidos): **5 médios** e **4 baixos**. Nenhum crítico e nenhum alto.

### Os 9 confirmados (todos corrigidos)

| # | Gravidade | O que era, em palavras simples |
|---|---|---|
| A1 | baixa | Se o sistema não conseguia ler o segredo de assinatura de uma fonte, o aviso era aceito sem conferir a assinatura e ainda aparecia no histórico como "assinatura válida". Agora responde "tente de novo" e registra o problema. |
| A2 | média | Quem colocava `?plataforma=cartpanda` na URL fazia um formulário comum passar por aviso de loja e usar, no plano Essencial, a captação que é do Impulso. O plano agora é decidido pelo que o aviso é de verdade. |
| A3 | média | Uma fonte sem assinatura da mesma empresa podia reescrever valor, link e etapa de um negócio criado por outra fonte assinada. O aviso agora só alcança o negócio que a própria fonte criou. |
| A4 | baixa | O IP e o navegador de quem clicou num anúncio do Pinterest continuavam guardados depois de anonimizar o contato (LGPD). Agora saem na anonimização. |
| A5 | média | Troca ou desfazer de plano em duas requisições ao mesmo tempo deixava o plano mais alto cobrado pelo preço do plano mais baixo. Agora há uma trava curta (90 segundos) antes de mexer no Asaas. |
| A6 | média | Renovar o plano mais baixo cedo (Pix ou boleto) e depois desistir do rebaixamento dava um período inteiro do plano mais alto pelo preço mais baixo. Agora o desfazer é recusado quando a renovação já foi paga. |
| A7 | baixa | Qualquer pessoa podia enviar avisos da Nuvemshop sem assinatura e fazer o sistema gravar linhas no histórico de auditoria da empresa sorteada. Agora a assinatura é conferida primeiro. |
| A8 | baixa | Um "carrinho abandonado" de um visitante reabria e reescrevia uma venda já paga de outro cliente (formato Wix, sem número de pedido). Agora venda ganha não reabre. |
| A10 | média | (01/12) O checkout da página de vendas lia o pedido inteiro para a memória antes de qualquer conferência: um pedido de 20 MB foi lido até o fim (20.971.539 bytes). E o nome da empresa ia sem limite para o banco do CRM. Agora o pedido para em 64 KB (resposta 413) e cada campo tem limite, também na tela. |
| A9 | média | Qualquer membro logado, até o de leitura apenas, podia emitir eventos como "lead ganho" e "mudou de etapa", e o sistema agia como se fossem fatos (conversão do Google, follow-up, webhooks). Agora só quem pode emite, e os eventos que só o servidor emite estão bloqueados. |

Cada conserto tem seu fragmento em `.changes/` no repositório.

## Cobertura: COMPLETA no escopo planejado (desde 01/12/2026)

Até 30/11 a cobertura estava incompleta pelos motivos abaixo. Em 01/12 a unidade adiada foi auditada e passou por crítico final; o escopo planejado está coberto. Isso continua não dizendo nada sobre código fora do escopo da auditoria.

Histórico (como estava até 30/11):

- O crítico da onda 4 aceitou mais uma unidade de código, que ficou **adiada** (o limite de uso de 5 horas bateu três vezes e o dono pediu para terminar as fases restantes).
- Não houve crítico final limpo.
- O crítico da onda 2 tratou as unidades de anúncios (Meta e Google) como variante do achado de cliques sem teto, sem passada própria.

Essa unidade foi a fechada em 01/12.

## O que ainda falta (e quem faz)

1. **O dono, no Asaas Sandbox e nos arquivos `.env` da página de vendas:** conferir os 10 pontos de `NEEDS-VALIDATION.md`.
2. **Reforços opcionais**, sugeridos pelas revisões independentes dos consertos (não são falhas abertas):
   - apagar, depois de um tempo, os registros de clique de anúncio que nunca foram ligados a um contato;
   - impedir que uma sessão logada reenvie um aviso de mudança de etapa já enviado;
   - deixar os consumidores dos eventos mais desconfiados do que recebem.
3. **Dia de subir para a VPS:** o `update.sh` aplica o baseline até a migration **0570** (as três migrations novas desta auditoria são 0568, 0569 e 0570). Depois, conferir que o domínio responde 307, não 404.

## Como os consertos foram provados

- Testes unitários: suíte completa verde (2.125 arquivos, 22.105 testes passando, 0 falhas).
- Testes de banco (invariantes) dos arquivos tocados: verdes. A suíte completa de banco aqui roda num Postgres 16, com 16 falhas que já existiam antes e não têm relação com os consertos; ela roda no Postgres certo no CI.
- Duas rodadas de revisão independente dos consertos acharam problemas nos próprios consertos (por exemplo, a primeira versão do bloqueio de eventos quebrava os avisos de ganho e perda feitos pela tela). Todos foram corrigidos e testados.
