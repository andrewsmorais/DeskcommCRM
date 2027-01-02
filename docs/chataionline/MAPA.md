# Mapa do ChatAI Online

> **Leia este arquivo antes de qualquer tarefa no ChatAI Online, e atualize-o no fim.**
> Ele existe para que nenhuma sessão (Claude, Codex, Cursor) refaça ou desfaça o que já foi feito.
> Escrito em português simples: o dono do projeto não lê inglês.
> Última atualização: 03/12/2026.
> **Leia também, nesta ordem:** [`DECISOES-DO-DONO.md`](DECISOES-DO-DONO.md) (o que já foi decidido; vigiado por teste) e [`RAIZ-DO-DESIGN.md`](RAIZ-DO-DESIGN.md) (onde mudar a aparência).

## 1. O que é

- **ChatAI Online** é um SaaS de atendimento e vendas pelo WhatsApp, com chatbot (fluxo visual,
  sem custo de IA) e agentes de IA, montado sobre o DeskcommCRM (open source, MIT).
- **Modelo de referência:** a Umbler Talk. Regra do dono: o que a Umbler tem e o CRM tem fica
  igual ao da Umbler; o que só o CRM tem continua (radar, prospecção, importação de planilha,
  produtos/comandas, memória do agente, agente que organiza o CRM, índice de atrito, passagem
  IA → humano). Comparação item a item: [`comparacao-umbler-talk.md`](comparacao-umbler-talk.md).
- **Endereços:** página de vendas `chataionline.io` (repositório separado `andrewsmorais/Qwen`,
  onde ficam o checkout e o webhook do Asaas); CRM em `crm.chataionline.io`.
- **Código:** `andrewsmorais/deskcommcrm` (fork de `melgarafael/DeskcommCRM`). Supabase do projeto:
  `chataionline`. VPS na Hostinger (página no domínio, CRM no subdomínio).

## 2. Onde está o código de verdade (IMPORTANTE)

- **CRM:** desde 02/12/2026 a `main` do fork tem **tudo** — todas as branches `chataionline/*` estão
  dentro dela (a `testes-ci` só tem um commit temporário de CI, que não entra). O que a VPS instala é
  a **última versão publicada** (tag `vX.Y.Z`, ver `CHANGELOG.md`). Para conferir que nada ficou de fora:
  `for b in $(git branch -r | grep chataionline/); do echo "$b $(git rev-list --count origin/main..$b)"; done`
  (tudo `0`, menos `testes-ci`).
- **Página de vendas** (`andrewsmorais/Qwen`): é OUTRO repositório e o `update.sh` do CRM **não** a
  atualiza. O código de verdade está na branch `chataionline/escala-no-checkout` — todas as outras
  branches já estão dentro dela; a `main` de lá está parada em 23/10. Subir a página nova é um passo à
  parte (aba "Rumo à VPS", passo 19), e só depois do CRM atualizado (ela grava colunas da 0562).
- Não mexer em `/home/claude/deskcommcrm` (cópia de outra sessão).

## 3. Decisões do dono (não desfazer sem ele pedir)

**Planos** (fonte: `lib/billing/catalogo.ts`; preço vem da tabela `plans`):

| | Essencial | Impulso | Escala |
|---|---|---|---|
| Números de WhatsApp | 2 | 4 | 6 (proposta pode subir por empresa) |
| Agentes de IA | 1 | 2 | 3 |
| Chatbots ligados | 1 | 2 | 3 |
| Funis | 2 | 4 | 6 |
| Usuários | 2 | 4 | 6 |
| Como contrata | checkout | checkout | checkout (desde 19/11); proposta acima do pacote o dono ativa |

- **Extras cobrados à parte** (nenhum plano inclui; o dono liga por empresa em Admin › Organizações,
  coluna `subscriptions.extras`): prospecção, ligações por IA (com Cold Call) e nota de voz.
- Desde 19/11: IA em grupo e automações avançadas (ganho/perda, IA, e-mail, aviso à equipe, mídia) no
  Impulso; Jev e telefone oculto no Escala (o Jev fica fora do card: precisa de chave). Descer de plano
  exige caber no plano novo.

- Recursos por plano: lista `RECURSOS_DO_PLANO` no mesmo arquivo (API, webhooks, follow-up da IA,
  relatórios completos etc. a partir do Impulso; permissões avançadas, auditoria e marca própria
  no Escala). Uso de IA **sem limite visível**.
- Follow-up usado **pelo chatbot**: todos os planos. Follow-up usado **pelo agente de IA**: Impulso
  em diante. O retorno próprio do agente ("te chamo amanhã") ficou como estava.
- **WhatsApp por QR code** para os clientes comuns (risco de bloqueio declarado nos termos). API
  oficial da Meta só sob demanda (Escala).
- **Disparo em massa desligado** (módulo opcional, desligado por padrão): é o que derruba número
  por QR code.
- Chave da OpenAI é **da plataforma**; o cliente nunca vê provedor, modelo nem chave (só o
  super-admin vê a parte técnica do agente).
- Chatbot: tudo o que a Umbler tem, **menos** grupos (desde 17/11 a IA pode responder em grupo, por chave por grupo; o chatbot segue sem grupo) e "marcar como esperando"; sem carrossel; o
  pagamento é o link do checkout da plataforma do cliente (Kiwify, Cakto, Hotmart…).
- Entrada do cliente: escolhe o plano → 7 dias grátis → cadastro (pede o **nome de quem se
  cadastra**) → vídeo curto → tela do QR code do WhatsApp.
- Login por Google e por e-mail comum. Setores e conversa privada existem.
- Chat de ajuda dentro do CRM: Haiku 5.5 em "como usar o sistema" e Sonnet 5.6 no resto (estratégia, agente, marketing, erro, print), um de reserva do outro; 50 mensagens/dia por empresa, chave Anthropic própria.
- E-mails pela Resend (boas-vindas, plano contratado/melhorado/reduzido, reembolso, cancelamento,
  Escala ativado). Remetente `suporte@chataionline.io`.

- **17/11 — o dono mudou de ideia e quer:** IA respondendo em grupo e grupos de clientes no
  chat, o Jev (segundo agente que confere o primeiro), a prospecção completa (Scavio, scraping,
  auditoria do site, conferir WhatsApp, campanha por número) e respostas rápidas/playbooks entre
  empresas. O plano por pacote e por modelo (Opus × Sonnet) está no documento "Novidades do
  produto original — o que vale trazer", seção "Plano de trabalho por modelo".

## 4. O que já foi feito (por ordem)

| Quando | O quê | Onde ver |
|---|---|---|
| 21/10 | Painel do dono (métricas + Asaas) em `/admin`; campanhas viram módulo opcional | commits `75dc7d8`, `2128139` |
| 22/10 | QR code direto no onboarding, exportar dados da conta, visual violeta, chatbot visual (motor + editor), assinatura obrigatória e cota de agentes | `.changes/whatsapp-qr-direto-e-video.md`, `chatbot-builder-visual.md` |
| 23–24/10 | Chatbot: condições, mídia, agenda, funil, WebHook, follow-up, iniciar por automação, paridade Umbler; Kiwify e Cakto | `.changes/chatbot-*.md`, `kiwify-e-cakto.md` |
| 27/10 | O CRM libera exatamente o que o card do plano promete | `.changes/planos-liberam-o-que-o-card-promete.md` |
| 28/10 | Cadastro pede o nome da pessoa; e-mails de relacionamento; botão Ajuda com assistente e manual | `.changes/emails-de-relacionamento.md`, `botao-de-ajuda-com-assistente.md` |
| 03/11 | Chatbot "como a Umbler" (editor, 56 passos, 19 modelos, copiar/colar, salvar automático), setores, conversa privada, e-mail de cancelamento | `docs/audits/2026-11-03-chatbot-60-cards.md` |
| 04/11 | Auditoria de segurança — 1ª rodada, com correções (planos cobrados em toda porta, suspensão em toda porta, MFA etc.) | `.changes/seguranca-pos-auditoria-novembro.md` |
| 11/11 | Cliente troca de plano pela tela (Essencial ↔ Impulso); chatbot com rascunho e versões; imagens Docker do fork | `.changes/troca-de-plano-pelo-cliente.md`, `chatbot-rascunho-versoes-e-uma-passagem.md` |
| 13/11 | Chatbot: "Editar etiquetas" no contato ou na conversa; card "Campo do contato" em Condição (paridade com o menu da Umbler) | `.changes/chatbot-etiquetas-da-conversa-e-campo-do-contato.md`, `evidence/chatbot-etiquetas-e-campo/` |
| 13/11 | Ocultar conversa (olho no topo + filtro "Ocultas") e bloco "Visibilidade da conversa" do chatbot (migration 0510) | `.changes/conversa-oculta.md`, `evidence/chatbot-visibilidade/` |
| 13/11 | Agendar mensagem, nota ou chatbot na conversa (migration 0511; o worker envia no horário pelo `event_log`) | `.changes/mensagens-agendadas.md`, `evidence/mensagens-agendadas/` |
| 13/11 | Fechar a conversa com despedida ou chatbot de encerramento (pesquisa de satisfação); sem migration | `.changes/finalizar-com-despedida-ou-chatbot.md`, `evidence/fechar-com-despedida/` |
| 13/11 | Assinatura do atendente (chave no campo de mensagem, campo no Perfil) e a tela Configurações › Conversas (assinatura e comportamento do Fechar); sem migration | `.changes/assinatura-e-configuracoes-de-conversas.md`, `evidence/assinatura-e-conversas/` |
| 13/11 | Chatbot: "Pedir para digitar" com várias respostas aceitas (formato pronto ou regra própria, uma saída por opção, "Testar opções", trava contra regra que trava o servidor em `lib/chatbot/regex-segura.ts`) | `.changes/pedir-digitar-varias-respostas.md`, `evidence/pedir-digitar-opcoes/` |
| 13/11 | Chatbot: opções extras dos blocos (dia útil, botão de link, Iniciar manualmente não listado e com perguntas, modos de transferir, Notificar com escolha) e estatística por bloco com CSV (migration 0512) | `.changes/chatbot-opcoes-extras-dos-blocos.md`, `chatbot-transferir-e-notificar-como-a-umbler.md`, `chatbot-estatistica-por-bloco.md`, `evidence/chatbot-opcoes-extras/` |
| 14/11 | Telefone oculto por atendente (migration 0517): o cliente do Supabase do servidor mascara `phone_number`/`wa_identity` para quem o gerente marcou; limite conhecido: o token do tempo real no navegador | `.changes/telefone-oculto.md` |
| 14/11 | Chat no site (migration 0518): provider `webchat`, rotas públicas em `/api/v1/webhooks/webchat/[chave]`, balão em `public/webchat/v1.js`, gestão em Conexões › Chat no site; só texto | `.changes/chat-no-site.md` |
| 14/11 | Auditoria de segurança de tudo desde a comparação com a Umbler (guia `security-audit`, perfil rápido): 1 achado baixo confirmado e 6 pistas, todos corrigidos; suíte completa rodada (36 testes vermelhos da leva, corrigidos); Chat da equipe virou botão no topo; migration 0519 | `docs/audits/2026-11-14-auditoria-pos-umbler.md` |
| 14/11 | Figurinhas salvas (migration 0516) e WAHA padrão 2026.7.2 → 2026.9.2 (o `update.sh` leva quem estava no padrão anterior); segurança: Next 16.4, CSP mínima, imagens sem npm/pnpm, guarda de texto com NULO, bateria `seguranca.yml` (Playwright, schemathesis, ZAP, garak) e `trivy.yml` | `.changes/figurinhas-salvas.md`, `evidence/figurinhas/` |
| 13/11 | Chat da equipe: sala Geral e conversas diretas (só as duas pessoas leem), ao vivo, com não lidas no menu e aviso no celular (migration 0515) | `.changes/chat-da-equipe.md`, `evidence/chat-da-equipe/` |
| 13/11 | Variáveis da empresa (`{{empresa.chave}}` em chatbots, WebHook e respostas rápidas; sem tabela nova, em `organizations.settings.variaveis`) e importar contatos de .vcf | `.changes/variaveis-da-empresa.md`, `importar-contatos-vcf.md`, `evidence/variaveis-e-vcf/` |
| 13/11 | Conversa: baixar histórico (.txt/.pdf), encaminhar e favoritar mensagens (migration 0513), quem está vendo a conversa (presença ao vivo), reatribuição automática do atendente offline (migration 0514) | `.changes/baixar-historico-da-conversa.md`, `encaminhar-e-favoritar-mensagens.md`, `quem-esta-vendo-a-conversa.md`, `reatribuicao-automatica.md`, `evidence/historico-da-conversa/` |
| 11–13/11 | Auditoria de segurança — 2ª rodada (telefonia, telemetria, LGPD, prompt, mensagens), 3 verificadores independentes | `.changes/endurecimento-auditoria-rodada-2.md`; migration `0509`; relatório em `/srv/security-audit-skill/chataionline/run-2/REPORT.md` |
| 14/11 | Chatbot, os seis itens que faltavam da Umbler: quem aparece como quem fechou; "Aguardar até" por agenda avançada (CRON, `lib/chatbot/agenda.ts`); "seguir outro caminho se falhar" em Enviar mensagem e Transferir para a equipe; "Acionar outro fluxo" em paralelo; Asaas/Pipedrive **descartados pelo dono** (o chatbot só manda o link do checkout); WebHook ganhou a chave em outro cabeçalho e os dados do contato como variável; tempo de espera do cliente já existia na tela Métricas ("1ª resposta (média)"). Sem migration. Provas em `evidence/chatbot-paridade-umbler/`. | `chataionline/seguranca-auditoria` |
| 14/11 | Trazido do produto original (1.111): **Cold Call** (fila de ligações, módulo opcional `cold_call`, desligado); **agente de voz** que fala primeiro, recusa bloqueado, não deixa ligação "tocando" e espera ajustável (`VOICE_VAD_EAGERNESS`); gatilho de automação **"Quando uma ligação recebida não for atendida"** (capacidade nova `telefonia`); **agente responde em nota de voz** (ElevenLabs, voz da empresa e por agente, migration 0520); **pessoas relacionadas** e **conversas e ligações de todos os números** no negócio. Não provado com ligação real (precisa do SIP na VPS). Provas: `evidence/telefonia-e-voz/1-cold-call-fila.png`, `evidence/telefonia-e-voz/1b-cold-call-lead-aberto.png`, `evidence/telefonia-e-voz/3-voz-da-empresa.png`, `evidence/telefonia-e-voz/4-voz-deste-agente.png`, `evidence/telefonia-e-voz/5-negocio-pessoas-e-ligacoes.png`, `evidence/telefonia-e-voz/6-automacao-gatilho.png`, `evidence/telefonia-e-voz/7-automacao-escolhida.png`, `evidence/telefonia-e-voz/1a-cold-call-guia.png`, `evidence/telefonia-e-voz/2-cold-call-celular.png` | `chataionline/seguranca-auditoria` |
| 14/11 | Trazido do produto original (1.111), segunda leva: **Inbox** diz por que a lista não carregou e tenta de novo sozinha (`lib/api/retentativa.ts`); **follow-up** com até 5 redações por passo, alternadas por contato; **Inserir variável** (seletor e prévia) em automações e modelos, e **linha que some** quando o campo está vazio (`lib/texto/bloco-condicional.ts`); **Prospecção**: arquivar/desarquivar campanha (pausa se estava enviando, nada é apagado), **Baixar lista (N)** em CSV só com quem não foi abordado, card **"Sua voz nas mensagens"** (`organizations.settings.prospeccao`) e 1ª mensagem que cita um fato da ficha (nota + nº de avaliações, rede, celular/fixo — `lib/prospecting/sinais-da-empresa.ts`). O "vocabulário por nicho" do original ficou de fora (depende do gerador de site que não temos). Sem migration. Provas: `evidence/prospeccao-do-produto-original/1-prospeccao-voz-baixar-arquivar.png`, `evidence/prospeccao-do-produto-original/2-prospeccao-arquivadas.png` | `chataionline/seguranca-auditoria` |
| 14/11 | **Respostas rápidas com foto e áudio** (trazido do produto original): até 5 imagens + 1 áudio por resposta (bucket `whatsapp-media`, prefixo `<org>/templates/<id>/`), grupos (`message_template_groups`), ordem arrastando, "Mostrar na barra do Inbox"; barra de botões acima do campo (`components/inbox/composer/BarraDeRecursos.tsx`); a escolha abre a prévia com a legenda escrita, uma mídia por vez, nada sai sem o atendente ver. Migration 0521. Blueprint entre empresas ficou de fora. Provas: `evidence/respostas-rapidas-com-midia/1-respostas-rapidas-lista-e-barra.png`, `evidence/respostas-rapidas-com-midia/1b-barra-grupo-aberto.png`, `evidence/respostas-rapidas-com-midia/2-resposta-rapida-com-imagem-previa.png`, `evidence/respostas-rapidas-com-midia/3-cadastro-com-imagem-audio-e-grupo.png` | `chataionline/seguranca-auditoria` |
| 14/11 | **Painel de atendimento** (`/app/painel`, menu Análise; trazido do produto original, aqui sempre ligado): Aguardando / Em atendimento / Atendidos hoje, filtro por número, atualiza sozinho. A lista de conversas ganhou o filtro `closed_since` (encerradas desde). Sem migration. Prova: `evidence/painel-de-atendimento/1-painel-de-atendimento.png` | `chataionline/seguranca-auditoria` |
| 14/11 | **Inbox: lote, várias etiquetas e atendente** (trazido do produto original): caixa de seleção por conversa + "Selecionar todas", barra `components/inbox/BarraDeAcoesEmLote.tsx` (fechar, lida, arquivar, pausar IA, devolver ao automático, transferir) via `POST /api/v1/conversations/bulk`, que chama a rota de cada conversa (mesmas regras e auditoria); filtro de etiquetas múltiplo com E/OU (`?tag=a&tag=b&modo=ou`, `aplicarMarcadores`), e `SeletorDeAtendente` para gerente+ (contagens das abas acompanham). Sem migration. Provas: `evidence/inbox-lote-e-filtros/1-inbox-acoes-em-lote.png`, `evidence/inbox-lote-e-filtros/2-inbox-varias-etiquetas-e-ou.png` | `chataionline/seguranca-auditoria` |
| 14/11 | **Inbox: reenviar mensagem que falhou, selo "Mencionado" e bloquear até assumir** (trazido do produto original): balão que falhou mostra o motivo em português (`lib/inbox/motivo-da-falha.ts`) e o botão "Tentar de novo" (`POST /api/v1/messages/:id/retry`, regras em `lib/messaging/reenvio.ts`, auditoria `message.retried`, pede confirmação quando a mensagem é antiga ou de outra pessoa); conversa em que a pessoa foi citada com @ ganha o selo "Mencionado" na lista até ser aberta (`lib/notifications/mencao-na-lista.ts`); opção da empresa em Configurações › Empresa "bloquear resposta até assumir" (`interface_settings.bloquearAteAssumir`, `lib/inbox/bloqueio-ate-assumir.ts`). Painel de atendimento saiu do menu lateral (limite de 15) e segue no hub de Análise. Sem migration. Prova: `evidence/inbox-lote-e-filtros/3-falhou-motivo-tentar-de-novo-e-assumir.png` | `chataionline/seguranca-auditoria` |
| 14/11 | **Agentes: feriado, contatos internos, PARAR fecha o negócio, parar em áudio, passar para outro agente, Testar como conversa; follow-up que sai da etapa** (trazido do produto original). Feriado: `business_hours.fechado_em_feriado_nacional` + `msAteAJanelaAbrirPulandoFeriado` (régua de `lib/chatbot/feriados.ts`). Internos: `organizations.settings.crm.internal_contact_tags` (`lib/contacts/tags-internas.ts`), veto `contato_interno` no gate, no nascimento do lead, no silence-sweep e em `isLeadInHandoff`. PARAR: `fecharNegociosAbertosDeQuemPediuParar` em `lib/channels/pos-entrada.ts` com motivo `opted_out_of_messages` (migration 0522). Áudio: `workers/media-derive-worker.pedido-de-parar.ts` (só aviso na Central). Passagem: `lib/agent-engine/agent/transferir-agente.ts`, ferramenta `transfer_to_agent`, `active_intent = 'transferido'` lido por `agenteEscolhidoPeloChatbot`, trilha em `ai_router_decisions` (migration 0523). Testar: `history` no corpo, recorte em `lib/ai/agents/limites-do-teste.ts`. Follow-up: `lib/followup/saida-da-etapa.ts`; espera com horário `wait.ate_o_horario` (`lib/followup/espera-no-horario.ts`, `HorarioDaEsperaEditor`, publish recusa `horario_da_espera_invalido`). Provas: `evidence/agentes-feriado-internos-e-testar/1-testar-o-agente-como-conversa.png`, `evidence/agentes-feriado-internos-e-testar/2-nao-atender-em-feriado.png`, `evidence/agentes-feriado-internos-e-testar/3-contatos-internos.png`, `evidence/agentes-feriado-internos-e-testar/4-espera-so-em-horario-comercial.png` | `chataionline/seguranca-auditoria` |
| 14/11 | **Automação: no máximo uma vez por contato, ou só depois de N horas** (trazido do produto original, #2974 fatias 1 e 2). `trigger_config.uma_vez_por_contato` / `repetir_apos_horas` (`lib/automation/limite-por-contato.ts`), decisão no motor (`lib/automation/engine.ts`: leitura em `automation_rule_runs.contact_id`, reserva em `automation_rule_contact_claims`, bloqueio registrado com motivo), schema recusa valor torto, quadro "Para o mesmo contato" no `RuleEditor` e frase na Atividade. Migration 0524. Prova: `evidence/automacao-limite-por-contato/2-regra-com-limite-por-contato.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Mídia nas automações e no follow-up** (trazido do produto original, #2734 + ampliação para áudio/vídeo/documento). `media_url` opcional na ação `send_whatsapp_message` (`lib/automation/actions/send-whatsapp.ts`) e no passo `action` modo texto (`graph-schema` → `fixed_media_url` no job → `followup-turn.ts` e `enviar-texto-fixo.ts`); tipo decidido por `lib/messaging/media/midia-com-legenda.ts`; recusa fora da janela de 24h em `recusa-de-midia-fora-da-janela.ts` (`canalAceitaTextoLivreAgora` em `lib/channels/janela.ts`); envio pelo `sendMessageHandler` com a conferência anti-SSRF de `media_url`. Sem migration. Provas: `evidence/midia-nas-automacoes-e-follow-up/1-automacao-com-arquivo.png`, `evidence/midia-nas-automacoes-e-follow-up/2-follow-up-com-arquivo.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Automação: escolha quando o contato tem horário marcado** (trazido do produto original, #3813 — ações de regra; o lado do follow-up do agente entrou depois, na linha "Horário marcado no follow-up do agente"). `config.quando_ha_compromisso` (`adiar`/`enviar`/`nao_enviar`) em `send_whatsapp_message` e `send_ai_message`; régua em `lib/agenda/escolha-no-envio.ts`, viaja no `ProactiveContext` para a guarda do `_handler` (`lib/agenda/efeito.ts`); pulo registrado como `compromisso_na_agenda`; seletor no `ActionConfigForm`. Prova: `evidence/automacao-horario-marcado/1-enviar-mesmo-com-horario-marcado.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Ligação presa tocando e radar só com negócio aberto** (trazido do produto original). Cron `app/api/v1/cron/recover-stuck-calls` (a cada 5 min no `docker/scheduler/entrypoint.sh`) encerra `voice_calls` em `starting`/`ringing` há mais de 5 min com `end_reason = 'timeout'`, audita `voice.recover_stuck_run` só quando houve efeito; não toca em `connected`. Radar (`lib/leads/radar-de-risco.ts`): "Propostas esperando revisão" só de negócio aberto, confirmando no banco o que ficou fora do teto de 500. Sem migration. Sem prova de tela (rotina de servidor e filtro de lista; cobertos por teste). | `chataionline/seguranca-auditoria` |
| 15/11 | **Inbox: botão "Iniciar conversa"** (trazido do produto original, #2813). `components/inbox/PainelIniciarConversa.tsx` (no topo da lista, permissão `inbox.claim`), seletor de canal `components/channels/SeletorDeCanalParaConversa.tsx` + `lib/channels/conversa-nova.ts`, abre por `POST /conversations/open-with-contact` e assume por `lib/inbox/assumir-conversa-ao-abrir.ts` (claim com `expected_assignee: null`) antes da primeira mensagem. Acréscimos: `normalizePhoneBR`, `rotuloParaAEquipe`, `refetch` no `useChannelSessions`. Prova: `evidence/inbox-iniciar-conversa/1-nova-conversa.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Follow-up no painel da conversa** (trazido do produto original, #3178). `components/inbox/FollowupDoContato.tsx` no `CRMSidePanel`: mostra o enrollment vivo (ou a espera longa) com o nome do fluxo e o status, "Parar" (manager+, `POST .../enrollments/[id]/cancel`) e "Iniciar" quando o GET diz `meta.pode_inscrever` (no fork, a mesma régua do POST: manager+). `GET /api/v1/ai/followups/enrollments` ganhou `?contact_id=` e o `meta`. Prova: `evidence/inbox-follow-up-na-conversa/1-follow-up-na-conversa.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Reações na conversa** (trazido do produto original). Receber: `lib/channels/reacao.ts` grava `type='reaction'` ligada ao alvo; `lib/waha/ingest.ts` trata `message.reaction` (e o eco `fromMe`), que entrou no `WHATSAPP_HOOK_EVENTS` dos 3 composes; migration **0525** tira a reação de `fn_demanda_abre_no_inbound`, `fn_emit_message_event`, `fn_reply_inbound_revision` e `fn_reexibir_conversa_oculta`; follow-up ignora reação como "última fala". Tela: `lib/inbox/reacoes-no-fio.ts` vira marca no balão (`MessageBubble`). Enviar: `POST /api/v1/messages/[id]/reactions` (agent+, recusa contato bloqueado, audita `message.reaction_sent`), `sendReaction` no WAHA e no Meta, capability `podeReagir`; menu com 5 mais usados + seletor completo (idioma do seletor agora vem do pacote, não da CDN — vale também para o emoji do composer). Invariante `tests/invariants/reacao-nao-passa-pelos-gatilhos.test.ts`. Prova: `evidence/inbox-reacoes/2-menu-com-reacoes.png`, `evidence/inbox-reacoes/3-atendente-reagiu.png`, `evidence/inbox-reacoes/4-mais-emojis.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Horário marcado no follow-up do agente** (trazido do produto original, #3813). `ai_agent_versions.followup.quando_ha_compromisso` (`adiar`/`enviar`/`nao_enviar`) aceito no schema e escolhido no `AgentForm` (componente único `components/agenda/EscolhaQuandoHaCompromisso.tsx`, agora também usado pelo `ActionConfigForm`). Leitura em `lib/agenda/escolha-no-envio-leitura.ts` (Supabase e `pg`, falha = `adiar`), aplicada no tick (`engine.ts`, que não reagenda o `nao_enviar`), no texto fixo (`enviar-texto-fixo.ts`, pulo = `skipped` com motivo; a escolha viaja no contexto até o handler, que repete a guarda), no turno do worker (`followup-turn.ts`, pula antes de gastar) e no envio do agente (`send-message.ts`). Prova: `evidence/follow-up-horario-marcado/1-follow-up-do-agente-com-horario-marcado.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Importação do histórico do WhatsApp + conversas da queda voltam sozinhas** (trazido do produto original, #999 e Spec 32; sem a análise por IA do histórico). WAHA: `createSession`/`startSession`/`convergirConfigDaSessao` aceitam `guardarHistorico` (`noweb.store` com `fullSync`), e novos `paginaDeConversas`/`paginaDeMensagens`/`baixarMidiaDaMensagem`; opção por conexão em `channel_sessions.metadata.guardar_historico` (`lib/channels/acervo-do-historico.ts`, rota `.../acervo`, tela `ChannelAcervo`). Importação: `lib/channels/historico/*` (prévia, rodada com teto e prazo, fichas do CRM, quedas, avisos da queda), rotas `.../historico` e cron `historico-import` (agendado a cada minuto), tela `ChannelHistorico`. Migration **0526**: mensagem `historico_importado` não passa pelos gatilhos, `fn_upsert_wa_conversation_importada`, tabela `importacoes_de_historico`, avisos `recuperacao_da_queda`/`cliente_sem_resposta_na_queda`, marca LGPD de quem foi apagado (`fn_titular_apagado_a_pedido`). Mensagem recuperada só aplica efeitos de "cliente respondeu" (`aplicarEfeitosDaRecuperacao`: opt-out, campanha, follow-up sem acordar, carimbo só para a frente). Aviso do navegador e mídia (sem transcrição/visão) ignoram o importado; `parseChatId` ignora `0@s.whatsapp.net`. Prova: `evidence/importacao-do-historico/2-previa.png`, `evidence/importacao-do-historico/3-importando.png` | `chataionline/seguranca-auditoria` |
| 15/11 | **Foto/áudio não sai duas vezes quando a rede cai no envio** (teste que faltava das respostas rápidas; o defeito existia aqui). `Composer.tsx` guarda o que cada arquivo da fila já subiu (retry não sobe de novo, mesmo caminho no Storage); `useSendMessage` repete a mesma `Idempotency-Key` para o mesmo conteúdo que falhou há menos de 2 min e espera `TETO_DE_MIDIA_MS + 30s` em envio com mídia (`lib/waha/teto-de-midia.ts`). Testes: `tests/unit/resposta-rapida-midia-nao-sai-duas-vezes.test.tsx` (falhava antes da correção), `use-send-message-idempotencia`, `use-send-message-prazo-de-midia` (do produto original). | `chataionline/seguranca-auditoria` |
| 15/11 | **Segurança: limite do código de duas etapas contado no servidor** (trazido do produto original, alerta GHSA-vgq7-h88j-vqrq). O contador de erros do código TOTP ficava só num cookie; agora `lib/auth/rate-limit.ts` (`mfaBloqueadoPorFalhas`/`registrarFalhaDeMfa`: 3 erros/min por pessoa, 30 por IP, 15/dia) vale em `app/actions/auth/verifyMfa.ts` e `updatePassword.ts` (erro `mfa_locked` com frase no `ResetPasswordForm`). Teste: `app/actions/auth/limite-do-segundo-fator.test.ts`. |
| 15/11 | **Senha nova acima de 72 bytes recusada com explicação** (trazido do produto original, #4313). `lib/auth/schemas.ts` mede bytes (`TextEncoder`), `updatePassword.ts` devolve `password_too_long` e o `ResetPasswordForm` mostra o motivo, em vez de "não foi possível". Testes: `lib/auth/schemas.test.ts`, `app/actions/auth/updatePassword.test.ts`. |
| 15/11 | **Códigos de recuperação da verificação em duas etapas consertados** (trazido do produto original: 41a645b49, f188c6ca0, 10acf360f, eb8eb0c56, 41e3f958b, 88ae386ca, 7179b25f8). Antes nenhum código funcionava (o hash era gravado como texto JSON de um Buffer e o login nunca achava). `lib/auth/recovery-codes.ts` grava HMAC-SHA256 com o `INTERNAL_SECRET` (`\x`+hex, a mesma forma na gravação e na busca) e normaliza espaços/hífen/minúsculas; `confirmMfaEnroll`, `regenerateRecoveryCodes` e `useRecoveryCode` escrevem só pelo client de serviço; `enrollMfa`/`confirmMfaEnroll` exigem `aal2` para cadastrar segunda verificação; `useRecoveryCode` percorre todas as páginas de usuários (antes só os 200 primeiros). Migration **0527**: só o servidor lê e grava `user_recovery_codes`, e os códigos da forma antiga são apagados. Tela de Segurança avisa "sem códigos válidos" (`app/app/settings/security/page.tsx` + `_client.tsx`). Testes: `tests/unit/codigos-de-recuperacao-ida-e-volta.test.ts`, `tests/unit/codigos-de-recuperacao-exigem-prova-na-sessao.test.ts`, `tests/invariants/codigos-de-recuperacao-so-o-servidor-grava.test.ts`, `tests/invariants/codigos-de-recuperacao-antigos-saem.test.ts`. Evidência: `evidence/codigos-de-recuperacao/1-aviso-sem-codigos.png`, `evidence/codigos-de-recuperacao/2-confirmar-gerar.png`. |
| 15/11 | **Ações de administrador pedem o código de duas etapas** (trazido do produto original, d3dd42c5d, e a régua de `requirePlatformAdmin` de lá). Quem TEM fator e entrou só com a senha agora recebe `mfa_required` em `updateTenant`, `updatePipelineConfig`, `atualizarInterfaceDaEmpresa`/`atualizarBloqueioAteAssumir`, `definirExigenciaDeMfa`, `connectNuvemshop`/`disconnectNuvemshop` (todas gravam pelo client de serviço, que passa por cima da trava do banco); as telas mostram "Confirme o código do seu aplicativo…". `lib/auth/requirePlatformAdmin.ts` passa a pedir o código para quem tem fator mesmo com `mfa_required = false`. Testes: `tests/unit/acoes-da-empresa-pedem-o-codigo.test.ts` (com varredura de `app/actions`), `lib/auth/requirePlatformAdmin.test.ts`. |
| 15/11 | **Links de e-mail escapados e log sem dado do cliente** (trazido do produto original, parte de segurança de e2fb2b8e9). `lib/email/templates/invite.ts` (o comentário dizia que escapava e não escapava) e `lib/lgpd/email-delivery.ts` passam o link por `escapeHtml`; `lib/email/resend.ts` não registra destinatário, assunto nem prévia quando o envio está desligado. Testes: `tests/unit/lgpd-email-url-nao-vira-html.test.ts`, `tests/unit/email-desligado-nao-registra-cliente.test.ts`. |
| 15/11 | **Atalho de plataforma da API pede o código** (trazido do produto original, 4961dadae, adaptado). Em `lib/auth/require-role.ts` o ramo `allowPlatformAdmin` devolvia sucesso sem papel e sem MFA, em qualquer organização (o alvo pode vir do path); agora chama `mfaEmDivida()` antes e responde 403 `mfa_required` (com auditoria `authz.denied`). Teste: `tests/unit/require-role-mfa.test.ts` (o caso antigo "passa sem ler MFA" virou três: aal1 barrado, aal2 passa, sem fator passa). |
| 16/11 | **Grupo 4: correções escolhidas pelo dono** (refeitas à mão a partir do produto original). Pausa da IA observável (`lib/escalacao/atendimento-manual.ts`, 1d4befcdd); eco do envio com id carimbado no meio não pausa a IA (`lib/waha/ingest.ts` `ehEcoDeEnvioNosso`, 53bbdd1b5); Publicar acende depois de salvar (`AgentForm.tsx`, 069f1ad1d); PATCH de produto não zera estoque (`lib/schemas/produtos.ts`, 4d54015e4); credencial reserva do canal oficial só para o número dela (`lib/channels/meta/credentials.ts`, 41c5ed287); Renomear agente com nome repetido (`lib/ai/agents/nome-repetido.ts`, d99164196); lista de produtos e barra de busca no celular (a6865b05c + ajuste da barra daqui); coluna vazia do funil (33bd220b5); barra de rolagem do tema (3d24f7fa2). **Não se aplicam aqui**: Reconectar com vaga do plano (aqui a linha morta já conta no plano), etapa que exige arquivo (não há campo do tipo arquivo), dica do ícone "Sugerir resposta" (o botão não é usado), sobreposto que fecha (classes que este fork não usa). Prova: `evidence/grupo-4-correcoes/1-lista-de-produtos-375px.png` |
| 17/11 | **O1 — A IA responde em grupo, por chave por grupo** (trazido do produto original, a76366005 + 691a626b8, #2729). Migration **0528** (`channel_session_groups.ia_responde`, padrão desligado); régua única `lib/grupos/ia-no-grupo.ts` (`grupoLiberaIa`), lida no ingest do grupo (`lib/grupos/ingest.ts`, pede `ai_agent.dispatch_requested`) e no drain (`lib/agent-engine/edge/crm/drain.ts`, LEFT JOIN na fila do grupo; **o chatbot nunca conduz grupo**, decisão do dono). Rota `PUT /channel-sessions/[id]/groups` aceita `ia_responde` (409 `grupo_desligado`; auditoria `channel.group_ai_enabled`/`_disabled`); chave na tela `components/connections/GruposSheet.tsx`. A IA sabe quem escreveu: `get-lead-context` traz `sender` do `metadata.group_sender`, `loadInboundForJob` lê corpo e autor juntos e o ritual põe `remetente` na mensagem atual. Provas: `evidence/ia-em-grupo/1-grupos-com-chave-da-ia.png`, `evidence/ia-em-grupo/2-ia-liberada-no-grupo.png` |
| 17/11 | **O2 — O Jev completo** (trazido do produto original, ondas 3 e 4 do Jev e a origem OpenRouter, #2947). `lib/ai/decisao/` no estado de lá (pedidos, follow-up, urgência, origem). Migration **0529** (avisos `jev_pedido_de_humano`/`jev_parar_de_receber` com índice único e dois gatilhos que os fecham; `jev_router_decisions`; expurgo das duas). Ligações: pedidos em `workers/ai-sentiment-worker.ts` + `.pedidos.ts`, e no áudio em `workers/media-derive-worker.pedidos.ts` (substitui o antigo `pedido-de-parar`); follow-up em `lib/agent-engine/agent/followup-turn.ts` (só observa); urgência represada em `inbound-turn.ts` (só com o teto de envio, só onde a regra não viu); roteador sob demanda + `router-decision-log.ts` em `resolve-turn-agent.ts` (só com a IA de sempre como reserva), tela IA › Execuções › Roteamento (`RoteamentoResultados.tsx`, rotas `routing-results`). As duas conferências que ficaram de fora entraram depois, na linha seguinte. Tudo desligado sem a chave do Jev (TypeSafe, ou uma credencial OpenRouter). Provas: `evidence/jev-completo/1-cartao-do-jev-com-as-tarefas-novas.png`, `evidence/jev-completo/2-roteamento-do-jev-em-execucoes.png` |
| 17/11 | **O3, fatia 1 — Prospecção: onde buscar as empresas** (trazido do produto original: b41244e59, 80269e344, ba6578dab, 0134dd33d). `lib/prospecting/provedor.ts` escolhe o motor por empresa (`organizations.settings.prospecting.provider`): `apify` (padrão), `scavio` (`provedor-scavio.ts`) e `local-http` (`provedor-local-http.ts`, URL da instalação em `PROSPECTING_LOCAL_HTTP_URL`, sem chave por empresa). Busca no idioma da empresa (`lib/prospecting/idioma.ts`). Feito aqui: a escolha na tela (`app/app/prospecting/_client.tsx`) e no `configure` da rota, que devolve a escolha anterior se a chave não passar. Provas: `evidence/prospeccao-motor-de-busca/1-onde-buscar-apify.png`, `evidence/prospeccao-motor-de-busca/2-onde-buscar-scavio.png`, `evidence/prospeccao-motor-de-busca/3-motor-proprio-sem-chave.png` |
| 17/11 | **O4 — Empresa-molde de IA** (trazido do produto original: 2484a3ca0, migration 9096 de lá). Migration **0530** (`platform_settings.molde_de_ia_org_id`; gatilho `fn_molde_de_ia_na_org_nova` copia as funções sem endereço próprio e de provedor com chave da instalação, com `credential_id` nulo; `fn_seed_org_llm_defaults` ganha o degrau do molde; audita `ai.molde_de_ia_aplicado`). Tela em Painel › Recursos opcionais (`app/admin/(protected)/sistema/_molde-de-ia.tsx`, action `updateMoldeDeIa` só para admin `full`, audita `platform.molde_de_ia_updated`) e cartão na empresa (`CartaoDaIaDoMolde`). Ficou de fora: o aviso no formulário de empresa nova e o ponteiro em Configuração (as telas daqui são outras). Provas: `evidence/molde-de-ia/1-molde-de-ia-em-recursos-opcionais.png`, `evidence/molde-de-ia/2-empresa-nascida-com-a-ia-do-molde.png` |
| 17/11 | **Jev — as duas conferências que tinham ficado de fora** (trazidas do produto original, #2231 e #2234). **Fato:** `lib/agent-engine/guardrails/promise/evidencias-comerciais.ts` junta o que o catálogo e a base devolveram no turno (busca nativa e `crm_search_products`/`crm_search_knowledge` do MCP, em `inbound-turn.ts`); `lib/ai/decisao/afirmacao-de-fato.ts` pergunta ao Jev; o gate `factual_claim` entra na cadeia (versão 8), chamado ANTES de tomar conexão, junto da pausa humana, com o corpo do modelo (os ajustes de estilo só trocam pontuação); a lista de segurança do agente mostra a camada nova ("Liga-se no cartão do Jev"); nesta versão a tarefa **só observa** (`soObserva`: nenhum envio é barrado); o caminho de decidir já está ligado para quando vier — no Testar vira aviso (`warnings` da prévia, mostrado no `TestPanel`), no modo assistido é impedimento —, e a resposta aprovada só fecha o par (`approved-reply.ts`). **Campo:** `lib/mcp/conferencia-de-campos.ts` + `lib/leads/padrao-do-campo*.ts` no `crm_update_lead` (o `crm_create_lead` daqui não aceita campo personalizado); o contato do turno entra no ctx do MCP em `lib/ai/runtime/tools.ts`. Diferenças: sem campos de contato (todo campo é do negócio) e sem os perfis de país no scrub. Provas: `evidence/jev-conferencias/1-cartao-do-jev-com-as-duas-conferencias.png` |
| 18/11 | **Agentes (S2, parte 1): texto de reserva, "usar como exemplo para a IA" e campos do card no resumo da passagem** (trazido do produto original). Reserva: `lib/texto/reserva-da-variavel.ts` (sintaxe única) lida por `lib/automation/template.ts`, `lib/inbox/template-vars.ts`, `lib/campanhas/renderizador.ts` e `lib/operacao/modelos-de-mensagem.ts`; dica no `CampoComVariaveis`. Exemplo: `hooks/inbox/useMarcarComoExemplo.ts` + botão e selo em `ConversationListItem` (só atendente para cima). Passagem: `mostrar_no_resumo_da_passagem` em `lib/schemas/settings.ts`, leitura em `lib/leads/campos-do-resumo-da-passagem.ts`, bloco "Dados coletados" em `lib/escalacao/briefing-da-passagem.ts`. Sem migration. Não trazido: campos de moeda e de escopo "contato" (o fork não tem esses tipos) | `chataionline/seguranca-auditoria` |
| 18/11 | **Funil (S3): última mensagem com hora e "Abrir conversa", tarefas no card e na ficha, aba Lista, etapa de entrada escolhida, pós-venda ao ganhar** (trazido do produto original). Card: `components/kanban/ConversaSlot.tsx` + `AbrirConversaDoLead.tsx`; tarefas: `TarefasNoCard`/`TarefasDoNegocio` e `withTarefas` na rota do quadro. Lista: `app/api/v1/pipelines/[id]/leads/route.ts` (páginas no banco, filtros Responsável/Status), `hooks/kanban/useLeadsPaginados.ts`, `components/kanban/ListaDoFunil.tsx`, abas em `app/app/pipelines/[id]/_client.tsx` (`?visao=lista`). Entrada: `settings.entrada_do_inbox` lida por `lib/leads/nascimento-do-lead.ts`, escolha em Configurações › Funis, etapa escolhida ao levar para outro funil (`MoveToOtherPipelineDialog`). Pós-venda: ramo `lead.won` de `lib/automation/actions/create-or-move-lead.ts` (cria card novo, uma continuação por negócio). Sem migration. Não trazido: **arquivos anexados ao negócio** (o fork não tem a tabela), colunas/ordenação/visões salvas da Lista, anexos copiados no pós-venda | `chataionline/seguranca-auditoria` |
| 18/11 | **Contatos (S4, parte 1): exportar CSV/vCard e telefone brasileiro vira +55** (trazido do produto original, #2759 e #3301). Exportar: `app/api/v1/contacts/export/route.ts` (só gerente, audita `contacts.exported`), `lib/contacts/exportar.ts`, menu "Exportar" em `app/app/contacts/_client.tsx` (exporta o filtro da tela; a lista daqui filtra por UMA etiqueta). Telefone: `telefoneDoPais` em `lib/schemas/contacts.ts`. Sem migration. Não trazido ainda: campos personalizados ao criar contato (o fork não tem campo de escopo contato), etiquetas sugeridas, seleção em lote e sincronizar a agenda do celular | `chataionline/seguranca-auditoria` |
| 18/11 | **Automação: ação "Tirar tag" (S5, parte 1)** (trazido do produto original: 0768 de lá). Funções `fn_lead_remover_etiquetas`/`fn_contato_remover_etiquetas` (migration **0548**), `lib/automation/actions/remove-tag.ts`, formulário em `app/app/webhooks/_components/ActionConfigForm.tsx`. Tira a etiqueta no próprio UPDATE do banco, então dois eventos ao mesmo tempo não desfazem um ao outro. Invariante `tests/invariants/remove-tag-concorrente-nao-apaga.test.ts`. Não trazido ainda: e-mail, mensagem para a equipe, condições novas, rodízio, fila e webhook de ganho/perda | `chataionline/seguranca-auditoria` |
| 18/11 | **Automação: gatilhos "negócio ganho" e "negócio perdido" (S5, parte 2)**. `lead.won`/`lead.lost` entram em `ENTIDADE_ESPERADA_POR_GATILHO` (entidade `lead`, a que o trigger de banco grava), o motor hidrata negócio + contato para essa entidade, e aparecem na tela de regras (rótulos, campos, espanhol). Sem schema novo. Teste `lib/automation/gatilho-ganho-e-perda.test.ts`. Falta: condições novas, follow-up, rodízio, fila | `chataionline/seguranca-auditoria` |
| 18/11 | **Automação: ação "Enviar e-mail" (S5, parte 4)**. `send_email` (`lib/automation/actions/send-email.ts`): pelo roteador de e-mail da instalação (SMTP ou Resend). Destinatário é escolha fechada (contato, dono do negócio, gerentes, uma pessoa) — nunca endereço livre; ao contato valem as guardas de bloqueado/pessoal/sempre humano/recusa; texto escapado e assunto sem quebra de linha. Sem e-mail ligado = `skipped`. Sem schema novo. Falta do S5: condições novas, follow-up move o card e grava tag, rodízio, fila, jeito de distribuir por número | `chataionline/seguranca-auditoria` |
| 18/11 | **Contatos (S4): campos personalizados ao criar e etiquetas sugeridas ao digitar**. `components/contacts/NewContactDialog.tsx` agora lê os campos do funil padrão (mesma fonte da edição da ficha, obrigatórios cobrados) e sugere etiquetas do vocabulário da organização (`lib/contacts/sugestoes-de-etiqueta.ts`, comparação pela forma normalizada). Novo `useOrgAtivaId` em `AuthProvider` (devolve `null` fora do provider). Sem schema novo. Falta do S4: seleção em lote e sincronizar agenda do celular. Telas ainda sem prova pelo navegador | `chataionline/seguranca-auditoria` |
| 18/11 | **Contatos (S4): seleção em lote**. Caixinha em cada linha da lista (só gerente, que é quem exporta) e barra "N marcados" com exportar CSV/vCard só dos marcados, até 100 (`GET /api/v1/contacts/export?ids=…`, mesmo escopo da lista: org ativa, só pessoa, sem lápide de fusão; `lib/contacts/exportar.ts`, `ContactsTable.tsx`). Sem migration. Falta do S4: sincronizar agenda do celular. Tela sem prova pelo navegador | `chataionline/seguranca-auditoria` |
| 19/11 | **Gestão (S6): agenda com equipe, etapa 1 (migration 0561)** (trazido do original, #4006 e #4286; sem o "levar dados do negócio ao Google"). `calendar_appointments.team_guest_user_ids uuid[]` + GIN; gatilho `fn_appointment_team_guests_scope` recusa quem não é membro ativo e mais de 20 (só quando a lista muda); `fn_google_projection_stamp` conta a lista; `fn_appointment_change_core` aceita no patch (`[]` desconvida, ausente não mexe). Rota `app/api/v1/agenda/agendamentos` (schema + `convidadosDaEquipeConferidos` no handler, 422 `convidado_fora_da_organizacao`); MCP não escolhe equipe. "Minha agenda": `lib/agenda/consulta.ts` filtra `owner_user_id` OU `team_guest_user_ids cs` e devolve `convidadosDaEquipe`. Google: `lib/agenda/google/convidados-da-equipe.ts` (e-mail da conta conectada, senão o de login), `evento.ts` (`propriedadesPrivadas`, `chataionline_guests`), `sync-model.ts` e `sync-executor.ts` (desconvida quem saiu, preserva RSVP). Regras puras `lib/agenda/convidados-da-equipe.ts` (`equipeParaSalvar` para a tela). Invariante `tests/invariants/agenda-equipe-na-edicao.test.ts`. Falta a etapa 2: seletor na tela, card "Com a equipe" e o Quadro por profissional | `chataionline/seguranca-auditoria` |
| 19/11 | **Gestão (S6): agenda com equipe, etapa 2** (trazido do original, #4006/#4286 e #4186). Tela de marcar/remarcar ganha o seletor "Equipe no compromisso" (`app/app/agenda/_client.tsx`; ao remarcar vem preenchido e o PATCH leva só a diferença, `equipeParaSalvar`); card da grade mostra "Com a equipe: …" (`GradeDaAgenda`, rótulo acessível sempre); `page.tsx` e `useAgendamentos` levam `convidadosDaEquipe`. Visão **Quadro por profissional**: `components/agenda/QuadroPorProfissional.tsx`, `lib/agenda/quadro-por-profissional.ts`, `hooks/agenda/useHorariosLivresPorPessoa.ts`, ligados em `AgendaInterativa`; só aparece com 2+ profissionais; o clique no bloco livre abre o painel com a pessoa da linha (`profissionalDoClique` → horários, rótulo e `owner_user_id` do POST). Sem os "fechamentos" do original (este projeto não tem). Testes: `GradeDaAgenda.convidados.test.tsx`, `QuadroPorProfissional.test.tsx`, `quadro-por-profissional.test.ts` | `chataionline/seguranca-auditoria` |
| 19/11 | **Auditoria 18/11 — os 3 que restavam (20, 21, 22)**. (20) Sair da conta cancela o push deste navegador (`encerrarPushDesteNavegador` em `lib/notifications/push_client.ts`, chamado no `AuthProvider` e em Configurações › Segurança) e apaga a linha (`removerPushAoSair` em `lib/notifications/web_push.ts`, filtrada pelo `user.id` do `getUser()`); "Sair de todos" e a troca de senha apagam todas as inscrições da pessoa. (21) DNS rebinding na busca do site do prospecto fechado: `lib/net/fetch-com-ip-fixo.ts` resolve uma vez, recusa se qualquer IP for interno e conecta só nos IPs conferidos pelo `lookup` (nome/SNI/Host preservados); é o `fetch` padrão de `lib/prospecting/site-fetch.ts`, e `site-enrich.ts` deixou de passar o `fetch` global. (22) "Tem WhatsApp?" da prospecção: só o número da campanha (`canalDaCampanha`; sem número, nada), só na janela/dias da prospecção desse número e até `TETO_DIARIO_DE_CONFERENCIA_POR_NUMERO` (50) por dia (`orcamentoDeConferencia` em `lib/prospecting/whatsapp.ts`; o veredito grava `canal`). Testes: `lib/notifications/push-ao-sair.test.ts`, `tests/unit/fetch-com-ip-fixo.test.ts` (servidor HTTP real), `lib/prospecting/whatsapp.test.ts`, `lib/prospecting/preparo.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Contatos (S4): sincronizar a agenda do celular (migration 0560)**. Botão "Agenda do celular" em Contatos: lê a agenda do número pareado por páginas (`WahaClient.listarAgendaDoAparelho`, adapter `listPhonebook`, capability `phonebook` só no WhatsApp pareado), cria quem não existe pela MESMA RPC do webhook (`fn_upsert_wa_contact`), grava o nome da agenda em `address_book_name`, origem `whatsapp_agenda`, até 500 por clique e `proximo_offset` para continuar. LGPD: antes de escrever, pergunta em lote quem foi apagado a pedido (`fn_titulares_apagados_a_pedido`, migration 0560; falha fechada). Erros com frase própria (`lib/channels/agenda-do-aparelho-falha.ts`: store desligado, sessão recusada, sem resposta, servidor). Serviço `lib/contacts/agenda-do-celular.ts`, rota `POST /api/v1/contacts/import/agenda` (agent+, audita `contacts.synced_from_phone`), tela `SyncPhoneContactsDialog`. Invariante `tests/invariants/lgpd-agenda-do-celular-nao-recria.test.ts`. Com isso o S4 está completo. **Não provado com aparelho real nem pela tela** (precisa do WAHA com store ligado na VPS) | `chataionline/seguranca-auditoria` |
| 18/11 | **Gestão (S6): quadro "Por etiqueta" em Desempenho (migration 0558)**. `fn_tag_metrics` (SECURITY INVOKER, mesma régua do por canal): conversas, 1ª resposta média e MEDIANA, sem resposta, por etiqueta da conversa; conversa com várias etiquetas conta em cada uma (a tela não mostra total). Rota `GET /api/v1/metrics/tags`, `lib/metrics/etiquetas.ts`, `EtiquetasPanel.tsx`. Invariante `tests/invariants/relatorio-por-etiqueta.test.ts`. Ainda não trazido: convidados e agenda em quadro (dependem da agenda com equipe). Tela sem prova pelo navegador | `chataionline/seguranca-auditoria` |
| 18/11 | **Automação: ação "Mensagem para a equipe" (S5, parte 3)**. `notify_team` (`lib/automation/actions/notify-team.ts`): recado interno por aviso no aparelho ao dono do negócio, aos gerentes ou a uma pessoa; se ninguém for alcançado, abre item na Central (tipo `other`). Nunca vai ao cliente. Sem schema novo. Formulário em `ActionConfigForm.tsx`, teste ao lado. Falta: e-mail, condições novas, rodízio, fila | `chataionline/seguranca-auditoria` |
| 18/11 | **Meta do mês no Desempenho (S6, parte 1)** (trazido do produto original: 0756 de lá). Tabela `crm_metas` (migration **0549**, RLS: lê quem é da empresa, grava só gerente+, sem apagar), rota `app/api/v1/metrics/metas/route.ts`, ação `app/actions/settings/definirMetaMensal.ts` (audita `crm_meta.created/updated`), painel `app/app/metrics/_components/MetaDoMesPanel.tsx` com o botão de definir a meta ali mesmo (no original é uma página em Configurações; aqui não precisa de porta nova). Só o indicador "vendas ganhas" da empresa. Não trazido: valor vendido × recorrência (depende de código que o fork não tem). Invariante `tests/invariants/meta-mensal-rls.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Desempenho: quadro "Por canal" (S6, parte 2)** (trazido do produto original: 0590 de lá). Função `fn_channel_metrics` (migration **0550**, SECURITY INVOKER: a RLS recorta quem olha), rota `app/api/v1/metrics/channels/route.ts` (janela máx. 90 dias, recusa com motivo), `lib/metrics/canais.ts`, painel `app/app/metrics/_components/CanaisPanel.tsx` no fim de Desempenho. Média da 1ª resposta vazia aparece como "—", nunca 0. Não trazido: recorte por etiqueta do contato e mediana da 1ª resposta (0720 de lá reescreve `fn_attendant_metrics`, que o fork não tem na mesma forma). Invariante `tests/invariants/relatorio-por-canal.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Aviso de agendamento no WhatsApp do dono, com resumo das 7h (S6, parte 3)** (trazido do produto original: 0704 de lá, como migration **0551**). Tela `app/app/agenda/avisos` (Configurações › Sua empresa › Aviso de agendamento, só admin), rotas `app/api/v1/agenda/aviso` e `/teste`, cron `agenda-resumo-do-dia` (agendado em `docker/scheduler/entrypoint.sh`), handler `lib/agenda/aviso-de-agendamento.handler.ts`, expurgo com piso de 30 dias no `data-retention`. Vem desligado. Remarcar/cancelar pelo Google Agenda agora também emite `appointment.rescheduled/cancelled`. Diferenças do original: sem o corte "organização parada" do dreno (o fork não tem) e sem o erro `canal_desativado` (o fork não tem canal desativado). **Ainda sem prova pela tela** (só testes e invariantes). Invariante `tests/invariants/aviso-de-agendamento-escrita.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Operação (S7, parte 1): avisos com o app fechado sem configurar e app instalável no celular** (trazido do produto original). Avisos: o instalador e o atualizador criam sozinhos, uma única vez, o par de chaves VAPID (`completar_par_vapid` em `hostgator-setup-kit/_common.sh`, chamado por `install.sh`/`update.sh`/`gravar_imagens`), nunca trocando um par que já existe; tela de Notificações diz o que falta (`_push-neste-endereco.tsx`). Provas: `tests/shell/par-vapid.test.sh`, `update-guard`, `test-validators` e testes de unidade. App: tela `app/app/settings/aplicativo` (passo a passo por iPhone/Android, porta em Configurações › Sua conta), `lib/pwa/*` (captura o pedido de instalação do navegador na raiz do app), `app/manifest.ts` com id, cores e ícone `maskable`, ícone de 180 para o iPhone (`apple-touch-icon`). Não trazido: página "sem internet" e avisos na bandeja com o app aberto (partes de outros PRs do original), catálogo de recursos opcionais (o fork não tem). **Sem prova pela tela ainda** | `chataionline/seguranca-auditoria` |
| 18/11 | **Limpeza de mídia com interruptor (S7, parte 3)** (trazido do produto original: 0557+0572+9050 de lá, numa só como migration **0552**). `organizations.media_retention_enforced` (padrão ligado), `fn_enfileirar_midia_vencida` obedece ao interruptor e à pausa por pedido de LGPD, marca a mensagem `media_status='expired'` e apaga o anexo da nota interna por idade (`conversation_notes.media_expired_at/media_retention_days`). Tela: interruptor em Configurações › Empresa (`app/app/settings/tenant/_form.tsx`), aviso "Mídia apagada pela política de retenção" na bolha (`MessageBubble.tsx`), rota `messages/[id]/media` devolve 410, workers de derivação/persistência não buscam o que expirou. Sem a parte de anexo de negócio (o fork não tem). **Sem prova pela tela ainda.** Invariante `tests/invariants/retencao-de-midia-opt-in-e-marcador.test.ts`, unitário `retencao-de-midia-aplicada-1534.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Empresas: consulta de CNPJ, editar e excluir pela tela (S7, parte 4)** (trazido do produto original: #1937 e #2273). Rota `GET /api/v1/companies/lookup` (BrasilAPI antes de criar, só gestor, avisa CNPJ repetido), `DELETE /api/v1/companies/[id]` (gestor; recusa com 409 quando há pessoas vinculadas, audit `companies.deleted`), botões Consultar CNPJ no cadastro e Editar/Excluir no detalhe (`app/app/companies`). Enriquecimento que falha não troca mais o CNPJ formatado pelos dígitos. Não trazido: exclusão de empresa-cliente da instalação (#4306, o fork não tem essa base). Testes `crm-b2b-gestao-empresas`, `empresas-editar-excluir`. **Sem prova pela tela ainda** | `chataionline/seguranca-auditoria` |
| 18/11 | **Respostas rápidas entre empresas (S8)** (trazido do produto original: #1995 e #4283 parcial; migration **0553** = 9091 de lá). Botões Exportar e Importar em Respostas rápidas (só gerente/administrador, `app/app/templates/_components/BlueprintDeRespostas.tsx`); rotas `GET /api/v1/message-templates/exportar` e `POST .../importar` (envelope versionado, até 200 respostas, 2 MB, só em empresa sem resposta compartilhada, nunca sobrescreve); função `fn_importar_blueprint_de_respostas_rapidas` confere e grava numa transação só; audit `template.exported/imported`. Imagem e áudio não viajam. Não trazido: exportar/importar funis e o "playbook do catálogo de IA" (o fork não tem o catálogo de playbooks). **Sem prova pela tela ainda.** Invariante `blueprint-de-respostas-rapidas-rls.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Playbooks do catálogo: aviso de versão nova e adoção (S8, parte 2)** (trazido do produto original: #1927 e #1951). Em Inteligência › Skills, a cópia de uma skill do catálogo mostra "Há uma versão nova no catálogo" e o botão "Adotar versão nova" (só gerente); editar a cópia preserva o vínculo com o catálogo (`forked_from_version_id`), então o aviso não some na primeira edição. Arquivos: `app/api/v1/ai/skills/route.ts` e `[name]/route.ts`, `app/app/ai/skills/{page,_client}.tsx`, `hooks/ai/useSkills.ts`. Sem migration. **Sem prova pela tela ainda.** | `chataionline/seguranca-auditoria` |
| 18/11 | **Automação: condições novas (S5)**. Operadores `not_contains`, `gt`, `lt`, `is_set`, `is_empty` em `lib/automation/conditions.ts` (+ `lib/schemas/webhooks.ts`, lista da tela em `RuleEditor.tsx`). `gt`/`lt` só comparam número (texto, vazio e ausente nunca passam); `is_set`/`is_empty` ignoram o valor. O produto original só tem é/não é/contém, então a escolha dos operadores é nossa. Sem schema novo. Teste em `lib/automation/conditions.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Follow-up: passo "Atualizar o card" (S5)**. Nó novo `crm_update` no desenho do follow-up (`lib/followup/graph-schema.ts`, motor em `engine.ts` → `atualizarCard`, tela em `forms/CrmUpdateForm.tsx` e `nodes/CrmUpdateNode.tsx`). Move o negócio mais recente do contato de etapa (só dentro do mesmo funil) e/ou põe e tira etiquetas; não fala com o cliente. Publicar recusa o passo vazio (`crm_update_vazio`). Não emite o evento `lead.tag_added` (como a ação de automação faz). Sem schema novo. Teste em `lib/followup/crm-update.test.ts`; falta testar o `atualizarCard` contra banco e abrir a tela no navegador | `chataionline/seguranca-auditoria` |
| 18/11 | **Distribuição: modo "Menor carga" (S5)**. O rodízio já existia no produto; faltava o modo que dá a conversa a quem tem menos conversas abertas. `least_load` em `lib/schemas/routing.ts` (+ `modoDistribuiSozinho`), `selectLeastLoad` em `lib/routing/decide.ts`, escolha na tela Configurações › Atendimento. Vale para a organização toda; o modo por número ficou para depois (a configuração mora na organização, não no canal). Sem schema novo; teste em `lib/routing/decide.test.ts` | `chataionline/seguranca-auditoria` |
| 18/11 | **Conversa sem resposta volta para a fila (S5)**. Opção `unanswered_return_after_minutes` em `settings.routing` (desligada por padrão), cron novo `app/api/v1/cron/conversa-sem-resposta` (a cada 5 min, no `docker/scheduler/entrypoint.sh`), regra pura em `lib/routing/sem-resposta.ts`, escolha em Configurações › Atendimento. Usa a `fn_conversation_assign` (motivo `release`, com a trava "só se o dono ainda é este") e pede o roteamento de novo. Conta do mais recente entre a fala do cliente e o momento em que o atendente assumiu. Sem schema novo. Testes em `lib/routing/sem-resposta.test.ts`; falta provar contra banco real | `chataionline/seguranca-auditoria` |
| 18/11 | **Cada número com seu jeito de distribuir (S5)**. Migration **0559**: coluna `channel_sessions.routing_mode` (NULL = segue a organização) e função `fn_set_channel_distribution_mode` (gerente+, suporte com escrita, MFA). O worker (`lib/routing/worker.ts`, `modoDoNumero`) usa o modo do número antes do da organização. Rota `PATCH /api/v1/settings/routing/channels/modo`; escolha por número em Configurações › Atendimento › Responsáveis por número. Invariantes `tests/invariants/jeito-de-distribuir-por-numero.test.ts` (função e worker, nos dois sentidos) e `tests/invariants/atualizar-card-e-fila-sem-resposta.test.ts` (prova contra banco real do passo "Atualizar o card" e da chamada do cron de fila) | `chataionline/seguranca-auditoria` |
| 19/11 | **Planos (Opus 5.5 alto)**: Escala pelo checkout com 7 dias grátis e troca de plano entre os três; recursos novos distribuídos por plano com trava na rota e no motor (`ia_em_grupo`, `automacoes_avancadas`, `jev`; telefone oculto em `permissoes_avancadas`); extras à parte (`lib/billing/extras.ts`, migration **0562**); descer exige caber (`lib/billing/uso-do-plano.ts`); cron `troca-de-plano-vencida`; e-mails `troca_agendada`/`troca_aguardando_pagamento`. Auditoria das travas (2 auditores): 23 achados, 17 consertados, 3 a decidir, 3 pendentes (o maior: limites passáveis gravando direto no banco). Planilha, aba "Auditoria planos 19/11". Página de vendas: ramo `chataionline/escala-no-checkout` | `.changes/planos-escala-no-checkout-e-extras.md` |
| 19/11 | **Limites do plano dentro do banco (migration 0563, Opus 5.5 alto)**: gatilho `fn_cota_do_plano_na_escrita` em chatbots, funis, agentes, equipe e números (só para a escrita como `authenticated`; o servidor já conta antes); `fn_limite_do_plano`/`fn_plano_alcanca` espelham o catálogo (`tests/unit/limites-do-plano-no-banco.test.ts` confere); distribuição por número exige Escala nas funções do banco. Achados 5 e 21 da auditoria de planos consertados | `.changes/planos-escala-no-checkout-e-extras.md` |
| 19/11 | **As 3 decisões e os 2 baixos da auditoria de planos (Opus 5.5 alto)**. (12) Teste grátis de 7 dias **só no cartão de crédito**, nos três planos; Pix e boleto pagam na hora (`temDireitoAoTeste` em `src/lib/teste-gratis.ts` da página de vendas, textos do checkout, cards, termos e `llms`). (13) Sem clientes ainda: nada a fazer. (20) Webhook de saída fica liberado no Essencial: é só um envio do servidor, sem custo. (17b) `emit_event` recusa de login os 5 eventos que mandam e-mail de cobrança (migration **0564**, `reserved_billing_event`; a definição em vigor é a do bloco da 0554 no baseline). (22) `sendTurnMessage` confere o extra de nota de voz na hora de enviar (`lib/agent-engine/edge/crm/send-message.ts`); sem ele sai em texto. Testes: `tests/invariants/endurecimento-pos-auditoria.test.ts` (0564), `tests/unit/send-turn-message-voz.test.ts`, `tests/checkout*.test.ts` da página de vendas | `.changes/planos-escala-no-checkout-e-extras.md` |
| 20/11 | **Lojas virtuais na Captação (Opus 5.5 alto)**: `lib/webhooks/lojas.ts` entende o aviso da Shopify (cabeçalho `X-Shopify-Topic`), WooCommerce (`X-WC-Webhook-Topic`), Yampi (`{event, resource}`), CartPanda (`?plataforma=cartpanda`, PROVISÓRIO: conferir o 1º aviso real) e o formato ChatAI (`evento_da_venda`, para Wix/Make/Zapier). Assinatura HMAC-SHA256 base64 conferida; campo "Chave de assinatura da loja" na tela; ping da WooCommerce responde 200. Recuperação = follow-up pela etapa "Carrinho abandonado"/"Aguardando pagamento" (cancela sozinho quando a compra entra). Exige o recurso `webhooks` (Impulso). **Nuvemshop**: conecta, mas nada consome os avisos ainda (falta ler o pedido pela API e buscar checkouts abandonados; antes, cadastrar o app de parceiro). Página de vendas: integrações dizem o que fazem; Nuvemshop "Em breve"; Mercado Pago saiu | `.changes/lojas-no-crm.md` |
| 20/11 | **Recuperação de carrinho e Pix em TODOS os planos (decisão do dono; Opus 5.5 alto)**: recurso novo `lojas` (desde o Essencial) no catálogo; a rota de captação pede `lojas` para aviso de loja/plataforma de venda e `webhooks` (Impulso) para formulário/Zapier — com a frase que explica no 403; criar/ligar fonte pede `lojas`. No Essencial, follow-up pela ETAPA de recuperação (Carrinho abandonado, Aguardando pagamento, Pagamento recusado/expirado — nomes de `ETAPAS_DO_EVENTO`) vale com as peças sem IA (`gatilhoParaOPlano` em `lib/billing/followup-pelo-chatbot.ts`, usado no publicar e no motor). Texto do follow-up passa a preencher variáveis pelo renderizador das automações (`lib/followup/campos-no-texto.ts`): {{produto}}, {{valor}}, {{link_checkout}}, {{primeiro_nome}}, reserva. Migration **0565** só põe a frase no card do Essencial. Menu: Webhooks › Receber dados / Leads recebidos | `.changes/lojas-no-crm.md` |
| 20/11 | **Nuvemshop de verdade (Opus 5.5 alto)**: o aviso `nuvemshop.order_*` ganhou consumidor (`lib/nuvemshop/pedido.handler.ts`, registrado no dreno do `event_log`): lê o pedido pela API e entrega à MESMA rota de captação no formato ChatAI (`lib/nuvemshop/venda.ts` + `captacao.ts`, chamada dentro do processo). Carrinho abandonado: cron `nuvemshop-checkouts` a cada 15 min (`GET /checkouts`, cursor `store_metadata.ultimo_carrinho_id`, espera 30 min, ignora > 24 h). A fonte "Nuvemshop" nasce sozinha na 1ª venda (funil padrão) e aparece em Webhooks › Receber dados. Token recusado → integração `token_expired`. **Achado de quebra:** o formato ChatAI (Wix/Make/Zapier) descartava 6 dos 10 nomes canônicos de evento, entre eles `aguardando_pagamento` que o guia do Wix ensina — consertado em `eventoDaVenda`. Falta: cadastrar o app no Portal de Parceiros (permissão `read_orders`) e preencher `NUVEMSHOP_APP_ID/CLIENT_ID/CLIENT_SECRET`; até lá a página diz "Em breve" | `.changes/nuvemshop-pedidos-e-carrinhos.md` |
| 20/11 | **Vendas por campanha (pedido do dono; Opus 5.5 alto)**: tela `/app/ads/campanhas` (Análise, `manager`) com contatos, negócios, avançaram, vendas, faturamento e taxa por plataforma (Meta, Google Ads, TikTok, Pinterest, Taboola, outras, sem origem) e campanha, períodos 7/30/90. Conta no banco: `fn_vendas_por_campanha` (migration **0566**, só service_role): 1º clique do link rastreável (`utm_source`/`utm_campaign`) > clique do Google > anúncio de clique para o WhatsApp (nome pelo `ad_hierarchy_cache`). Links rastreáveis ganharam o endereço pronto por plataforma (`PARAMETROS_POR_PLATAFORMA`), e marcador não trocado (`__CAMPAIGN_NAME__`) é descartado. Falta: devolver a venda ao pixel do TikTok (Events API) e do Pinterest (Conversions API); gasto das campanhas de TikTok/Pinterest | `.changes/vendas-por-campanha.md` |
| 20/11 | **Venda devolvida ao TikTok, Pinterest e Taboola (pedido do dono; Opus 5.5 alto)**: transportes `lib/plataformas-de-anuncio/{tiktok,pinterest,taboola}/conversions.ts` (TikTok Events API 2.0 `CompletePayment` com `ttclid`; Pinterest Conversions API `checkout` com `epik` + IP/navegador do clique; Taboola postback S2S com `click-id` = `tblci`, sem token, `dataset_id` = nome do evento), registrados no `registry.ts` e no mesmo `conversaoDeVendaHandler`. O link rastreável guarda o código de clique em `query_raw.clique` (e, só no Pinterest, `query_raw.cliente`), e a 1ª mensagem marca o contato com `ad_platform` da plataforma e `ad_source_id` = código. Tela: seção "TikTok, Pinterest e Taboola" em Configurações › Conversões. Migration **0567**: constraint de `ad_platform_connections` + `fn_vendas_por_campanha` reconhece o contato marcado. Testado com envio simulado; falta o teste com contas de anúncio reais | `.changes/conversoes-tiktok-pinterest-taboola.md` |

- **O5b — Público do agente (dois agentes no mesmo número)** — porta do upstream #3722 (fa05a7f2b, c1118f652, 98ab14938): etiquetas, funis e origem do contato decidem qual agente do número atende; ninguém aceita = silêncio com a mensagem na caixa de entrada. A fatia 2 (o roteador respeitar o público, 80f94fc03) **não** foi portada: depende do contexto do CRM no roteador (#3917) e das regras de remetente, que o fork não tem. Prova: `evidence/publico-do-agente/1-publico-do-agente-na-tela-do-gatilho.png`.

- **O5c — Qualificar antes de distribuir** — porta do upstream #3966 (ad538741e), migration 0532: o `routing-worker` pula enquanto há IA publicada no número e não houve handoff (`lib/routing/qualificacao-da-ia.ts`, falha aberta); o handoff pede o roteamento uma vez (`fn_routing_assignment_changed` olha `last_handoff_at`). Sem IA, nada muda. Os ramos de caso da conversa e destino padrão do número do upstream não existem no fork e ficaram de fora.

- **O6 (parte 1) — Economia de IA e banco** — (a) o laço do agente para depois da última mensagem declarada (`lib/agent-engine/agent/parada-apos-envio.ts`, knob `AGENT_STOP_AFTER_FINAL_SEND`, padrão `on`), sem a chamada extra ao modelo; (b) piso ocioso dos crons (`lib/cron/piso-ocioso.ts`): 14 rotas saem cedo quando o retrato (uma consulta a cada 30 s, pelo pool `pg`) diz que não há trabalho — consulta provada contra o baseline em `tests/invariants/piso-ocioso-do-fork.test.ts`. (c) visão de foto por agente (migration 0533, `image_vision_enabled`, ligada por padrão): desligada, o turno troca a foto por um aviso e mantém a legenda (`lib/agent-engine/agent/visao-de-foto.ts`), e a empresa cujos agentes publicados todos a desligaram não paga a descrição no `media-derive-worker`. A 0533 também pôs `inbound_debounce_ms` (0531) no gatilho de imutabilidade, que faltava. Prova: `evidence/fotos-do-cliente/1-fotos-do-cliente-ligado.png`, `evidence/fotos-do-cliente/2-fotos-do-cliente-desligado.png`. Diferente do upstream, não há a "leitura adiada" (reabrir a foto quando aparece leitor): empresa sem agente publicado continua descrevendo, por cautela.

- **O3 — Prospecção completa (terminada)** — os arquivos da prospecção (`lib/prospecting`, `app/app/prospecting`, `app/api/v1/prospecting`, `components/prospecting`) passaram para a versão final do produto original de 16/11, com as dependências trazidas (planilha, materiais, links e diagnóstico do contato, conferência de número no adaptador do WAHA, `comIdDaRequisicao`) e as escolhas daqui mantidas: o seletor de motor de busca, a trava do módulo de disparo em massa em todas as rotas e no cron, e a auditoria do site sob demanda e desligável. Migrations 0534–0538. Depois vieram as quatro partes que tinham ficado de fora: **dias da prospecção por conexão** (migration 0539, Conexões › Proteção de envio), **marcas "pessoal" e "sempre humano"** na ficha (0540), **"não tenho interesse"** só na conversa da prospecção, com adiamento virando tarefa (`lib/channels/pos-entrada.ts`), e o **telefone extra** (O8, abaixo). Continua de fora só o token `dsk_` nas rotas de IA. Prova: `evidence/prospeccao-completa/1-campanha-com-site-e-whatsapp.png`.
- **O8 — Ficha com vários telefones** — trazido do produto original (migrations 9043, 9241, 9354 e o commit a2eb56fb6 de lá), migration **0541**: tabela `contact_phones` com RLS, "um número, uma ficha viva" por gatilho, `fn_upsert_wa_contact` procura nos extras, `fn_mesclar_contatos` guarda o número da ficha absorvida, LGPD apaga e marca todos os números. As funções reescritas partem da última versão DESTE fork (fusão em três vias). Tela: `components/contacts/TelefonesDaFicha.tsx` na ficha; rotas `app/api/v1/contacts/[id]/phones`; a resposta volta pelo número que escreveu (`lib/waha/ultima-recebida.ts`, `reply-address`, linha "A resposta sai por" no cabeçalho). Prova: `evidence/ficha-varios-telefones/1-ficha-com-tres-telefones-e-marcas.png`, `evidence/ficha-varios-telefones/2-protecao-de-envio-dias-da-prospeccao.png`.
- **O7 — Setores completos e atendimento conjunto** — plano e decisões em `docs/chataionline/o7-setores-fila.md` (os setores daqui, 0496, foram estendidos; as tabelas de setor do produto original NÃO vieram). (1) modo "os seus e os do seu setor" (0543); (2) convidar colega para a conversa (0544, `conversation_participants`; ler não é mandar — fechar, setor, chatbot e status exigem quem já controlava, `lib/inbox/controle-da-conversa.ts`); (3) horário por setor (0545, `setores.horario`, regra em `lib/routing/eligibles.ts`); (4) a IA passa a conversa para um setor (`crm_set_conversation_sector`); (5) selo do setor na lista da Inbox. Provas: `evidence/atendimento-conjunto-e-setor/1-convidar-colega.png`, `evidence/atendimento-conjunto-e-setor/2-colega-na-conversa-e-modo-do-setor.png`, `evidence/atendimento-conjunto-e-setor/3-horario-do-setor.png`.
- **O9 — Atualização segura** — trazido do produto original (#2757 e #2756: d82bd2454, 47e64a959, f66649bf6, ef7962407, e9806a601; o 514183f69 e o 6d6175b0c NÃO, por dependerem de peças que este kit não tem). Painel: botões "Voltar para a versão anterior" e "Forçar atualização" no estado de falha, e o aviso "o sistema voltou sozinho" (`UpdatePanel.tsx`; rota `system/update` aceita `{ rollback: true }` e `{ force: true }`). Kit: o `update.sh` arma a vigília (`vigia_armar`, passo 1.6) e o `agent.sh` volta sozinho depois de 2 healthchecks seguidos sem resposta numa janela de 2 h, e avisa o app (`kind: rollback`). Provas: `tests/shell/vigia-da-volta-pos-atualizacao.test.sh`, `tests/shell/app-no-ar-pelo-corpo.test.sh` (em `pnpm test:shell`), `evidence/atualizacao-segura/1-falhou-botao-voltar.png`, `evidence/atualizacao-segura/2-voltou-sozinho.png`.
- **S1 — Inbox** — trazido do produto original, um commit por peça: (1) canal no topo da conversa e o NOME do canal antes do número (`rotuloDoCanalDaConversa`, #2383); (2) vários anexos no "+" e arrastar arquivo para o campo, na mesma fila da prévia (#4364, #3708); (3) mensagem apagada em cinza dizendo quem apagou (`lib/messaging/apagada.ts`); (4) visto azul ao responder (`WahaClient.sendSeen`/`marcarConversaComoLida`, #2981 — nos testes, `tests/support/waha-visto-azul.ts` faz o receptor falso ignorar o `/api/sendSeen`); (5) texto do áudio no balão (`MediaRenderer`, a lista de mensagens passa a trazer `media_derived_text/status`); (6) anexo na nota interna — migration **0547**, bucket `internal-media`, rotas `notes/media` e `notes/[noteId]/media`, o gatilho LGPD da 0509 enfileira o anexo e a fila aceita o bucket novo (a varredura de órfãos e a retenção por idade do `internal-media` NÃO vieram); (7) nome salvo na agenda do celular — migration **0546**, `contacts.address_book_name`, rotina `contact-names` a cada 10 min no `docker/scheduler/entrypoint.sh`, `rotuloParaAEquipe`, busca, LGPD; nunca em mensagem (`tests/unit/nome-da-agenda-nunca-vai-ao-cliente.test.ts`); (8) a Inbox lembra o número e o "Não lidos" por empresa (`lib/inbox/filtros-lembrados.ts`); (9) painel da conversa com as etiquetas do negócio e o valor editável (`lib/leads/campo-de-moeda.ts`). Provas: `evidence/inbox-s1/1-inbox-canal-agenda-audio-apagada-nota-painel.png`, `evidence/inbox-s1/2-anexo-na-nota-interna-1-de-2.png`.

- **Auditoria de segurança de tudo o que entrou pela planilha (O1–O9 e S1–S8), 18/11** — guia `security-audit` do repositório `andrewsmorais/Auditoria-Claude`, perfil `standard`, Opus 5.5. Escopo: diff `d823c3914..2e656d9bf`. Resultado: 19 achados confirmados (1 alto, 7 médios, 11 baixos) e 2 pistas que precisam de conferência prática; **nada foi consertado ainda**. 1 ponto da planilha ficou adiado (conferência "tem WhatsApp?" da prospecção). Relatório em português: [`docs/audits/2026-11-18-auditoria-da-planilha.md`](../audits/2026-11-18-auditoria-da-planilha.md); registros completos (com o passo a passo de cada conserto) em `docs/audits/2026-11-18-auditoria-da-planilha-registros/`.
- **Consertos da auditoria de 18/11 — o alto, os 7 médios e os 2 baixos da planilha XLSX** (Opus 5.5 alto), um commit por achado: (1) mídia de mensagem só busca `/api/files/` da própria sessão do WAHA, e a rota de mídia serve com `nosniff` + `CSP: sandbox` (`pathDeArquivoDoWaha`, `lib/messaging/media/waha-source.ts`); (2) atualização do sistema exige escopo `full` e a verificação em duas etapas (`lib/auth/escrita-de-plataforma.ts`); (3) o `agent.sh` só instala a release publicada que ele consultou ou volta para a versão de onde veio (`recusa_do_alvo_pedido`/`origem_ler` em `hostgator-setup-kit/_common.sh`, arquivo `.update-de-onde-vim`; prova `tests/shell/agente-so-instala-versao-publicada.test.sh`); (4) `appointment.*` só de agente+ e só do que aconteceu (migration **0554**); (5) convidado não manda em conversa privada (migration **0555**, `p_is_private` em `lib/inbox/controle-da-conversa.ts`); (6) a IA só muda o setor da conversa do próprio atendimento (`exigirConversaDoTurno`, `lib/mcp/tools/governance.ts`); (7, 17, 18) leitura de `.xlsx` linear, com teto de 48 MiB na soma descompactada e na largura das linhas, na prospecção e no import B2B (`lib/planilha/xml-linear.ts`); (8) e-mail com mais de 254 caracteres recusado antes da regex na importação de contatos. Fragmento: `.changes/auditoria-de-18-de-novembro.md`.
- **Os 9 baixos da auditoria de 18/11 consertados** (Sonnet 5.5 médio), um commit por achado: (15) CSV de contatos e de auditoria neutralizam fórmula (`pareceFormula`, `lib/exportacao/csv.ts`); (9 e 19) migration **0556** — trava `fn_contato_colunas_de_controle` cobre `is_personal`/`ai_opt_out` e o histórico de aviso de agendamento é só do admin; (16) `workers/media-persist-worker.ts` grava só se a mensagem ainda estiver como leu; (12) `recusaRegistrada` na automação e na campanha; (14) `@lid` só ligado à ficha (`chatSegueNaFicha`, `session-reconciler`); (13) `lib/contacts/visao-das-conversas-da-ficha.ts`; (10) veto a quem não é pessoa em `sendMessageHandler`, `checarGuardasDeContato`, chatbot (`lib/chatbot/executar.ts`) e campanha (`contato_sempre_humano`); (11) migration **0557** (gatilho que soma as marcas ao juntar fichas) e `lib/contacts/marca-exige-gerente.ts` nas rotas de apagar ficha, remover telefone e trocar o telefone.
- **Auditoria de segurança de planos, lojas e anúncios, 21/11 (consertos até 29/11)** — guia `security-audit`, perfil `standard`, Opus 5.5. Escopo: planos e cobrança, integrações de lojas (Shopify, Yampi, WooCommerce, CartPanda, Wix, Nuvemshop, Kiwify, Cakto, Hotmart), recuperação pelo follow-up e anúncios (Meta, Google, TikTok, Pinterest, Taboola), mais o checkout da página de vendas. Resultado: 24 registros — **9 confirmados e já consertados** (5 médios, 4 baixos), **10 que dependem de teste no Asaas Sandbox ou na instalação real** e **5 descartados**. Cobertura declarada INCOMPLETA em 21/11; fechada em 01/12 (ver abaixo). Relatório em português: [`docs/audits/2026-11-21-auditoria-planos-lojas-anuncios.md`](../audits/2026-11-21-auditoria-planos-lojas-anuncios.md); registros completos em `docs/audits/2026-11-21-auditoria-planos-lojas-anuncios-registros/`.
- **Consertos da auditoria de 21/11** (Opus 5.5 alto, com duas rodadas de revisão independente dos próprios consertos): (1) captação — segredo ilegível vira 503 e é registrado, em vez de aceitar sem conferir (`webhook.inbound_secret_unavailable`); (2) o plano é decidido pelo que o aviso é: `?plataforma=cartpanda` sozinho não vale como loja, e lojas seguem em todos os planos; (3) o aviso de venda só alcança o negócio da própria fonte (`herdarNegociosDaFonteApagada` em `lib/nuvemshop/captacao.ts` quando a Nuvemshop recria a fonte); (4) negócio ganho não reabre por carrinho abandonado (`EVENTOS_DE_POS_VENDA`, `lib/webhooks/negocio-da-venda.ts`); (5) Nuvemshop confere a assinatura antes de procurar a loja; (6) troca de plano com trava de 90 s (`troca_em_curso_ate`, migration **0568**) e desfazer rebaixamento recusado depois que a renovação foi paga (`renovacaoPagaDesde`, `troca_ja_paga`); (7) IP e navegador do clique do Pinterest saem na anonimização e entram no export de dados (migration **0569**); (8) `emit_event` recusa eventos que só o servidor emite e exige agente ou superior para os de fato (migration **0570**). Fragmentos em `.changes/` (`captacao-mais-segura-auditoria-21-11`, `nuvemshop-assinatura-antes-da-loja`, `venda-nao-reabre-negocio-ganho`, `troca-de-plano-sem-corrida`, `eventos-de-negocio-e-ip-do-clique`). Prova: suíte unitária completa verde (2.125 arquivos, 22.105 testes), e os invariantes de banco dos arquivos tocados verdes.
- **Reforços da auditoria de 21/11, 30/11** (Opus 5.5 alto): (1) o IP e o navegador do clique que nunca virou contato saem depois de 90 dias — `fn_expurgar_cliente_de_cliques_sem_contato` (migration **0571**, piso de 30 dias no corpo), chamada pelo cron `data-retention`; (2) `emit_event` recusa da sessão o segundo `lead.stage_changed` da mesma entrada na etapa (`business_event_replayed`, migration **0572**), e a rota de arrasto não emite mais o aviso quando o card só muda de posição na mesma coluna; (3) os consumidores de `lead.stage_changed` — conversão de etapa do Google, follow-up de etapa (entrada e saída), aviso na Central e regras de automação — conferem a etapa gravada antes de agir (`lib/leads/etapa-confere.ts`: vale o negócio estar na etapa ou ter mudado de etapa depois do aviso). Fragmento: `.changes/reforcos-da-auditoria-21-11.md`. Fora do reforço, por ser contrato: o `call_webhook` continua mandando o payload do evento inteiro. Revisão independente dos reforços: a 0573 tira da sessão a escrita de `crm_leads.stage_changed_at` (sem isso a regra da 0572 era contornável), a conferência tem folga de 30 s para a corrida entre duas mãos, e o motor de automação não roda regra de etapa sem ler o negócio.
- **Três itens "a validar" da auditoria de 21/11 confirmados no banco e corrigidos, 30/11** (Opus 5.5 alto; sonda com os passos de `NEEDS-VALIDATION.md`): V6 — leitor lia o endereço secreto da Captação → policy de leitura de `webhook_sources` exige gerente (migration **0574**) e a tool MCP `crm_list_webhook_sources` não devolve `path_token` abaixo de gerente; V9 — admin do Essencial ligava "permissões avançadas" direto pelo banco → gatilho `trg_permissoes_avancadas_pelo_plano` (migration **0575**); V10 — mover vínculo/funil/chatbot/agente/número de outra empresa furava a cota → `trg_linha_nao_muda_de_empresa` (migration **0576**). Prova: `tests/invariants/itens-validados-auditoria-21-11.test.ts`. Fragmento: `.changes/itens-validados-auditoria-21-11.md`.

- **Cobertura da auditoria de 21/11 fechada, 01/12** (Opus 5.5 alto): a unidade adiada foi auditada e a cobertura do escopo planejado ficou COMPLETA. Achado novo **A10** (médio, consertado na página de vendas, repositório `andrewsmorais/Qwen`): as rotas anônimas do checkout (`/api/asaas/create-payment` e `tokenize-card`) liam o corpo inteiro sem teto — agora param em 64 KB (`src/lib/corpo-limitado.ts`) e os textos têm tamanho máximo. Mais um item para conferir (**V11**). Registros em `docs/audits/2026-11-21-auditoria-planos-lojas-anuncios-registros/`.
- **GitHub Actions ligado no fork e CI do PR #3 consertado, 01/12** (Opus 5.5 médio). A primeira rodada achou defeitos reais desta branch e do fork que nenhum teste local via: (1) o **agendador morria no boot** em toda VPS atualizada — uma aspa num comentário dentro do `CRONS="…"` de `docker/scheduler/entrypoint.sh` fechava a string; agora `tests/unit/agendador-sobe-de-verdade.test.ts` EXECUTA o script; (2) função da 0576 depois da varredura anon e policy duplicada no `baseline.sql`; (3) sonda da imagem do worker sem `pnpm`; (4) memória do typecheck no CI. Os testes de tela (29 falhas) mediam o DeskcommCRM original; ajustados ao ChatAI Online (login de super-admin nos testes de IA, tema, fonte Manrope, "Conversas", "E-mail", ícone maskable, filtro de várias etiquetas). Defeitos de tela achados por eles e corrigidos: grupo E-mail sumia de `/admin/configuracao` (e o atalho para `/admin/email`); diálogo de resposta rápida sem rolagem; cinza do texto com contraste baixo (`#64748b` → `#5e6b80`); "Online" do logo traduzido em espanhol (`translate="no"`); logo enviado ignorado na barra quando o nome continuava "ChatAI Online"; busca da Inbox cobrindo "Não lidos"; leitor e suporte somente-leitura levavam 403 ao abrir conversa (GET de setores, settings/conversas e settings/variaveis agora `viewer+`); menu lateral com itens de 30 px (decisão do dono: caber em 900 px sem rolar). Fragmentos: `.changes/agendador-voltou-a-subir.md`, `.changes/telas-corrigidas-pelos-testes.md`. A `main` do fork não tem proteção de branch: vermelho no PR não impede o merge.
- **PR #3 juntado na `main` do fork, 02/12** (merge `7589389f3`, Sonnet 5.5 baixo). As imagens foram publicadas no GHCR (`Publicar imagem Docker` verde). Na `main` ficaram dois vermelhos que o PR não mostrava: (1) `release:acervo-cabe` — os 171 fragmentos de `.changes/` dão uma seção de CHANGELOG de ~166 kB contra o teto de 30 kB da tela da VPS; esse passo só roda fora de PR e foi feito para ficar vermelho até alguém cortar uma release (ver seção 5); (2) `encerramento-atendimento.spec.ts` esperou 5 s pelo "Histórico encerrado" com a memória do contato ainda carregando — teto passado para 15 s, igual ao da mesma leitura em espanhol (Opus 5.5 médio).
- **Subida da v2.0.0 na VPS existente da Hostinger (srv2002018), 02/12** (Sonnet 5.5 médio, guiado pelo terminal). A VPS já rodava o produto original com imagens upstream (`melgarafael`) e um `Caddyfile` editado à mão que também servia a página de vendas. O que aconteceu: (1) conexão do banco pelo **Session pooler** (a VPS é IPv4) e senha do banco trocada; (2) `.env` completado (Resend, OpenAI, Asaas, `SUPABASE_DB_URL`, `INTERNAL_SECRET`); (3) o `update.sh` aplicou banco e imagens, mas **parou com um alarme falso** de 8 regras `honorarios_*` — a conferência lia as regras escritas dentro do corpo de `fn_honorarios_provisionar()` como se fossem do banco; conserto no **PR #12** (`hostgator-setup-kit/update.sh` + 4 casos em `tests/unit/atualizacao-confere-regras-de-isolamento.test.ts`; `.changes/atualizacao-nao-acusa-regra-de-modulo-nao-instalado.md`); na hora, a v2.0.0 foi refeita com uma cópia do `update.sh` corrigido (`--to v2.0.0 --force`); (4) saúde ficou `unhealthy` por `WAHA_API_KEY_SHA512` que não era o SHA-512 da chave — refeito o par; faltava `IMPERSONATE_COOKIE_SECRET` — gerado; (5) o `Caddyfile` voltou ao da v2.0.0 e o bloco da página de vendas foi recolocado (uma duplicata derrubou os dois domínios por alguns minutos: `ambiguous site definition`); (6) a página de vendas (`/root/chatai-landing`, `pm2` `chatai-landing`, porta 3001) lia a chave da Asaas como `::` porque o `$` não estava escapado no `.env.local` — corrigido com `\$` (a chave é a mesma). Resultado: `https://crm.chataionline.io` 307, saúde `healthy`, `https://chataionline.io` 200. Lições em `subida-na-vps.md` ("Armadilhas"). Telemetria de erros da comunidade (Sentry) fica ligada se `SENTRY_DSN` estiver vazio.

## 5. O que falta / pendências conhecidas

- **Versões do fork (03/12): `v2.0.0` publicada; `v2.0.1` em corte (PR #13).** O `update.sh` instala a última release estável do GitHub do fork. O corte **funciona sem o GitHub App**: um PR de uma branch `release/X.Y.Z` do próprio fork, que apaga os fragmentos de `.changes/` e escreve o CHANGELOG (`pnpm release:cortar`), faz o job `cortar-tag` criar a tag, a release e pedir a publicação das três imagens. Passo a passo: `pnpm release:conferir` (simula) → `pnpm release:cortar` → branch `release/X.Y.Z` → PR → CI verde → merge. Não há branch protection no fork: o merge é liberado mesmo com teste vermelho, então conferir os cinco checks à mão (`verify`, `invariants`, `build-and-size`, `e2e`, `imagens-ok`) antes de juntar.
- **Fragilidade dos testes de shell com número de PR fixo.** `tests/shell/colisao-de-migration.test.sh` usa os números 5, 7, 8, 9 e 11 como se fossem PRs falsos; um PR real do fork com um desses números reprova o `verify`. O PR #11 foi descartado por isso (o conserto saiu no #12). Próximo número livre depois do #13: o #14. Consertar o teste para usar números que nunca existam é pendência pequena.
- **Pendência de marca no README:** o `README.md` ainda fala do DeskcommCRM original; trocar para o ChatAI Online quando houver tempo.
- **Chaves expostas em prints (02/12): decisão do dono de NÃO trocar** (OpenAI, Resend, Asaas produção, segredos do `.env`). Ele assumiu o risco por escrito. Ficam as cópias `/root/antes-da-v2` e `.env*.antes-*` na VPS, com valores antigos: apagar quando ele quiser.

- **Auditoria de 21/11 — para o dono testar:** 7 dos 10 itens de `docs/audits/2026-11-21-auditoria-planos-lojas-anuncios-registros/NEEDS-VALIDATION.md` (V1 a V5, V7 e V8: Asaas **Sandbox**, `.env` da página de vendas e uma instalação de teste). V6, V9 e V10 foram confirmados no banco e corrigidos em 30/11 (seção 4).
- **Auditoria de 21/11 — para o dono testar também o V11** (ver `NEEDS-VALIDATION.md`). A cobertura foi fechada em 01/12 (seção 4).
- **Chave de IA dos agentes:** no ChatAI Online os agentes dos clientes usam só a chave do `.env` da VPS (`OPENAI_API_KEY`); chave cadastrada pela tela não serve aos clientes, apesar de o instalador dizer que dá para cadastrar depois. Decisão do dono em 01/12: manter só o `.env`. Reserva para quando a OpenAI cair: possível, ainda não feita.

- **Conferir na VPS de teste** os 2 pontos "Conferir" da auditoria de 18/11 (push depois de sair; DNS na busca do site do prospecto) e auditar o ponto adiado (conferência "tem WhatsApp?" da prospecção). Os 9 achados baixos (9 a 16 e 19) já foram consertados, ver a linha logo acima.
- **Nunca foi testado pela tela, numa instalação limpa, depois das duas auditorias:** criar conta →
  escolher plano → conectar WhatsApp → primeiro lead → IA e chatbot respondendo. Prioridade 1.
- Conferir os 3 planos pela tela (limite aparece e barra).
- Pagamento no Asaas Sandbox de ponta a ponta pela tela (pago, atrasado → suspende, troca de plano)
  e o cartão atrás do proxy da VPS.
- O último commit de segurança (`57e7229`) não teve verificador independente.
- Chatbot: carrossel e cupom bloqueados por decisão; ver a comparação com a Umbler para o resto.
- Comparação com a Umbler Talk: ver [`comparacao-umbler-talk.md`](comparacao-umbler-talk.md) —
  faltando (seção 9 de lá): nada da lista — o webchat entrou em 14/11. Agendar mensagem, Fechar com despedida/chatbot, assinatura, Pedir para digitar com várias respostas e opções dos blocos já foram feitos.
- Respostas rápidas: o teste de "foto não sai duas vezes" foi feito em 15/11 e achou o defeito, já corrigido.
- Correções de defeitos do produto original (grupo 4): segurança, lote 1 (39) e lote 2 (10) já entraram. Faltam as que precisam ser refeitas à mão, listadas por área em `docs/chataionline/grupo-4-pendentes.md` (504 com todos os arquivos aqui + 540 parciais; 245 não se aplicam).
  Ficou para depois (segurança, no banco): `fn_is_platform_admin()` não exige o código na LEITURA pela REST (a escrita já exige, pela 0500). No produto original isso é a 0757 (`fn_is_platform_admin_full`); trazer pede mexer também no `proxy.ts`, que usa a mesma função para mandar ao `/admin`.
- Novidades do produto original (grupos 1 a 3: conversas, agentes, chatbot, follow-up, radar, painel, ligações): todas trazidas até 15/11. Ficou de fora, por decisão, a análise do histórico por IA.

## 6. Dia de subir para a VPS (checklist)

> Guia passo a passo para o dono, com os comandos prontos e a tabela do `.env`: [`subida-na-vps.md`](subida-na-vps.md) (02/12, versão v2.0.0). A lista abaixo é a versão curta.

Banco: o `update.sh` aplica o `baseline.sql` (migrations até a **0576**). A página de vendas nova
(Qwen, ramo `chataionline/escala-no-checkout`) só sobe DEPOIS do `update.sh`: ela grava colunas da 0562. Depois de atualizar, a rotina `contact-names` começa a preencher o nome da agenda do celular aos poucos (5 contatos a cada 10 min); ela só funciona se o número tiver a opção de guardar o histórico ligada no WhatsApp.

No `.env` da instalação (achar a pasta com `docker compose ls`):
- `EXIGIR_ASSINATURA=true` (sem ela, plano vencido e recurso fora do plano não são barrados)
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL=suporte@chataionline.io`, `SUPPORT_EMAIL`, `SUPPORT_WHATSAPP`
- trocar o `INTERNAL_SECRET` (apareceu num print) — troque ANTES de gerar códigos de recuperação: trocar depois invalida os códigos já emitidos
- quem já tinha verificação em duas etapas: gerar códigos de recuperação novos em Configurações › Segurança (a migration 0527 apaga os antigos, que nunca funcionaram)
- marca: `APP_NAME` etc.
- `SENTRY_DSN` (se quiser receber erros)
- `WAHA_WEBHOOK_REQUIRE_SIGNATURE`
- `VOIP_TRUNK_COMPARTILHADO=ligado` **só** se várias empresas usam o tronco SIP do servidor
- telefonia: copiar de novo o bloco do tronco SIP; liberar a porta 5060/udp
- colar a chave Anthropic do chat de ajuda em Admin › Instalação › Ajuda e suporte
- Atualização pela tela: desde a auditoria de 18/11 o agente só instala a versão publicada e só volta para a versão de onde veio. Na primeira volta depois desta atualização ele descobre a origem pelo histórico do git; se o histórico não mostrar de onde veio, a volta pela tela é recusada com uma mensagem que ensina o comando do terminal (`bash hostgator-setup-kit/update.sh --to <versão> --force`).
- Todo `up -d` na Hostinger leva os dois arquivos de compose (ver `CLAUDE.md`, "Deploy em produção").
  Depois, o domínio tem de responder 307, não 404.

## 7. Como trabalhar sem estragar

- Nunca colar chave ou segredo no chat; nunca pedir para imprimir o `.env`.
- Não adivinhar fatos (endereço, configuração): conferir no código ou perguntar.
- Mudança de banco = migration + apêndice no `baseline.sql` + linha no `MANIFEST.md` (ver `CLAUDE.md`).
- Testes: `pnpm test:unit` (inteiro, sem caminho) e `pnpm test:db`. Desde 18/11 (commit 2e656d9bf) os dois
  ficam verdes por inteiro: as 4 falhas antigas do `test:db` foram consertadas. As de `event-log-drain` e
  `relogio-do-silencio` só apareciam porque o Postgres local rodava fora do fuso UTC.
- Ao terminar uma tarefa: acrescentar uma linha na seção 4 (e tirar da seção 5 o que foi resolvido).

## 03/12 — Telas de IA só do dono

`Credenciais`, `Provedores` e `Uso e orçamento` (chave, modelo, gasto) agora só abrem para o dono da plataforma (`soPlataforma` em `lib/navigation/catalogo.ts` + `podeEditarConfigTecnica` nas páginas). Antes um gerente de cliente as via. Teste: `tests/unit/chataionline-decisoes-do-dono.test.ts`. Criados `DECISOES-DO-DONO.md` e `RAIZ-DO-DESIGN.md`.
Mesmo dia: o aviso de orçamento de IA na Central perdeu o link para quem não é dono; e duas provas
pela tela entraram no CI (parte 6, fotos no artefato `evidencia-pela-tela`):
`tests/e2e/planos-pela-tela.spec.ts` (sobe um segundo servidor com `EXIGIR_ASSINATURA=true` e
prova Essencial, subir para Impulso, vencido bloqueando, cota de agentes e o agente sem chave para
o cliente) e `tests/e2e/telas-novas-pela-tela.spec.ts` (contatos em lote, Por etiqueta, equipe na
agenda, Atualizar o card, uma vez por contato). **Descoberta:** o dono da plataforma é isento de
cobrança, cota e trava técnica — testar com a conta dele parece "nada mudou" (ver
`DECISOES-DO-DONO.md`). Sobre o "corte por atendimento"
(`token_budget` 50 mil / `cost_budget_cents` 50): **só vale no motor antigo** (`lib/ai/runtime/agent.ts`,
agentes `rag_bot`). O agente que o cliente cria pela tela é `mcp_agent` e roda no `lib/agent-engine`,
que NÃO lê esses dois campos — o único teto ali é `max_steps` (10 passos por resposta). Não há limite
de mensagens nem de conversas. Nada a decidir.

## 03/12 — Conferência no código de todas as funções e auditorias da planilha

Cada linha das abas "O que o sistema faz" e "Auditorias" ganhou uma coluna "Conferido no código em
03/12". Resultado: todas as 70 funções existem na 2.0.2, e todos os consertos das auditorias de 18,
19 e 21/11 estão nela (commit por achado; atualizações 0562–0576 também no baseline). Exceção: ler o
painel do dono ainda não exige o código de duas etapas (adiado). Achados novos na página de vendas
(`andrewsmorais/Qwen`, ramo `escala-no-checkout`):
- **Proxy:** `src/lib/asaas/origem-cartao.ts` supõe o Traefik, mas na VPS do dono a frente é o
  **Caddy**, que NÃO regrava `X-Real-Ip`. Antes de `ORIGEM_CARTAO_CABECALHO=x-real-ip`, o bloco da
  página no `Caddyfile` precisa de `header_up X-Real-IP {remote_host}`; sem isso o cabeçalho é forjável.
- **V3 confirmado:** `findOrCreateCustomer` reaproveita o cliente do Asaas pelo CPF/CNPJ.
- **V4 confirmado:** o teste grátis confere só o documento, não o cartão (decisão do dono).
- **V5 confirmado:** o checkout cria a conta com `email_confirm: true` (decisão do dono).

## 03/12 — Checkout: cliente do Asaas, Caddy, um cartão um teste e e-mail confirmado (Opus 5.5 alto)

- **Página de vendas** (`andrewsmorais/Qwen`, ramo `chataionline/escala-no-checkout`, commits
  `ab60d0a` e `368a8f2`): o cliente do Asaas passa a ser achado ou criado pelo **id da organização**
  (`externalReference`), nunca pelo CPF/CNPJ; o cartão é salvo dentro de `create-payment`, no mesmo
  cliente que recebe a assinatura (o Asaas não aceita token de outro cliente), e a rota anônima
  `tokenize-card` saiu. Um cartão recusado não deixa mais a organização presa por 10 minutos.
  Guia de publicação com o Caddy em `docs/publicar-na-vps.md` da página (`header_up X-Real-IP
  {remote_host}` antes de `ORIGEM_CARTAO_CABECALHO=x-real-ip`).
- **Um cartão, um teste** (decisão do dono): impressão HMAC do cartão em `cartoes_que_usaram_teste`
  (migration **0577**); cartão repetido paga a 1ª mensalidade na hora. Termos 2.4 atualizados.
- **E-mail confirmado** (decisão do dono): conta do checkout nasce com
  `app_metadata.email_a_confirmar`; `proxy.ts` leva toda tela para `/confirmar-email` e
  `requireRole` devolve 403 `email_nao_confirmado`; o link é `/auth/confirmar-email?t=…` (HMAC do
  `INTERNAL_SECRET`, 48 h, amarrado ao e-mail atual). **Precisa do e-mail da VPS ligado.**
- Ordem na VPS: atualizar o CRM (versão com a 0577) **antes** da página de vendas.
- Testes: `tests/unit/confirmar-email.test.ts`, `tests/invariants/cartao-que-usou-o-teste.test.ts`,
  `tests/checkout*.test.ts` e `tests/cartao.test.ts` da página. Fragmento:
  `.changes/email-confirmado-e-um-cartao-um-teste.md`. **Ainda sem prova pela tela** da tela
  "Confirme seu e-mail" (precisa do e-mail ligado; fazer com a conta de cliente na VPS).

## 09/12 — Campanhas só com o extra (Opus 5.5 alto)

- A prospecção já exigia o extra `prospeccao` (rotas e worker); as campanhas, não — ligar o módulo
  `disparo_em_massa` as dava a todos. Agora as 15 autenticações das rotas `campaign*`, a rodada do
  `campaign-worker`, os layouts de `/app/campaigns` e `/app/prospecting` e o menu conferem o extra.
  O nome do extra virou "Prospecção e campanhas (disparo em massa)". Decisão registrada em
  `DECISOES-DO-DONO.md`. Teste: `tests/unit/campanhas-so-com-o-extra.test.ts` (16 casos).
- **Para o dono usar:** painel › Gerenciar organizações › a própria empresa › Plano sob medida
  (sem Asaas, data longe) › marcar o extra › Sistema › ligar "Campanhas e prospecção".

## 09/12 — Subida da 2.1.0 na VPS e a trava da atualização (Opus 5.5 alto)

- **VPS no ar:** CRM **2.1.0** (`healthy`, 201 regras de isolamento conferidas) e página de vendas
  no ramo `chataionline/escala-no-checkout` (commit `faa9786`), com `ORIGEM_CARTAO_CABECALHO=x-real-ip`
  e a porta 3001 fechada: o pm2 roda `next start -H 172.16.2.1 -p 3001` (só o Caddy alcança).
  Comandos e motivo em `docs/publicar-na-vps.md` da página.
- **O que deu errado na subida, e por quê:** o `update.sh` rodado à mão não segurava `.update.lock`.
  Com o CRM parado aplicando o banco, o `agent.sh` do cron viu a vigília armada e o app sem
  responder e disparou `update.sh --to v2.0.0 --force` junto. As duas aplicaram o baseline ao mesmo
  tempo e a conferência acusou `tenant_isolation_ai_purpose_bindings_write` "ausente" (mais o alarme
  falso dos honorários, do `update.sh` antigo). Saída usada: desligar o agente no cron, esperar a
  volta terminar, `git checkout v2.1.0` e `flock -n .update.lock bash hostgator-setup-kit/update.sh
  --to v2.1.0 --force`.
- **Conserto no kit** (branch `fix/atualizacao-segura-a-trava`): `segurar_trava_da_atualizacao`
  (`_common.sh`) no começo do `update.sh`, antes de qualquer efeito; o `agent.sh` exporta
  `DESKCOMM_TRAVA_HERDADA=1` para o filho usar o descritor 9 herdado (sem isso o botão da tela
  travaria esperando pelo próprio agente). Teste: `tests/shell/uma-atualizacao-por-vez.test.sh`,
  com as duas sabotagens provadas. Fragmento `.changes/atualizacao-uma-por-vez.md` (patch).
- **Página de vendas:** o `package-lock.json` estava sem o `vitest` e o `npm ci` da VPS quebrava
  (`reading 'edgesOut'`). Lock regenerado com `legacy-peer-deps` + `.npmrc` (commit `b45561a`).
- **Fila combinada com o dono (nesta ordem):** compra de teste pela página (Sonnet médio); agente
  de vendas no número comercial, pela tela (Sonnet médio); plano exclusivo por empresa no painel
  do dono (Opus alto; a rota `POST /api/v1/admin/tenants/[id]/plano` já existe, conferir a tela);
  prospecção só para a empresa do dono + as ~71 melhorias do original desde 17/11 (Opus alto);
  link que abre o checkout já no plano (`?plano=`, Sonnet médio); excluir agente e chatbot
  ("suporte rascunho" sem botão de excluir — esperando a foto do dono); design novo por último.

## 09/12 — Plano sob medida com cobrança mensal no Asaas (Opus 5.5 alto)

- Pedido do dono: montar um plano para uma empresa ("4 agentes, 2 chatbots…") e cobrar o valor
  combinado todo mês. A tela (`components/admin/tenants/PlanoDoTenant.tsx`) e a rota
  (`POST /api/v1/admin/tenants/[id]/plano`) já existiam como "Ativar o Escala (proposta)", só para
  cima do pacote e sem cobrança.
- Migration **0579**: `fn_limite_do_plano` aceita a proposta de 1 a 1000 (abaixo do pacote também);
  `limitesEfetivos` e `escalaComProposta` com a mesma régua.
- Com "Cobrar todo mês pelo Asaas": cliente do Asaas pela organização (`externalReference`; CPF/CNPJ
  só se ainda não existe), recorrência MENSAL `billingType: UNDEFINED`, linha ligada ao
  `asaas_subscription_id` novo (o aviso de pagamento da página de vendas estende o período), acesso
  até o 1º vencimento + 5 dias, link da 1ª fatura na tela. A recorrência nova nasce antes de a antiga
  sair; qualquer falha desfaz a nova.
- Provas: `tests/unit/plano-sob-medida.test.ts` (8 casos; sabotar o desfazer reprova) e o caso novo em
  `tests/invariants/limites-do-plano-no-banco.test.ts` (12 casos, baseline install + update, Postgres
  16 local). **Não medido:** chamada real ao Asaas (sandbox) e prova pela tela.

## 09/12 — Métricas de clientes do painel do dono (Opus 5.5 alto)

- Pedido do dono: quantas empresas em teste, pagando, atrasadas, canceladas, reembolsadas, por
  plano, gasto de IA, e o contato (e-mail, telefone) para remarketing, com filtros.
- Migration **0578** `fn_admin_metricas_clientes(desde, até, plano, situação)` (só `service_role`).
  Situação pela régua de `lib/billing.ts`; reembolso = `reembolso.confirmado` no `event_log`
  (o webhook da página de vendas emite); telefone = `auth.users.raw_user_meta_data.phone` do checkout.
- Tela: aba **Clientes** (primeira) em `/admin/metricas`; planilha em
  `GET /api/v1/admin/metricas/clientes` (CSV com BOM e `;`, proteção contra fórmula, auditoria
  `platform_admin.clientes_exportados` sem os contatos).
- Provas: `tests/invariants/metricas-de-clientes-do-dono.test.ts` (6 casos, baseline install +
  update num Postgres 16 local — o Docker Hub é bloqueado nesta máquina, então o `pnpm test:db` rodou
  com um dublê do `docker` apontando para o Postgres local) e
  `tests/unit/metricas-clientes-planilha.test.ts` (5 casos). Ainda sem prova pela tela.
- **Quem está usando** (`fn_admin_usuarios_ativos`, na mesma 0578): sessão do Supabase Auth renovada na
  última hora / 24 h / 7 dias (`auth.sessions.refreshed_at`/`updated_at`, lidas por SQL dinâmico —
  sem elas, nulo). Cartões "Usando agora", "Usaram hoje" e "Usaram nos últimos 7 dias" na aba Clientes.

## 09/12 — Excluir chatbot pela tela (Opus 5.5 alto)

- A rota `DELETE /api/v1/chatbot-flows/[id]` existia, mas a lista de chatbots não tinha botão
  (relato do dono). Agora o cartão tem menu ⋯ › Excluir, com confirmação. Fluxo **ligado** é
  recusado (409 `state_conflict`) na rota e na tela, porque apagar leva em cascata as sessões em
  andamento. Teste `tests/unit/chatbot-excluir.test.ts` (sabotagem da guarda reprova).
- Agentes não precisam disso: o menu ⋯ do cartão já tem **Arquivar** (o agente padrão da
  organização não pode ser arquivado).
- Ainda sem prova pela tela num banco fresco: conferir na VPS depois da próxima versão.

## 09/12 — Grupos de contatos (Opus 5.5 alto)

- Pedido do dono: criar grupos, juntar grupos, excluir grupo e campanha para vários grupos.
- O grupo é a **etiqueta** do contato: a campanha para vários grupos é o filtro "com alguma
  etiqueta" que já existia (até 10). Migration **0580**: `fn_grupos_de_contatos`,
  `fn_juntar_grupos`, `fn_excluir_grupo`, `fn_adicionar_ao_grupo` (SECURITY INVOKER, RLS de quem
  chama + `organization_id` explícito).
- Tela `/app/campaigns/grupos` (no hub do CRM, `minRole: manager`, módulo + extra como as
  campanhas); rota `/api/v1/campaign-groups`; a importação de contatos aceita `grupo` e põe nele
  também quem já existia; `/app/campaigns/new?grupos=a,b` já nasce com o público.
- Provas: invariante `grupos-de-contatos.test.ts` (5, install + update), rota (4), importação (2 novos).

## 09/12 — Campanha com arquivo (foto, vídeo, áudio), atraso sorteado e pausa (Opus 5.5 alto)

- Pedido do dono (print "Configurações de atraso": 17–35 s antes de cada mensagem; 120–140 s
  depois de cada 10). Migration **0581**: `campaigns.intervalo_max_segundos`, `pausa_a_cada`,
  `pausa_min_segundos`, `pausa_max_segundos`, com CHECKs `campaigns_intervalo_max_check` e
  `campaigns_pausa_check` (a pausa exige os três campos — achado no teste: sem `is not null`
  explícito o CHECK deixava passar campo vazio).
- Regra pura em `lib/campanhas/ritmo.ts` (`sorteioEstavel`, `esperaExigida`): o sorteio usa o
  horário do último envio como semente, então a mesma rodada sempre calcula a mesma espera.
  Validação em `ritmoCoerente` (`lib/campanhas/schemas.ts`), usada no POST e no PATCH.
- Telas: Nova campanha (bloco "Atraso entre mensagens") e o ritmo na página da campanha.
- Testes: `lib/campanhas/ritmo-atraso.test.ts`, `tests/invariants/atraso-da-campanha.test.ts`.
  Fragmento `.changes/atraso-sorteado-da-campanha.md`. Ainda sem prova pela tela.
- **Arquivo da campanha** (migration **0582**, `campaigns.midia jsonb` + CHECK `campaigns_midia_check`
  com `coalesce`, pelo mesmo motivo do NULL). Rota `POST/DELETE /api/v1/campaigns/:id/midia`
  (rascunho ou pausada; tipo pelos bytes em `lib/campanhas/midia.ts`; caminho
  `<org>/campanhas/<campanha>/<uuid>.<ext>` no bucket `whatsapp-media`). Na rodada: foto/vídeo =
  uma bolha com legenda (texto até 1024); áudio = texto e depois o áudio (`planoDeEnvio`). A URL é
  assinada a cada envio (mesmo caminho da mídia da prospecção). Arquivo sumido → campanha pausa
  com `failure_code = midia_indisponivel`. Tela: bloco "Arquivo junto da mensagem" na página da
  campanha. Testes: `lib/campanhas/midia.test.ts`, `lib/campanhas/arquivo-na-rodada.test.ts`.
- **Horário por dia da semana** (migration **0583**, `campaigns.janela_por_dia jsonb`, chave "0"
  domingo … "6" sábado; `{inicio, fim}` ou `null` = não envia; sem chave = janela geral). Regra em
  `podeMandarAgora` (`lib/campanhas/ritmo.ts`), dia calculado no fuso do número
  (`diaDaSemanaNoFuso`). Tela: `components/campanhas/HorarioPorDia.tsx`, nas telas de criar e de
  editar o ritmo (muda até com a campanha rodando, como o resto do ritmo).

## 09/12 — Agente mais didático: jeito de falar e quando mandar o link (Opus 5.5 alto)

- Pedido do dono (inspirado na Umbler Talk): quadro de **tom** (Amigável, Direto, Persuasivo, Formal, com
  frase de exemplo), **emojis**, **tamanho** e **link + momento de mandar** (só se pedir / interesse /
  junto com o preço / depois das dúvidas). Componente `app/app/ai/agents/[id]/_components/JeitoDeConversar.tsx`,
  regra pura em `lib/ai/agents/jeito-de-conversar.ts`.
- **Sem coluna nova:** o quadro escreve um trecho nas instruções, entre `### Jeito de conversar (preenchido
  pelo painel)` e `### Fim do jeito de conversar`, com uma linha `Escolhas: tom=…` que permite ler de volta.
  Reaplicar troca só o trecho. A pessoa vê o que a IA lê. Link só `http(s)` sem espaços.
- Objetivo do agente virou cartões com o que cada um faz (`OBJETIVOS_DO_AGENTE.descricao`).
- Testes: `lib/ai/agents/jeito-de-conversar.test.ts`, `tests/unit/jeito-de-conversar-na-tela.test.tsx`.

## 09/12 — Design novo (Opus 5.5 alto)

- Referência: foto do painel "Finexy" mandada pelo dono, com o laranja trocado por `#432dd7`, mais tema
  escuro. Prévia aprovada no canvas "Design novo do CRM". Regra do dono: **só visual**, nenhuma função
  entra ou sai.
- **Segunda volta (noite de 09/12):** o dono viu a versão no ar e pediu o sistema "igualzinho à prévia",
  claro e escuro. Entraram: a **coluna de ícones** (`TrilhoDoMenu.tsx`, seções + sol/lua + sair), as
  **pílulas das telas da seção** no topo (`PaginasDaSecao.tsx`, substituiu o `SecoesDoTopo.tsx`), a marca
  numa pílula (`MarcaDoMenu.tsx`, a lógica da marca saiu do `Sidebar.tsx`) e a **tela Início**
  (`/app/inicio`, só leitura, números reais do mês — `lib/inicio/`). Ao entrar (login, aceite de convite, `/app`) o
  sistema abre na **Início** — decisão do dono, 19:43 de 09/12 (`homeDaInterface` prefere `/app/inicio`;
  menu sem a Início cai em Conversas). Redirecionamentos explícitos para `/app/inbox` (fim do onboarding,
  troca de empresa, suporte) ficaram como estavam.
  O "AI" do logo trocou o roxo antigo `#6D28D9` pelo `text-accent`. Testes de tela ajustados ao menu novo
  com `tests/e2e/helpers/menu.ts` (`abrirSecao`, `irPeloMenu`, `paginaNoTopo` — o nome da pílula começa
  pelo nome da tela, mas traz junto contador e ponto de saúde).
- **Terceira volta (CI do PR #29):** no celular (390px) a barra de cima estourava a largura: a pílula da
  marca some abaixo de `md`, e **idioma e tema descem para o pé da gaveta** (`MobileSidebar`,
  `SeletorDeTema.tsx` deitado); o `ThemeToggle` fica montado e escondido só para guardar o Ctrl+Shift+L.
  A barra de ações da conversa ficou `gap-1` com botões de texto `px-2.5` (`TEXTO_COMPACTO`), para caber
  numa fileira em 1280px com a fonte Inter. A versão no trilho ganhou "versão" para leitor de tela.
  Testes da marca (`marca-logo`, `logo-moldura-no-tema-escuro`) medem agora a `.flow-pilula-da-marca`.
- Mudanças: tokens em `app/globals.css` (fundo `#f2f2f2`, rampa roxa, `--color-ink` para botão e pílula
  ativa), fonte Inter (`app/fonts/inter-100-900-latin.woff2`), `components/ui` (botão em pílula preto,
  cartão 22px sem borda, campo 12px), moldura (`TopBar` em pílulas, `SecoesDoTopo.tsx` novo com os mesmos
  grupos da barra lateral, `Sidebar` como painel arredondado). Régua de contraste regenerada
  (`lib/branding/regua-do-produto.ts`) e números dos testes de marca medidos de novo por fora.
- Detalhes por camada em `docs/chataionline/RAIZ-DO-DESIGN.md`. Fragmento `.changes/design-novo-roxo.md`.
- **Atenção na VPS:** se em Admin › Marca houver uma cor de destaque gravada, ela continua mandando nos
  destaques (é a regra da marca própria); para ver o `#432dd7`, deixe a cor de Marca vazia ou ponha
  `#432dd7` lá.

## 09/12 — Consertos da auditoria de segurança (run-2) (Opus 5.5 alto)

- Auditoria `quick` com a skill do dono (`~/security-audit-skill/ChatAI-Online/run-2/`): 6 caçadores,
  1 crítico final e 2 verificadores independentes. **2 achados confirmados**, os dois consertados aqui:
  1. **Médio — janela única das campanhas.** `lib/campanhas/rodada.ts` lia 30 campanhas `running` por
     `started_at` para a instalação inteira; 30 paradas (sem o extra, semana desligada, número caído)
     escondiam as campanhas das outras empresas para sempre. Conserto: migration **0584**
     (`campaigns.ultima_avaliacao_em` + índice parcial), a rodada carimba quem olhou e ordena por isso
     (`lib/campanhas/janela-que-gira.test.ts`). E ainda: `janela_por_dia` com os 7 dias nulos é recusada
     no Zod, e **pausar/cancelar não exigem mais o extra** (`tests/unit/campanha-parar-sem-o-extra.test.ts`).
  2. **Baixo — plano sob medida.** A trava do Asaas só via `active/trialing/past_due`; `pending` e
     `suspended` passavam sem confirmação e a recorrência antiga ficava cobrando. Agora "viva" =
     `asaas_subscription_id` presente e `canceled_at` nulo (`tests/unit/plano-sob-medida.test.ts`).
- Lacunas que o crítico achou e ficaram para outra rodada (perfil `quick`): concorrência/retentativa do
  POST do plano sob medida, e volume total de arquivos de campanha no Storage. Ver `REPORT.md` da run-2.


## 10/12 — Rodapé das campanhas (Opus 5.5 alto)

- Pedido do dono ("sim, rodapé", 09/12 23:54): toda mensagem de campanha sai com "Para não receber mais
  mensagens, responda SAIR" no fim. **Ligado por padrão**; texto e liga/desliga por organização em
  Campanhas › Configuração (`organizations.settings.campanhas.rodape_ligado` / `rodape_texto` — sem
  migration, é o mesmo jsonb dos padrões de campanha; chave ausente = ligado).
- Regra pura em `lib/campanhas/rodape.ts` (`comRodape`, não duplica se o texto já tem a frase; corpo
  vazio vira só o rodapé, que serve de legenda). Aplicado no ENVIO, em `lib/campanhas/rodada.ts`, depois
  das variáveis — mudar a configuração vale já na próxima mensagem.
- O texto só grava se pedir uma palavra de `PALAVRAS_DE_OPT_OUT` (`lib/opt-out/deteccao.ts`, a mesma lista
  que bloqueia na ingestão): um rodapé com palavra que não bloqueia prometeria o que o sistema não cumpre.
- A tela de criar/editar campanha mostra o rodapé abaixo do texto (`app/app/campaigns/_components/AvisoDoRodape.tsx`).
- Só campanha: conversa, agente e follow-up não levam rodapé. Fragmento `.changes/rodape-das-campanhas.md`.



## 14/12 — Correções da auditoria run-3 (Opus 5.5 alto)

- Pedido do dono ("pode arrumar", 14/12): consertar os 2 achados confirmados da run-3
  (`~/security-audit-skill/ChatAI-Online/run-3/REPORT.md`).
  1. **Médio — fila das campanhas.** A 0584 deixou a janela girar, mas campanhas do MESMO número que a
     rodada pula não são carimbadas e seguiam ocupando as vagas. Migration **0585**:
     `fn_janela_de_campanhas(uuid[], integer)` (`security invoker`, só `service_role`) devolve UMA campanha
     por número (`distinct on (channel_session_id)`), a da vez; `lib/campanhas/rodada.ts` lê a janela por
     `rpc`. Provas: `lib/campanhas/janela-que-gira.test.ts` (120 campanhas num número) e
     `tests/invariants/janela-de-campanhas.test.ts` (Postgres de verdade, inclusive os grants).
  2. **Baixo — plano sob medida em duas abas.** `app/api/v1/admin/tenants/[id]/plano/route.ts` reivindica a
     linha de `subscriptions` ANTES de falar com o Asaas (troca o `updated_at` lido por um novo; só uma
     proposta consegue). Sem linha, a gravação final é `insert` e o 23505 desfaz a recorrência nova. Quem
     perde recebe 409 sem deixar recorrência viva (`tests/unit/plano-sob-medida.test.ts`).
- Fragmento `.changes/auditoria-3-fila-e-plano.md`.

## 14/12 — Auditoria run-4: o trecho que nenhuma auditoria tinha olhado (Opus 5.5 alto)

- Escopo: CRM `9e5420005528..v2.1.0` (#19 e-mail a confirmar, #15 telas de IA só do dono, leitura de
  setores/variáveis para viewer) e página de vendas `7835191..faa9786` (cliente do Asaas por empresa,
  cartão no servidor, um cartão um teste). Relatório em `~/security-audit-skill/ChatAI-Online/run-4/REPORT.md`.
- **Confirmado (baixo):** o cliente ainda vê provedor e modelo de IA (cartão do agente, histórico,
  publicar) e, pela API, preços, teto e gasto (`/api/v1/ai/{providers,budget,usage,agents,versions}`).
  Conserto: `podeEditarConfigTecnica` também na leitura.
- **Precisam de conferência:** conta criada pelo checkout com e-mail alheio + login Google (a confirmação
  não troca a senha nem derruba sessões); link de confirmação assinado com `INTERNAL_SECRET` (usar
  `chaveDeAssinatura`); cartão com zero na frente ganha outro teste (`impressao-do-cartao.ts`).
- **Descartado:** clientes antigos do Asaas — em produção só os 4 das empresas HOMOLOGACAO.
- 5 unidades adiadas pelo crítico e a lista de pendências gerais estão na planilha "Plano ChatAI por
  modelo" (abas Auditorias e "Pendências 14/12").

## 14/12 — Correções da auditoria run-4 (Opus 5.5 alto)

Branch `fix/auditoria-4` (CRM, PR #35) e `fix/auditoria-4-cartao` (página de vendas, PR #2 no Qwen, base
`chataionline/escala-no-checkout`). Relatório em `~/security-audit-skill/ChatAI-Online/run-4/`. Um
revisor independente conferiu a primeira versão; os furos que ele achou e as pendências que ficaram
foram fechados na segunda rodada (mesmo PR).

- **Configuração de IA fora do alcance do cliente.** Regra: `podeEditarConfigTecnica` (só o super-admin,
  fora de suporte). Rotas com 403 para o cliente: `GET /api/v1/ai/providers`, `/budget`, `/usage`,
  `/providers/:p/models`, `/credentials`, `/jev`. Rotas que devolvem sem os campos técnicos:
  `/agents`, `/agents/:id`, `/agents/:id/versions(/:vid)`, `/agents/:id/runs` (sem tokens, custo, mensagem
  crua), `/runs` (Execuções), `/routing-results` (sem modelo/custo do Jev; filtro por modelo ignorado),
  `/evolution` (sem custo), `/voz` (sem `modelId`), `/knowledge/chave` (só `pode_indexar`), `/routers` e
  `/routers/:id` (sem `classifier_model`/`classifier_provider`; o PATCH e o POST do cliente não mudam o
  classificador). Telas: a lista e o EDITOR do agente (`[id]/page.tsx`, `new/page.tsx`) tiram tudo no
  servidor — versões, credenciais, provedores da instalação, padrão da plataforma, `ai_agents.model` e as
  chaves técnicas do `config` legado; o formulário manda a versão sem campos técnicos
  (`versionSemConfigTecnicaSchema`) e o servidor preenche (`preencherConfigTecnica`) antes de validar;
  "a IA está pronta?" vem decidido (`iaProntaParaOCliente`). Execuções, teste, histórico, diff, publicar,
  Evolução, roteador e "O que o agente sabe" (sem chave; sem chave cadastrada → "fale com o suporte").
  Chave de IA também deixou de ser escrita pelo cliente: POST/PATCH/DELETE/revalidar/testar de
  `/credentials` com 403, o passo do onboarding "o cérebro dele" só aparece para a plataforma
  (`salvarChaveDaIa` recusa o cliente), `PATCH /agents/:id` ignora `model` e as chaves técnicas do `config`
  vindas do cliente (e responde sem elas), e `PATCH /voz` ignora `model_id` do cliente.
  **15/12 — leitura direta no banco fechada (migration 0588):** a RLS de `llm_calls`, `ai_agent_runs`,
  `ai_invocations`, `ai_budgets`, `ai_purpose_bindings`, `jev_observacoes`, `jev_router_decisions` e
  `ai_provider_credentials` (logo, `ai_provider_credentials_safe`) é só da plataforma; o bloco fica no FIM
  do baseline porque blocos anteriores recriam políticas de organização. As leituras que servem o cliente
  passaram para a service role com filtro de organização: `/runs`, `/agents/:id/runs`, `/knowledge/chave`,
  as páginas do agente (credenciais para o "IA pronta?"), a de conhecimento e o retrato do onboarding
  (`credenciais` em `lerRetratoDaInstalacao`). O tempo real da lista de execuções do agente não chega mais
  ao cliente: a lista se renova a cada 20 s (`useAgentRuns`).
  **Ficou:** `ai_agent_versions` (é o prompt do cliente; os campos técnicos dela seguem legíveis pela
  REST) e o editor LEGADO de agente de voz (`components/ai/AgentEditor.tsx`), que ainda mostra o modelo.
- **Links com chave própria.** Confirmação de e-mail (`confirmar-email`), convite de equipe
  (`convite-de-equipe`; `INVITE_TOKEN_SECRET` ≥32 caracteres ainda vale) e códigos de recuperação
  (`codigo-de-recuperacao`) usam `chaveDeAssinatura`; acabou o `INTERNAL_SECRET` e o `"dev-fallback"`.
  O convite também passou a conferir a linha de `team_invites` (organização, papel e e-mail iguais aos do
  token). Códigos de recuperação antigos seguem valendo (`hashesParaConferir`). **Atenção:** girar a
  service role (ou definir `LINK_SIGNING_SECRET` depois) invalida os códigos de recuperação emitidos
  depois de 14/12 — avise os usuários para gerar códigos novos (nota em `chave-de-assinatura.ts`).
- **Conta criada pelo checkout com e-mail alheio.** `reivindicarContaDoCheckout` (no `/auth/callback`
  antes do TOTP, nas duas ordens, e no link se o Google já estava ligado): senha aleatória e
  `fn_encerrar_acessos_do_usuario` (migration **0586**) derruba sessões (menos a atual), tokens de API,
  fatores de dois passos e convites pendentes; primeira tela é `/app/team?aviso=conta-reivindicada`.
  Migration **0587**: `fn_user_org_ids`/`fn_user_role_in_org` não enxergam nada quando o `session_id` do
  JWT não existe mais em `auth.sessions` — a hora em que o JWT encerrado seguia na REST/Realtime acabou.
  A 0587 também fecha `fn_is_platform_admin()` para sessão apagada.
  **Ficou:** membros que quem fez o checkout já tinha posto na equipe (e que aceitaram) continuam; a tela
  avisa para conferir (só no caminho do Google; o caminho do link não mostra o aviso). Automações com
  webhook de saída, integrações de loja e números conectados por ele também ficam. Se a ligação manual de
  identidades estiver ligada no Supabase, uma identidade ligada por ele não é desligada. Algumas funções
  `security definer` que usam `auth.uid()` direto (`fn_member_role_in_org`, `fn_minha_org_alcanca_plano`,
  `fn_eu_oculto_telefone`) ainda respondem ao JWT encerrado até expirar — vazamento pequeno.
- **Página de vendas:** cartão com zero à esquerda recusado e impressão do cartão canônica.
- Fragmento `.changes/auditoria-4-ia-e-confirmacao.md`. Migrations 0586 e 0587 (a 0585 é do PR #34).

## 15/12 — Cobrança pelo agente + recuperação de quem não pagou (Opus 5.5 alto)

Branch `feat/cobranca-pelo-agente` (sai de `fix/auditoria-4`; subir junto, depois do PR #35).
Desenho e decisões do dono: `docs/superpowers/specs/2026-12-15-cobranca-pelo-agente-design.md`.

- **Tela** Configurações › Pagamentos (admin): conectar o Asaas (chave da API, ambiente
  teste/produção), valor máximo por cobrança, quem cuida de quem não pagou (só o follow-up, ou
  passar a conversa para um agente de recuperação depois de X horas) e as últimas cobranças.
- **Agente**: ferramentas `gerar_link_de_pagamento` e `consultar_pagamento`, só quando há banco
  ativo (`lib/agent-engine/agent/ferramentas-de-pagamento.ts`). O link é um Checkout do Asaas
  (Pix e cartão, 24 h; o pagador preenche os dados, sem pedir CPF no chat).
- **Aviso**: `POST /api/v1/webhooks/pagamentos/[token]`, cadastrado sozinho na conta do Asaas ao
  conectar, conferido pelo cabeçalho `asaas-access-token`.
- **Conferência**: cron `conferir-pagamentos` (15 min) pergunta ao Asaas o que o aviso não resolveu
  e faz a passagem ao agente de recuperação.
- **Funil**: link enviado → etapa "Aguardando pagamento" (arma o follow-up de recuperação, todos os
  planos); pago → "Pago" (o follow-up para sozinho).
- **Banco**: migration 0589 (`payment_connections`, `payment_charges`, só servidor).
- **Falta**: Mercado Pago, InfinitePay, Kiwify e Cakto (um adaptador por banco, em
  `lib/pagamentos/`); teste de ponta a ponta na caixa de testes do Asaas com aviso real (precisa
  de endereço público — só na VPS).

## 15/12 — Painel do dono: gráficos, busca de pessoa e a porta de leitura do assistente (Opus 5.5 alto)

Branch `feat/painel-do-dono` (sai de `feat/cobranca-pelo-agente`). Pedido do dono no mesmo dia,
junto com a instalação do Hermes (assistente do dono no Telegram, na própria VPS).

- **Visão geral** (aba nova, primeira, de `/admin/metricas`): cartões grandes (usando agora,
  assinaturas ativas, MRR, gasto de IA 30 dias, em teste, atrasados, teste vencido, cancelados,
  reembolsados — cada um abre a lista filtrada na aba Clientes), pizza de empresas por situação,
  pizza de assinaturas ativas por plano, barras de **pagamentos recebidos por mês** (API do Asaas ao
  vivo, `paymentDate[ge]`, status RECEIVED/CONFIRMED/RECEIVED_IN_CASH, até 20 páginas por status —
  passou disso, a tela avisa que o total está por baixo) e linha de crescimento por mês. Leitura em
  `lib/admin/painel-do-dono.ts` (`lerVisaoGeral`), gráficos em `metricas/_graficos-visao-geral.tsx`.
- **Buscar pessoa** (`/admin/pessoas`, porta no menu do admin): nome da pessoa ou da empresa,
  e-mail, telefone, CPF/CNPJ (com ou sem pontuação — o documento é `organizations.cnpj`) e pagador do
  Asaas. Histórico em `/admin/pessoas/[id]`: quem é, assinatura (situação, plano, valor, datas de
  assinatura, cancelamento e reembolso, troca pendente), cobranças no Asaas, linha do tempo de
  cobrança, uso (contatos, agentes, números, conversas 30 dias, IA 6 meses) e as pessoas da empresa.
  **Sem conteúdo de conversa** (decisão do dono). Auditoria: `platform_admin.pessoa_buscada` (o TIPO
  do termo e quantos resultados, nunca o termo) e `platform_admin.pessoa_consultada`.
- **Assistente do dono** (`/admin/assistente`): cria/revoga a chave `dskp_…` da porta SÓ DE LEITURA
  `POST /api/plataforma/mcp` (MCP, 3 ferramentas: `resumo_da_plataforma`, `buscar_pessoa`,
  `historico_da_pessoa`). Hash SHA-256 no banco, texto mostrado uma vez; a chave cai sozinha se quem
  a criou sair de `platform_admins`; só escopo `full` cria/revoga; teto 60/min por chave; CPF/CNPJ
  sai mascarado; toda chamada vira `platform_admin.leitura_pelo_assistente`. A tela traz o comando
  que grava a chave no `~/.hermes/config.yaml` lendo-a escondida (`lib/admin/comando-do-hermes.ts`).
- Migration **0590**: `fn_admin_situacao` (a régua da situação; o invariante confere que bate com
  `fn_admin_metricas_clientes`), `fn_admin_buscar_pessoa`, `fn_admin_historico_da_empresa`,
  tabela `platform_read_tokens`.
- Provas: `tests/invariants/painel-do-dono-busca-e-leitura.test.ts` (11 casos, baseline install +
  update num Postgres 16 local, pelo dublê do `docker` — o Docker Hub segue bloqueado aqui),
  `lib/admin/painel-do-dono.test.ts`, `lib/admin/mcp-do-dono.test.ts` (a lista de ferramentas é
  fechada e só de leitura; o termo não vai para a auditoria) e `lib/admin/comando-do-hermes.test.ts`
  (o comando roda de verdade em bash + python3, com o lixo de colar do terminal do navegador).
  **Não medido:** prova pela tela (sem Supabase local nesta máquina) e a leitura real do Asaas —
  conferir na VPS depois da atualização.
- **Prospecção pela Apify**: já existia (motor padrão, `lib/prospecting/provedor.ts`, Google Maps) e
  é só da empresa do dono (extra `prospeccao`).
- **Prospecção pelo Instagram** (pedido do dono, 15/12): motor novo `apify-instagram` em
  "Onde buscar as empresas", com a MESMA chave da Apify (`lib/prospecting/provedor-instagram.ts`,
  actor `apify~instagram-scraper` em busca de perfis, termo = nicho + cidade). O telefone sai, nesta
  ordem, do contato comercial, do link do WhatsApp (site ou bio) ou de um número com DDD na bio;
  perfil sem número entra sem telefone e não é abordado. Candidato com chave `ig:<usuário>` e o link
  do perfil (o painel do lead mostra "Ver no Instagram"). Prova por amostra:
  `lib/prospecting/provedor-instagram.test.ts`. **Não medido:** busca real na Apify (a rede daqui não
  alcança `api.apify.com`) — conferir com a chave do dono; os nomes de campo do actor podem mudar.
- **Sobra da auditoria de 14/12 fechada (migration 0591):** `fn_member_role_in_org`,
  `fn_minha_org_alcanca_plano` e `fn_eu_oculto_telefone` passam por `fn_sessao_do_jwt_viva()` (0587);
  com a sessão apagada, as duas primeiras respondem nulo/falso e a máscara de telefone responde
  "escondido". Prova: 2 casos novos em `tests/invariants/sessao-apagada-nao-le-o-banco.test.ts`.
  **Seguem como dívida** (não mexidos sem prova pela tela): os campos técnicos de
  `ai_agent_versions` legíveis pela REST (muitos leitores com `select *`; trocar por grant de coluna
  pede passar por todos) e o editor legado do agente de VOZ mostrando o modelo (só aparece para quem
  tem o extra de ligações — hoje só a empresa do dono).

## 15/12 (noite) — Auditoria da cobrança e do painel + mais bancos (Opus 5.5 alto)

Branch `feat/auditoria-e-bancos` (a partir da `main` com o #36 e o #38). Migration **0592**.

**Auditoria de segurança** do painel do dono e da cobrança pelo agente (leitura do código; a
organização, a autenticação do aviso, a cifra da chave e os grants das tabelas estavam certos).
Três correções, com teste que reprova sem elas (sabotagem conferida):
- **Desconto forçado:** o cliente podia convencer o agente a gerar link barato, pagar, e o negócio
  ia sozinho para "Pago" — e o valor do negócio era SOBRESCRITO pelo valor barato. Agora o agente
  recusa cobrar menos que o valor do negócio (`valor_abaixo_do_negocio`, passa para uma pessoa) e o
  valor cobrado só preenche negócio sem valor (`lib/pagamentos/cobrancas.ts`).
- **Conferência:** só conta pagamento DESTE checkout/referência, mesmo que o banco ignore o filtro
  (`asaas.conferirCobranca`; o mesmo princípio no Mercado Pago).
- **Chave `dskp_`:** exige que quem a criou siga dono com escopo `full` (`lib/admin/chave-de-leitura.ts`).

**Mais bancos (pedido do dono, 15/12):**
- **Mercado Pago** (`lib/pagamentos/mercadopago.ts`): preferência do Checkout Pro com valor livre,
  `external_reference` = id da cobrança, aviso em `notification_url` em cada link. O aviso NUNCA vale
  sozinho: a rota pergunta `GET /v1/payments/{id}` com o token da organização.
- **InfinitePay** (`lib/pagamentos/infinitepay.ts`): link do Checkout Integrado com a InfiniteTag,
  `order_nsu` = id da cobrança. O aviso não tem assinatura → todo aviso passa por `/payment_check`.
  Limites: sem API Key o link não vence (o vencimento de 24 h é nosso; pago depois ainda vale) e não
  há conferência periódica (só o aviso, que a InfinitePay reenvia até dar 2xx); estorno não é lido.
- **Despachante** `lib/pagamentos/bancos.ts` (switch exaustivo); `ErroDoBanco` comum (`erro.ts`).
- **Mais de um banco:** `payment_connections.selected_at` (0592) — o link novo sai do último salvo;
  cobranças antigas são conferidas no banco delas (cron e consulta por `provider`).
- Pago a menor não quita (rota do aviso compara com `amount_cents`).

**Links dos produtos — Kiwify, Cakto, Hotmart, Kirvano** (opção A escolhida pelo dono): essas
plataformas não criam link com valor livre (Kiwify não tem rota de checkout; Cakto só cobra oferta
cadastrada e exige CPF). Tabela `payment_product_links` (0592, server-side only), tela em
Configurações › Pagamentos, ferramenta do agente `enviar_link_do_produto` (escolhe só o id; preço da
empresa; link só do domínio da plataforma). O negócio vai a "Aguardando pagamento"; o "Pago" vem pelo
aviso de venda que já existe em Conexões — **Kiwify, Cakto e Hotmart sim; Kirvano NÃO** (formato do
aviso não é público; para fazer: pegar um aviso de exemplo no painel da Kirvano, Integrações › Webhook).

**NÃO medido:** chamadas reais ao Mercado Pago e à InfinitePay (formatos tirados da documentação de
15/12; o campo `url` do link da InfinitePay veio de relato de integração real, e se o aviso usa
`webhook_url` ou `webhook.url` a documentação não deixa claro — mandamos `webhook_url`); tela no navegador.


## 16/12 — Auditoria run-5 (skill security-audit, perfil quick)

Saída completa em `~/security-audit-skill/ChatAI-Online/run-5/` (REPORT.md em português). 3 caçadores,
1 revisor final, 3 verificadores independentes. **3 achados confirmados, todos corrigidos com teste
que reprova sem a correção:**
- **ALTA — migration 0593:** `authenticated` perdeu INSERT/UPDATE/DELETE/TRUNCATE em `ai_agents` e
  `ai_agent_versions`. Pela REST um admin de organização gravava e publicava versão com modelo caro
  que rodava na chave de IA da instalação. `tests/invariants/versao-do-agente-so-pelo-servidor.test.ts`;
  o "controle positivo" de escrita do admin em `rbac-config-ia-canais.test.ts` virou recusa.
- **Média:** Pagamentos (ações e tela) exigem admin da organização; `is_platform_admin` (que inclui
  `support_readonly`) não conta mais como papel.
- **Baixa:** conferência não passa à recuperação quem pagou cobrança mais nova da mesma conversa.

**Pendente (7 áreas do revisor, `deferred`):** o atalho `is_platform_admin` sem escopo nas demais
ações de configuração e em `podeEditarConfigTecnica` (mesma raiz do achado médio; não explorável hoje
porque só o dono tem linha de plataforma), config técnica de IA pela REST em `ai_routers`/voz,
reivindicação da conta do checkout, convites, códigos de recuperação, troca de chave do banco com
cobranças abertas, troca de provedor na prospecção. Próxima: rodada 6, perfil standard.

## 19/12 — Stone/Ton nos links de produto + auditoria run-6 (Opus 5.5 alto)

**Stone e Ton** (PR #42, migration 0594): entram na lista de links de produto,
como a Kirvano. O link é criado no app da conta Stone/Ton e colado em
Configurações › Pagamentos; a confirmação do pagamento é manual. Só aceita links
https dos domínios do grupo Stone (`stone.com.br`, `ton.com.br`, `pagar.me`) —
nenhuma das duas publica o endereço exato do link. Se um link real for recusado,
pedir ao dono só o host e acrescentar.

**Auditoria run-6** (skill security-audit, perfil quick; saída em
`~/security-audit-skill/ChatAI-Online/run-6/`): as 7 áreas que a run-5 deixou de
fora. 4 caçadores + 4 verificadores independentes + sonda num Postgres real com o
baseline. Tudo confirmado foi corrigido na branch `feat/auditoria-run6`:

| # | O quê | Correção |
|---|---|---|
| C3 | recuperação de agente legado publicava o modelo do corpo na chave da instalação | `reconcile/route.ts` usa `configTecnicaDaPlataforma()` para quem não é o dono |
| C4 | admin gravava `ai_routers` pela REST (modelo do classificador na chave da instalação) | 0595 revoga escrita de anon/authenticated em `ai_routers`/`ai_router_members` |
| C5/C7 | linha `support_readonly` passava pelos portões de escrita da organização e da config técnica | `loadAuthUser` só liga `is_platform_admin` com escopo `full` |
| C6 | escrita da instalação (Google, Meta, SMTP, marca, cadastro, planos, suspensão…) só pedia `requirePlatformAdmin` | `requirePlatformAdminParaEscrita()` (escopo `full`) |
| C8 | políticas de escrita da 0588 aceitavam qualquer linha de plataforma | `fn_is_platform_admin_full()` nas escritas (0595) |
| C9 | conta do checkout sem e-mail provado aceitava convite de outra organização | `aplicarConvite` recusa `email_a_confirmar` |
| C10 | `api_tokens.created_by` escolhido pela REST; chave sobrevivia à reivindicação | `api_tokens_emissao` exige `created_by = auth.uid()` (0595) |
| C11 | recuperação de senha de conta do checkout não reivindicava | `/auth/confirm` recovery reivindica quando o link verificou |
| C1 | agente reaproveitava link pendente da conta antiga após trocar chave/banco | reuso filtra `connection_id`; trocar a chave solta as pendentes |
| C2 | chave da Scavio ia para a Apify na troca de motor | `providerRequest` recusa `sk_` antes da rede |

Decisão do dono (19/12): **todo cliente usa a chave OpenAI da instalação, e só o
dono escolhe o modelo** (modelo Umbler Talk). As correções C3, C4 e C8 fecham as
portas achadas; a troca de modelo no ponto final do motor para `agente_publicado`
foi recusada pelo verificador porque sobrescreveria as escolhas do próprio dono.

**Testes e2e que falhavam desde a 2.3.0 (4):** o editor do agente travava o
SALVAR quando a IA "não estava pronta" (agora só o Publicar espera); a semente de
capacidades criava a versão com a data de hoje na 1ª vez; o teste do acervo
esperava o cadastro de chave que o cliente não tem mais.

**Fica de fora (deferido):** corrida de leitura-mescla-escrita em
`organizations.settings` (`definirVendaPeloCanal` e irmãs); a parede de
`email_a_confirmar` mora só no app (RLS e bearer não a conhecem); varredura de
todas as tabelas graváveis pela REST cujo dado chega ao modelo de IA.

### 19/12 (tarde) — auditoria run-6, segunda parte: nada ficou para depois

Pedido do dono: nada da auditoria para a próxima rodada. Branch `feat/auditoria-run6-resto`.

| O quê | Correção |
|---|---|
| Parede `email_a_confirmar` só no app | 0596: `fn_conta_com_email_provado()` dentro de `fn_user_org_ids()`/`fn_user_role_in_org()` (lê `auth.users`, libera na hora) |
| Varredura das tabelas graváveis pela REST | 0597: 70 políticas de escrita em 57 tabelas trocam `fn_is_platform_admin()` por `fn_is_platform_admin_full()`; `ai_chunks`/`ai_knowledge_versions` só pelo servidor |
| `fn_is_platform_admin_full()` da 0595 sem sessão viva | 0597: exige `fn_sessao_do_jwt_viva()` |
| Corrida em `organizations.settings` | 0598: `fn_mesclar_settings_da_organizacao` + `lib/organizacoes/mesclar-settings.ts`; 19 escritores convertidos |
| Códigos de recuperação sobreviviam à reivindicação | 0596: `fn_encerrar_acessos_do_usuario` apaga `user_recovery_codes` |
| Convite sem linha aceito como "antigo" | aceite exige a linha; convite do dono ganha linha antes do envio; 0599: `team_invites` só ler e revogar pelo login |
| Convite aceito reaproveitado por outra conta | recusado quando `accepted_by` é outra conta |
| Link de confirmação confirmava no GET (filtro de e-mail) | GET mostra botão, POST confirma; reivindicação pelo link vai à Equipe |
| Código de recuperação sem teto | 20/IP e 5/e-mail a cada 15 min |
| Troca de chave do MP/InfinitePay quebrava aviso dos links | endereço do aviso mantido fora do Asaas |
| Aviso novo do Asaas órfão se a gravação falhar | desfeito |
| Chave/ambiente lidos em momentos diferentes | lidos juntos; recusa só marca erro se a chave ainda é a usada |
| Agente legado gravava modelo do corpo | modelo da plataforma para quem não é dono |
| Limites do agente e editor de voz mostrando modelo | `context_message_window`, `rag_top_k`, `rag_similarity_threshold` viram técnicos; editor de voz esconde para o cliente |
| `requireRole({allowPlatformAdmin})` | coberto pela flag de escopo `full` + teste |

**Fica de fora, com motivo:** (1) LER pela REST os campos técnicos (provedor/modelo das versões, `settings.llm`): o `settings` é um jsonb só — esconder um pedaço dele exige reorganizar onde a configuração mora; não dá capacidade nenhuma, só leitura. (2) Cobranças pendentes de um banco desconectado não têm como ser conferidas sem a chave antiga; não há ação automática correta.

## 19/12 (noite) — Hermes lê todas as métricas, com filtro de data e hora (Opus 5.5 alto)

Pedido do dono: "quero que o Hermes tenha total leitura de todas as métricas do sistema ...
número de assinantes, pessoas online, reembolso, tudo com filtros de data, hora, cancelamento,
gasto com a IA". Branch `feat/hermes-metricas` (sai da `feat/auditoria-run6-resto`).

- **Sete ferramentas novas** no MCP do dono (`lib/admin/mcp-do-dono.ts`), todas só de leitura e
  com auditoria `platform_admin.leitura_pelo_assistente` (com o período pedido):
  `pessoas_online`, `clientes_no_periodo` (assinantes, cadastros, cancelamentos, reembolsos, filtro
  por plano e situação, lista opcional até 100), `linha_do_tempo` (por hora/dia/semana/mês),
  `gasto_de_ia` (por modelo, finalidade e as 20 empresas que mais gastam), `uso_da_plataforma`
  (mensagens, contatos, conversas, vendas ganhas/perdidas, casos, perguntas da Ajuda, números
  conectados, agentes publicados), `receita_e_lucro` e `origem_dos_clientes`.
- **Período como o dono fala** (`periodoDoPedido`/`lerDataDoDono` em `lib/admin/metricas.ts`):
  `2026-12-01` = o dia inteiro em Brasília; `2026-12-01T08:00` = hora de Brasília; `dias: 7` =
  últimos 7 dias; sem nada = últimos 30. Teto de 1100 dias; por hora, até 1000 pontos.
- Migration **0600**: `fn_admin_serie`, `fn_admin_metricas_ia_periodo`, `fn_admin_metricas_uso`
  (só `service_role`, só contagens e somas — nenhum texto de conversa) e o índice
  `idx_messages_created_at`.
- Provas: `tests/invariants/metricas-do-hermes.test.ts` (10 casos; o cancelamento às 23:30 de
  Brasília cai no dia certo; empresa de teste fica fora; o texto da conversa não sai; só
  `service_role` executa), `lib/admin/periodo-do-dono.test.ts`, `lib/admin/mcp-do-dono-metricas.test.ts`.
- A tela `/admin/assistente` lista as dez ferramentas em português.
- **Não medido:** a conversa de verdade no Telegram com o Hermes — conferir depois da atualização
  da VPS perguntando, por exemplo, "quantos cancelaram ontem entre 8h e 18h?".

## 20/12 — Auditoria run-7: o que a planilha mostrava sem auditoria (Opus 5.5 alto)

Pedido do dono: "dá uma olhada na planilha, aquilo que ainda não passou pela auditoria". A planilha
"Plano ChatAI por modelo" estava parada desde 14/12 e foi atualizada (abas Auditorias e Pendências 14/12).
Branch `fix/auditoria-run7` (CRM) e PR #2 do Qwen (página de vendas, juntado em
`chataionline/escala-no-checkout`).

| O quê | Resultado |
|---|---|
| Hermes com métricas (2.5.0, migration 0600) | Funções só do `service_role`, sem SQL dinâmico, fuso conferido, períodos com teto. **1 achado baixo:** nome de empresa, nome de pessoa e e-mail são escritos pelos clientes e iam crus para o assistente, que pode ter outras ferramentas. Agora as 4 ferramentas com texto de cliente levam `aviso` e o servidor MCP diz o mesmo nas `instructions` (`AVISO_DE_TEXTO_DE_CLIENTE`). |
| Leitura do super-admin sem o código de duas etapas (pendência da seção 5) | Migration **0601**: `fn_is_platform_admin()` e `fn_is_platform_admin_full()` exigem `fn_session_mfa_proven()` (com fator verificado, só `aal2`; sem fator nada muda). O `proxy.ts` pergunta `fn_tem_linha_de_plataforma()` para o painel pedir o código em vez de mandar a /admin/forbidden. Prova: `tests/invariants/plataforma-le-so-com-a-verificacao-provada.test.ts` (sabotagem conferida). |
| Reenvio do e-mail de confirmação sem teto (auditoria 14/12 nº 8) | Confirmado: só havia a espera de 1 minuto (até 1.440 e-mails/dia por conta, para um e-mail escolhido no checkout). Teto de 5 por dia (UTC) em `enviarLinkDeConfirmacao`, motivo `limite_do_dia` na tela. `tests/unit/confirmacao-de-email-teto-do-dia.test.ts`. |
| Cartão recusado no checkout (auditoria 14/12 nº 7, página de vendas) | Confirmado: conta, empresa e cliente do Asaas com o e-mail digitado ficavam depois da recusa. Agora, se a conta nasceu naquele pedido, a recusa apaga tudo (inclusive o cliente no Asaas, `deleteCustomer`). Conta já existente não é tocada. `tests/checkout.test.ts` no Qwen. |
| Cartão com zero na frente (14/12 nº 4) | O conserto estava pronto desde 14/12 no PR #2 do Qwen e nunca tinha sido juntado: juntado agora em `chataionline/escala-no-checkout`. **Falta subir a página na VPS.** |
| Commit `57e7229` sem verificador | Revisado: sem defeito. Nota informativa: o gatilho do número aceita como atendente de reserva um membro já revogado, mas `fallback_user_id` não é usado para rotear ligação hoje. |

## 20/12 — O agente abre o menu do chatbot (Opus 5.5 alto)

Pedido do dono: "o agente, no meio da conversa, puxa um menu do chatbot" (barbearia como exemplo; serve a
qualquer comércio). Desenho em `docs/chataionline/menu-de-cliques.md`. Branch `feat/menu-de-cliques`.

- **Correção de rumo:** a primeira leitura olhou os "fluxos de atendimento" e os follow-ups, que não são
  o chatbot. O Chatbot Builder (`lib/chatbot/`) já tinha menu, agendar com profissional, transferir para
  agente escolhido (acima do roteador, sem exigir roteador) e transferir para pessoa.
- **Passo novo `inicio_agente`** ("Iniciar pelo agente de IA", todos os planos), com `quando_usar`.
  `lib/chatbot/aberto-pelo-agente.ts`: o agente só vê os fluxos LIGADOS com esse início (até 10) e só abre
  um id da lista. A partida é a mesma porta do "Iniciar manualmente" (`chatbot.inicio_requested`, agora
  com `pelo_agente`/`agente_id`). Recusa grupo, contato bloqueado, conversa com atendente e prévia.
- **Ferramenta `open_chatbot_menu`** no turno do agente (`inbound-turn.ts`), com o bloco MENUS DA EMPRESA no
  prompt; só em `inbound_turn`, uma vez por turno.
- **Enquete:** opção "Mostrar como enquete" em "Pedir para escolher", "Agendar horário" e "Reagendar
  horário" (desligada por padrão). `lib/channels/enquete.ts` decide; o adapter WAHA manda `sendPoll` e cai
  no texto numerado só quando o WAHA RECUSA (tempo esgotado sobe o erro, para não duplicar o menu). O voto
  (`poll.vote`, acrescentado aos 3 composes) vira mensagem do contato com o texto da opção, na conversa da
  ENQUETE (nunca pelo remetente `@lid`); voto em enquete que não é nossa ou texto fora das opções é ignorado.
- Provas: `tests/invariants/chatbot-aberto-pelo-agente.test.ts` (cadeia inteira com o banco real),
  `lib/chatbot/aberto-pelo-agente.test.ts`, `lib/chatbot/menu-pelo-agente.test.ts`, `lib/channels/enquete.test.ts`,
  `lib/channels/adapters/waha-enquete.test.ts`, `lib/waha/ingest-enquete.test.ts` (sabotagens conferidas).
- **Não medido:** o voto chegando num número de WhatsApp de verdade (a doc do WAHA diz que o NOWEB recebe
  `poll.vote`). Plano Essencial tem 1 chatbot ligado: quem usar o de entrada não liga um segundo para o agente.

## 20/12 — Auditoria run-8: o menu que o agente abre (Opus 5.5 alto)

Escopo: o que entrou no PR #51 (ferramenta `open_chatbot_menu`, `inicio_agente`, enquete, `poll.vote`).
Branch `fix/auditoria-run8`.

| O quê | Resultado |
|---|---|
| Usuário logado (até leitor) dispara chatbot por `emit_event` | **Falso alarme, retirado.** A primeira leitura pegou uma definição antiga da função (busca em minúsculas). A ÚLTIMA definição do baseline já recusa todo `%_requested` vindo de login desde a 0499. A ferramenta do agente emite pelo pool do worker (sem login), como deve. |
| Opção de menu "Cancelar"/"Sair"/"Parar" tocada na enquete | **Confirmado (médio), corrigido.** O voto chega com o texto da opção, e a detecção de opt-out bloqueava o contato (`stop_keyword`) por uma escolha que a empresa ofereceu. Agora o voto vai à pós-entrada com `escolhaDeMenu: true`, que pula SÓ a detecção de saída; a mesma palavra DIGITADA continua bloqueando. `tests/unit/pos-entrada-efeitos-do-canal.test.ts` (sabotagem conferida). |
| Toque numa enquete antiga, com o fluxo encerrado | **Confirmado (baixo), corrigido.** O voto virava mensagem solta para o agente de IA. Agora só vale com `chatbot_sessions` em `waiting_input` naquela conversa, e a enquete precisa ser do MESMO número que recebeu o voto. `lib/waha/ingest-enquete.test.ts`. |
| Texto do dono no prompt do agente | Só gerente edita o chatbot (o mesmo nível de quem edita o agente); nome até 120 letras, "quando abrir" até 300. Endurecido: quebras de linha viram espaço, para cada menu ser uma linha só. |
| Id do menu (uuid) no prompt vazar para o cliente | Coberto pelo portão de vazamento (`vazamento-interno.ts` barra uuid na saída). |
| Isolamento entre empresas | Lista, abertura e voto filtram `organization_id` (e o voto também `channel_session_id`). |
| **Não medido** | O voto num número real; se trocar de voto gera id novo no NOWEB (se não gerar, a troca é ignorada como repetição). |

## 21/12 — Auditoria run-9: o resto da página de vendas (Opus 5.5 alto)

Escopo: o que nenhuma rodada tinha olhado na página de vendas (repositório `andrewsmorais/Qwen`, ramo
`chataionline/escala-no-checkout`): consulta de pagamento, rotas estáticas (`/ai/*.json`, `llms*.txt`),
busca, páginas legais, `proxy.ts`, cabeçalhos de segurança e dependências. Correção entrou pelo PR #3 da
página (`4306be0`).

| O quê | Resultado |
|---|---|
| Next 16.3.6 na página, com falhas públicas conhecidas (uma crítica, que roda código no servidor) | **Confirmado (alto), corrigido.** Subiu para 16.4.6 (a mesma do CRM); `npm audit --omit=dev` foi de 3 avisos para 0. |
| Consulta do Pix sem limite: a tela perguntava ao Asaas a cada 5 s e a rota repassava cada pergunta. A cota do Asaas é 25.000 pedidos por 12 h para a conta INTEIRA (página + CRM) | **Confirmado (médio), corrigido.** Pagamento já gravado responde do nosso banco, sem chamar o Asaas; fora disso, 12 consultas por pessoa e 100 pela página a cada 10 min (depois, 429 com `Retry-After`); a tela pergunta de 10 em 10 s e desiste após 30 min. Provado nos dois sentidos (sem a resposta do banco, 2 testes caem; sem os limites, 2 testes caem). |
| Busca, JSON-LD, rotas estáticas, `proxy.ts`, aviso do Asaas (token em tempo constante, escrita condicional), `org_id` na URL | Sem defeito. |
| **Não medido** | O `next build` com as fontes reais do Google (o ambiente da auditoria não alcança o Google; foi provado com fontes simuladas, e a VPS busca as de verdade). O captcha segue desligado até `TURNSTILE_SECRET_KEY` entrar no `.env` da página. |

## 21/12 — Um chatbot só com os dois inícios (Sonnet 5.5 médio)

Pergunta do dono: o mesmo desenho pode ter "Iniciar por um canal" E "Iniciar pelo agente de IA"? Se pode,
o plano com 1 chatbot ativo (Essencial) atende quem chega e o menu que o agente abre sem precisar de dois.

**Pode, e está provado.** O `quem` (menu) recebe as duas ligações; a boas-vindas só fica no caminho do canal.

- Cliente que chega: boas-vindas e depois o menu (enquete). Agente que abre: só o menu, sem repetir a boas-vindas.
- O voto ("Vinícius", "Pedro") segue o mesmo caminho nos dois casos, e **não reinicia** o fluxo pelo início de
  canal (não aparece boas-vindas no meio da conversa).
- Início por palavra-chave convive com o início do agente; o agente continua enxergando UM menu.
- Provas: `lib/chatbot/menu-pelo-agente.test.ts` (4 casos novos, motor puro) e
  `tests/invariants/chatbot-dois-inicios.test.ts` (5 casos com o Postgres real, `atenderPeloChatbot` e
  `abrirMenuPeloAgente` de verdade). Sabotagem: sem a ligação `agente → quem`, 4 casos caem no motor e 2 no banco.
- **Não medido:** WhatsApp de verdade (a enquete aparecendo no celular, troca de voto). Os planos não mudam.

## 21/12 — Passo 3: modelos prontos de menu por tipo de negócio (Sonnet 5.5 médio)

Em "Ver ideias de bot" (lâmpada do editor) entram 5 modelos no fim da lista: **barbearia, manicure e salão,
clínica, farmácia e imobiliária** (`MODELOS_POR_NEGOCIO` em `lib/chatbot/ideias.ts`).

- Cada um tem os **dois inícios** no mesmo desenho (canal + agente de IA): quem chega vê boas-vindas e menu
  (enquete); o agente abre só o menu. Só passos de todos os planos (nada do "Plano Impulso").
- Barbearia, manicure e clínica: profissional/especialidade → serviço (ou primeira consulta/retorno) → dia e
  horário digitado → passa para a equipe. Farmácia: consultar produto, pedir entrega (pedido + endereço) ou
  falar com o farmacêutico; **sem orientação de saúde**. Imobiliária: comprar/alugar (região + valor), anunciar
  (dados do imóvel) ou falar com corretor.
- **Nenhum modelo liga a um sistema de agenda de fora:** quem fecha o horário/pedido é uma pessoa da equipe. Os
  nomes das opções ("Profissional 1") são para a empresa trocar.
- Provas: `lib/chatbot/modelos-por-negocio.test.ts` (percorre cada modelo no motor, pelos dois inícios, até a
  equipe; sabotagem conferida) e o `it.each` já existente de `organizar-e-ideias.test.ts`. Traduções em espanhol
  no dicionário. Fragmento `.changes/chatai-online-modelos-de-menu.md` (capacidade nova → próxima versão 2.7.0).
- **Não medido:** a lâmpada vista pela tela (nenhum teste de tela conta as ideias) e o uso real no WhatsApp.

## 21/12 (noite) — Mais cinco modelos e "Começar de um modelo" ao criar o chatbot (Sonnet 5.5 médio)

- Entram **cabeleireira, dentista, pet shop, estética e tatuagem** (somam 10 modelos em `MODELOS_POR_NEGOCIO`).
  Pet shop e tatuagem têm uma pergunta de texto a mais antes do horário (nome e raça do pet; ideia da arte,
  tamanho e local do corpo) — parâmetro `extra` de `modeloDeHorario`.
- O diálogo **Novo chatbot** (`ChatbotsList.tsx`) ganhou "Começar de um modelo (opcional)": escolher um modelo
  preenche o nome (sem trocar um nome que a pessoa já escreveu) e, depois de criar, grava o desenho pelo
  `PATCH /api/v1/chatbot-flows/{id}` com `{ grafo }`. O fluxo nasce **desligado**, então isso grava o desenho
  direto e não publica nada; sem API nova. Se a gravação falhar, avisa e abre o chatbot mesmo assim.
- Provas: `lib/chatbot/modelos-por-negocio.test.ts` (10 modelos; trava se um modelo novo ficar sem teste) e
  `ChatbotsList.modelos.test.tsx` (5 casos de componente com a rede simulada). Sabotagem: sem o `extra` caem 2
  casos; trocando o `PATCH` cai o caso da tela.
- **Não medido:** o diálogo visto no navegador (sem Docker/Supabase local aqui); uso real no WhatsApp.

## 24/12 — "Montar meu atendimento", parte 1, sem IA (Sonnet 5.5 médio)

- Nova tela `/app/ai/montar` (grupo "Agente de IA", só `admin`, porta em `lib/navigation/catalogo.ts`): o cliente
  escolhe o ramo e criamos o **agente** (`POST /api/v1/ai/agents`, só texto + palavras de passagem; a parte técnica da
  IA continua sendo da plataforma) e o **chatbot** (`POST` + `PATCH /api/v1/chatbot-flows`). Sem API nova.
- Tudo é **rascunho**: o agente nasce com `channel_session_id: null` (o número de WhatsApp se escolhe ao publicar) e o
  chatbot nasce desligado. O limite de agentes do plano vale (a mensagem do servidor aparece na tela). Se o agente
  é criado e o chatbot falha, o agente fica e a tela avisa.
- Os 10 pacotes estão em `lib/atendimento/pacotes.ts`; o `id` de cada um é o do modelo de chatbot. Ramos de saúde
  (clínica, dentista, estética, farmácia) levam a regra "não dá orientação de saúde, passa para a equipe". Webhook
  fica de fora (depende do sistema do cliente).
- Provas: `lib/atendimento/pacotes.test.ts` (um pacote por modelo; cada um passa no mesmo schema da rota depois do
  preenchimento técnico) e `MontarAtendimento.test.tsx` (5 casos com rede simulada; sabotei o canal nulo e a checagem
  de resposta e os testes caíram). Fragmento `.changes/chatai-online-montar-meu-atendimento.md` (versão 2.7.0).
- **Não medido:** a tela no navegador (sem Docker/Supabase locais aqui); o agente respondendo no WhatsApp com esses
  textos. Parte 2 (IA que adapta o pacote a partir da descrição do negócio, com limite diário) **não começou**.

## 24/12 — "Montar meu atendimento", parte 2, com IA (Opus 5.5 alto)

- Na tela `/app/ai/montar`, campo opcional "Adaptar ao seu negócio com IA" → `POST /api/v1/atendimento/texto-com-ia`
  (`admin`, `requireSupportWrite`, Zod estrito `{ pacote_id, descricao 20–1500 }`). A IA escreve **só** a seção
  "Sobre a empresa" (até 12 tópicos limpos por `limparResposta`); `comporInstrucoes` anexa ao texto fixo do pacote, então
  as regras (nunca prometer, saúde, passar para a equipe) não passam pela IA. O texto volta para revisão/edição; a rota
  **não grava agente**. A descrição não é guardada (a auditoria leva só o ramo e o tamanho).
- Custo (DECISOES-DO-DONO): IA **da plataforma** (`configTecnicaDaPlataforma` + `chaveDePlataforma`), nunca credencial
  da organização; `maxOutputTokens` 600 e prazo de 30 s; erros não nomeiam provedor/modelo. Teto de **5 por organização
  a cada 24 h** (`LIMITE_DE_GERACOES_POR_DIA` em `lib/atendimento/texto-com-ia.ts`), mais 3/min por pessoa.
- O teto é contado na **auditoria** (`atendimento.texto_gerado`, índice org+data já existe), sem tabela nova: a vaga é
  tomada **antes** da chamada paga, dentro de `comReservaDeCota(org, "montar_ia")`, e só conta depois de a recontagem
  confirmar a linha — como `audit()` engole erro, sem isso uma falha de escrita deixaria o teto aberto (falha fechado).
  A vaga é gasta mesmo se a IA falhar depois (protege contra repetição).
- Provas: `lib/atendimento/texto-com-ia.test.ts`, `app/api/v1/atendimento/texto-com-ia/route.test.ts` (sem chave, limite,
  vaga não registrada e corpo inválido → nenhuma chamada paga) e 3 casos novos de tela. Sabotagem: tirar o teto, tirar as
  regras do texto final, tirar a recontagem e a tela ignorar a edição — cada uma derrubou teste.
- **Não medido:** chamada real à IA (aqui não há chave) e a qualidade do texto gerado; a tela no navegador. Os nomes de
  profissionais/serviços do **chatbot** continuam genéricos (a IA não mexe no menu) — possível passo seguinte.

## 24/12 — Nomes da empresa no menu pronto (Sonnet)

- Campos opcionais na tela `/app/ai/montar`; `lib/atendimento/nomes-do-menu.ts` troca as opções do passo e refaz as
  saídas `opcao-N`. **Sem IA** (a ideia inicial era a IA ler os nomes da descrição): o que o cliente digita é o que vai,
  sem custo e sem depender de chave. Limite do passo: 10 opções de 60 letras. "Tanto faz", "Não sei qual" e
  "Urgência (dor)" continuam no fim. As mesmas listas entram no texto do agente.
- **Não medido:** a tela no navegador e a enquete no WhatsApp com os nomes novos.

## 24/12 — Auditoria run-10 de tudo depois da 2.6.0 (Opus 5.5 alto)

Escopo: PRs #54 a #59 (dois inícios, modelos de menu, "Começar de um modelo", Montar meu atendimento partes 1 e 2,
nomes no menu). Conferido no código:
- Rota `texto-com-ia`: organização e papel da sessão (admin), suporte só leitura barrado, Zod estrito; chave só do `.env`
  da plataforma (`chaveDePlataforma`), nunca credencial da empresa; erros sem provedor/modelo.
- Teto diário: `audit()` grava com `await` (não é fila), então a recontagem enxerga a linha; a reserva usa
  `idempotency_keys` com a chave `billing:montar_ia` (sem CHECK que recuse o nome novo; mesmo caminho do `ajuda`); a IA é
  chamada FORA da reserva, que fica presa só durante a contagem. Duas abas ao mesmo tempo → a segunda recebe 429.
- O texto do cliente vira instrução do agente DELE (que ele já pode editar à mão): não cruza fronteira nenhuma.
- **1 achado baixo, corrigido:** se o chatbot não era criado, a tela mandava "tentar de novo em Chatbots" sem dizer o
  motivo; agora mostra a recusa do servidor (erro 5xx, texto técnico do banco, não é mostrado).
- **Aceito, sem conserto:** a adaptação com IA funciona mesmo se a empresa já estiver no limite de agentes (a criação do
  agente recusa depois). Custo máximo: 5 chamadas curtas por dia por empresa.
- Não medido: chamada real à IA, telas no navegador, enquete com nomes novos no WhatsApp.

## 24/12/2026 — loja mais fácil (depois da v2.7.0, ainda sem versão)
- Botão de WhatsApp para a loja do cliente: Conexões › Chat no site (`lib/channels/botao-whatsapp.ts`).
- Passo a passo de Kiwify, Cakto e Hotmart na tela de Webhooks; guias "conectar-loja" e "botao-na-loja" no assistente de ajuda.
- Conserto: "Pedido pago" agora recebe a compra aprovada; o pacote "loja" ganhou "Carrinho abandonado".
- Falta: botão "Ativar recuperação de vendas", mensagem de pagamento confirmado, painel Pix/boleto, prova pela tela e teste com loja real. API oficial do WhatsApp fica para depois (decisão do dono).
- Botão "Ativar recuperação de vendas" (`app/app/webhooks/_components/RecuperacaoDeVendas.tsx`, rota `app/api/v1/webhook-sources/[id]/recuperacao`, fluxos em `lib/vendas/recuperacao-pronta.ts`): cria etapas e 3 rascunhos; quem liga é a pessoa, pelo publish de sempre.
- Pagamento confirmado em todos os planos (decisão do dono, 24/12): `ehEtapaDePago` em `lib/billing/followup-pelo-chatbot.ts`. Efeito colateral aceito: no Essencial, a etapa de ganho de qualquer funil passa a aceitar follow-up de texto pela etapa.
- Venda paga sem etapa "Pago" vai para a etapa de ganho (`etapaDoEvento`).

### 24/12/2026 — API oficial do WhatsApp fácil (V9, branch `chataionline/api-oficial-facil`)
- Botão "Conectar com a Meta" (Embedded Signup) em Conexões › API Oficial: `components/connections/ConectarComAMeta.tsx`; rota `app/api/v1/channels/official/cadastro-facil` (troca o código por token no servidor, registra o número, grava o canal).
- Gravação do canal oficial extraída para `lib/channels/meta/conectar-canal-oficial.ts` (manual e botão usam o mesmo caminho: cota, ressurreição, cifra, webhook).
- Admin › API Oficial (Meta): novos campos "ID do app" e "ID da configuração" (migration 0602, colunas públicas em `platform_meta_app`; reserva `META_APP_ID`/`META_EMBEDDED_SIGNUP_CONFIG_ID`).
- Passos do dono na Meta: app de desenvolvedor do tipo Empresa com o produto WhatsApp, verificação da empresa, acesso avançado (`whatsapp_business_management`, `whatsapp_business_messaging`) e uma configuração de Login do Facebook para Empresas do tipo "WhatsApp Embedded Signup". Domínio do CRM nos domínios permitidos do SDK.
- Ainda NÃO decidido: se a API oficial entra em algum plano ou segue "cobrada à parte" (a página de vendas diz à parte; o CRM não bloqueia hoje).
- Não testado com conta real da Meta (precisa do app aprovado).
- Auditoria do PR 62 (24/12/2026, Opus 5.5 alto): (1) a janela da Meta agora abre dentro do clique — o SDK carrega antes, senão o bloqueador de janelas a engolia; (2) o número só é registrado na nuvem DEPOIS de gravado e validado, e só se ainda não estiver lá (não troca o PIN de número que já funciona); (3) coexistência com o app WhatsApp Business não é oferecida (evento ignorado); (4) `connect.facebook.net` declarado na catraca de hosts. Teste de tela com sabotagem da checagem de origem.
- Decisão do dono (24/12/2026): **API oficial cobrada à parte**. Extra `api_oficial` em `lib/billing/catalogo.ts` (trava do banco na 0602). `conectarCanalOficial` recusa sem o extra (manual e botão); a tela mostra "contratada à parte". Limite conhecido: desligar o extra NÃO desconecta um número oficial já ligado — para cortar, excluir o canal.

### 24/12/2026 — painel "Vendas da loja" (pedido do dono; Opus 5.6 médio; branch `chataionline/painel-vendas-da-loja`)
- Tela `/app/vendas-da-loja` (hub de Análise, `manager`, sem menu lateral; link também em Webhooks › recuperação): cartões por situação (abandonou, gerou Pix/boleto e não pagou, pagou, recusado/vencido; reembolso e assinatura só quando há), carrinhos recuperados e a lista com atalho para a conversa.
- Conta no banco: `fn_vendas_da_loja` e `fn_vendas_da_loja_resumo` (migration **0603**, só service_role). Nenhum dado novo é gravado: lê o negócio (`evento_da_venda`), o histórico de avisos e as cobranças do agente. Leitura em `lib/vendas/painel-da-loja.ts`.
- Recuperado = abandonou e pagou 30 min depois ou mais (a Shopify avisa o checkout assim que ele começa; sem o piso toda compra contaria).
- Limite conhecido: a Kiwify não informa o valor de forma confiável; esses pedidos aparecem na lista e a tela diz quantos ficaram fora da soma.
- Não medido: loja real.

## 24/12/2026 — versão 2.8.0 cortada e página de vendas juntada

- CRM 2.8.0: API oficial fácil, botão de WhatsApp para a loja, painel "Vendas da loja" e recuperação de vendas (migrations 0602 e 0603).
- Página de vendas (repo Qwen): pedidos 4 (aparecer no Google e nas IAs), 5 (segunda auditoria de pagamento) e 6 (textos legais) juntados na branch `chataionline/escala-no-checkout`.
- Falta: atualizar a VPS (CRM primeiro, depois a página) e configurar a API oficial da Meta.

## 24/12/2026 — versão 2.8.1: e-mails conferidos

- Conferido no Resend: domínio `chataionline.io` verificado e envio de teste entregue.
- Corrigido: quem comprava pela página de vendas não recebia o boas-vindas (agora sai ao confirmar o e-mail); quem pagava por Pix/boleto era convidado a escolher plano e a 7 dias grátis (grátis é só no cartão); o convite mostrava "agent" em vez de "Atendente". Sem mudança de banco.
- CRM e página já tinham sido atualizados na VPS na 2.8.0; falta atualizar para a 2.8.1 e fazer a compra de teste.

## Auditoria dos planos: página x CRM (25/12/2026)

Guia `security-audit` do repositório `andrewsmorais/Auditoria-Claude`, modo de revisão focada (não as seis fases), Opus 5.6 alto.
Escopo: cada item dos cards contra a trava do CRM, e o caminho pagamento → liberação → renovação.

- Consertado: acesso caía às 21h da véspera do vencimento em toda renovação (migration **0605**, `FOLGA_DO_VENCIMENTO_MS` em
  `lib/billing.ts`); data da próxima cobrança aparecia um dia antes; chatbot com passo avançado rodava por automação, atendente
  e agente de IA depois de descer de plano; termos de uso com a divisão antiga dos planos; tela de Plano e cobrança listava
  recurso que não é vendido (`RECURSOS_NAO_ANUNCIADOS`).
- **Depende de configuração em produção** (lido no banco em 25/12): `MODULO_PROPOSTAS` e `MODULO_FLUXOS_DE_ATENDIMENTO` sem
  linha em `platform_config` = desligados, e o card do Impulso promete propostas e processos. `platform_google_oauth` vazia: a
  agenda do Google só funciona se as chaves estiverem no `.env` da VPS (não conferido).

## Kirvano e Nuvemshop pelo código (30/12/2026, Opus 5.6)

- **Kirvano:** `lib/webhooks/plataformas-de-venda.ts` (`EVENTOS_DA_KIRVANO`), prova pelo cabeçalho `Security-Token`
  (fora do arquivo de avisos). `CONFIRMA_SOZINHO.kirvano = true`.
- **Nuvemshop:** `conectarNuvemshopPorCodigo` (endereço da loja + código do "aplicativo sob medida"); o número da loja sai
  da vitrine (`lib/nuvemshop/id-da-loja.ts`). Pedidos lidos a cada 5 min (`cron/nuvemshop-pedidos`,
  `lib/nuvemshop/pedidos-por-leitura.ts`), porque esse aplicativo não dá segredo para conferir aviso. Carrinhos seguem no
  cron que já existia. O caminho pelo aplicativo de parceiro continua, só quando há credenciais no `.env`.
- **Não medido:** loja de verdade nas duas. Os formatos vieram da documentação pública. A página mantém a Nuvemshop "Em breve".

## Cliente com plano sob medida (30/12/2026, Opus 5.6)

- Tela `/admin/tenants/sob-medida` (botão em Gerenciar organizações) → `POST /api/v1/admin/tenants/sob-medida`: empresa →
  plano → e-mail com o link (7 dias). A senha é do cliente. Repetir a mesma tentativa não abre outra empresa nem cobra de novo.
- A ativação saiu da rota para `lib/billing/plano-sob-medida.ts`; a ficha da empresa usa a mesma.
- Recursos escolhidos: `subscriptions.recursos_desligados` (migration **0607**, lista do que fica de fora), só no Escala.
  Quem decide é `organizacaoTem` em `lib/billing/catalogo.ts`; nunca `planoInclui` sozinho para uma organização.
- Limite conhecido: as funções do banco de distribuição por número e de permissões avançadas conferem o plano, não a lista;
  a escolha é cobrada nas rotas do CRM.

## Auditoria das novidades da 2.9.0 (30/12/2026, Opus 5.6)

Alcance: plano sob medida, Kirvano, Nuvemshop pelo código e avisos de Pix. Leitura do código e testes
locais; nada contra o ambiente publicado. Nenhum caminho achado para uma empresa ler ou mexer nos dados
de outra, para criar conta sem ser o dono, nem para passar por cima da assinatura da Kirvano quando a fonte
tem chave. Corrigido, cada um com teste:

1. Página que manda meio gzip prendia a leitura para sempre (`lib/net/fetch-com-ip-fixo.ts`, reproduzido).
2. Ligar a Nuvemshop não tinha teto de tentativas: 10 a cada 10 minutos por empresa.
3. Desconectar a Nuvemshop guardava o código da loja: agora ele é apagado.
4. Mais de 2.000 pedidos alterados na mesma janela paravam a leitura da loja sem aviso (`pedidos_janela_ms`).
5. Chamada à Nuvemshop sem prazo: 20 segundos.
6. Plano sob medida mantinha "Pix" do plano anterior: cliente sem cobrança receberia aviso de vencimento.
7. Repetir a criação do cliente com a leitura falhando apagaria as configurações da empresa.

Aceito como está: fonte sem chave aceita aviso de quem tiver o endereço secreto (vale para todas as lojas; a tela
orienta a pôr a chave). A 1ª fatura do plano sob medida é avisada pelo e-mail de acesso e pelo Asaas; os nossos avisos
de Pix começam na 2ª.

## E-mails do cliente, do cadastro ao pagamento (30/12/2026, Opus 5.6)

Pedido do dono: seguir o padrão dos SaaS. A ordem, e onde mora cada um:

| Quando | E-mail | Onde |
|---|---|---|
| Logo após a compra | Confirme seu e-mail | evento `conta.a_confirmar`, emitido pela página de vendas |
| 1 dia depois, sem confirmar | O mesmo link, de novo | cron `avisos-do-cliente` |
| Confirmou (e, no Pix, pagou) | Bem-vindo, com o plano | `aplicar.ts` |
| 2 h depois, Pix não pago | Falta só o Pix | cron `avisos-do-cliente` |
| 2 dias depois, sem número | Conecte o seu WhatsApp | cron `avisos-do-cliente` |
| 2 dias antes da 1ª cobrança no cartão | Teste acabando | cron `avisos-do-cliente` |
| 7 e 5 dias antes e no dia, só Pix | Vencimento | cron `lembrete-vencimento-pix` |
| A cada pagamento (menos o do e-mail do plano) | Pagamento confirmado | cron `avisos-do-cliente` |
| No atraso e 3 dias depois | Pagamento não entrou | cron `avisos-do-cliente` |

- O e-mail do plano **espera** a confirmação (`aguardando_confirmacao_do_email`), para não chegarem dois de uma vez.
- Antes, o link de confirmação só saía ao abrir o CRM: quem comprava e fechava a página não recebia nada.
- Cada aviso sai uma vez (livro `transactional_email_log`, tipos na migration 0608), só das 8h às 21h, e tem janela: assinatura antiga não recebe aviso atrasado.
- Publicar o CRM ANTES da página: o CRM antigo não conhece `conta.a_confirmar`.

## Versão 2.9.0 (30/12/2026)

- Aprovada pelo dono em 30/12/2026, com os e-mails. Sem clientes ainda: o sistema está em construção.
- O corte feito dentro do pedido nº 68 **não criou a tag**: o CI só corta quando o PR vem de um branch `release/*`.
  Foi refeito em 31/12/2026, do branch `release/2.9.0`, já com a auditoria run-11. Corte é sempre num PR próprio.
- `SUPPORT_WHATSAPP` e `SUPPORT_EMAIL` já gravados em produção (Admin › Configuração).
- Na VPS: primeiro o CRM, depois a página de vendas.

## Auditoria do sistema inteiro — run-11 (30 e 31/12/2026, Opus 5.6)

Pedido do dono: "do pagamento ao login, agente, menu, chatbot, follow-ups, cards, inteiro mesmo", com o guia de
`.claude/skills/security-audit`. Seis revisores, um por área; cada achado foi corrigido com teste que reprova sem ele.
**Nenhum caminho achado para uma empresa ver ou mexer em outra.** O que mudou, por área:

- **Entrada e planos:** a página grava `accepted_at` no vínculo do dono (sem isso o CRM não mandava e-mail nenhum;
  migration 0609); a primeira publicação do agente usa a IA da plataforma; sem plano ativo o assistente leva a
  `/assinatura`; "Sair" encerra a sessão; o fim do assistente avisa do modo de teste.
- **Página de vendas:** QR code e copia e cola do Pix na janela; cartão recusado não prende a pessoa por 10 minutos;
  vencimento em dia 29, 30 ou 31; Pix nunca pago não gasta o teste.
- **Agente:** no turno com o cliente, contato, conversa e negócio são os dele, forçados pelo servidor
  (`lib/mcp/turno-com-cliente.ts`; ferramenta nova sem linha na tabela nasce fechada); não fica mudo
  (`turno-sem-resposta.ts`); para quando uma pessoa assume; espera até 6 h se o provedor cair; aviso técnico só ao dono
  (`db/aviso-ao-dono.ts`).
- **Chatbot:** `validade.ts` decide se a mensagem ainda é para a pergunta (pessoa falou, conversa encerrada, 24 h);
  teto de 3 lembretes; círculo sem pausa não liga; apagar opção renumera as ligações (`ligacoes.ts`).
- **Follow-ups e lojas:** gatilho de etapa também em negócio criado por aviso de venda; `lib/vendas/compra-paga.ts`
  encerra os lembretes da mesma compra; o texto fixo passa pela proteção do número; remarcar zera os lembretes (0610).
- **WhatsApp:** `session-reconciler.ts` reenvia sem dobrar, com mídia, em até 6 h, uma vaga por empresa; o setor assume
  a própria fila e o segredo do webhook sai da leitura do login (0611, bloco sempre no FIM do baseline).

**Fica de fora, de propósito:** a rota `/webhooks/waha` segue pública no proxy (há instalação com o WAHA fora);
o banco externo da empresa (`crm_query_external_data`) não tem como ser preso a um contato.
**Só se prova com conta real:** cartão recusado e 3ª cobrança do dia 31 no Asaas, aviso de carrinho da Hotmart,
WhatsApp de verdade.

## Instagram, Messenger, TikTok e Telegram pela API oficial (31/12/2026, Opus 5.6)

Pedido do dono: "fazer o que o ManyChat faz", com as conversas e os cards vindo dessas redes. **Entra na 2.10.0, depois da 2.9.0.**

- **Decisão do dono (31/12):** o código vai aberto, mas **não anunciar na página de vendas** antes de a Meta aprovar o app. Sem as
  chaves em Admin › Redes sociais, cada rede aparece como "Em breve". O recurso é grátis para todos os planos (as redes não cobram por
  mensagem; o que gasta é a IA).
- **Quatro canais novos** (`instagram`, `facebook` = Messenger, `tiktok`, `telegram`), em `lib/channels/diretas/`, migration 0612. Sem intermediário pago.
  A gravação é a mesma do conector social (`ingestZernioInbound` com `socialMessage`).
- **Chaves:** o app do Instagram e o do TikTok são da PLATAFORMA (Admin › Redes sociais, com o passo a passo); a empresa só
  clica em Conectar. No Telegram cada empresa cola o token do próprio robô. O token de verificação da Meta é derivado
  (`tokenDeVerificacao`), ninguém inventa.
- **⚠️ Dois logins do Instagram.** Desde o fim de outubro de 2026 app NOVO da Meta só tem o **login unificado** (`graph.facebook.com`,
  acesso "EA…" que não vence). Vale quando `INSTAGRAM_CONFIGURACAO_ID` está preenchida; vazia = app antigo (`graph.instagram.com`).
  Quem escolhe a porta em cada chamada é o próprio acesso (`unificado()` em `instagram-api.ts`). No unificado: a tela da Meta devolve
  as contas marcadas (todas são ligadas), o webhook do app é cadastrado sozinho, e o envio sai pela **Página** da conta quando ela foi
  marcada (cota própria; sem a Página a Meta não entrega os directs de um Instagram que tem uma, e a tela avisa).
- **Perguntas iniciais** (até 4 botões na abertura do direct): Conexões › Redes sociais, na conta do Instagram. Guardadas no Instagram.
- **Projetos abertos consultados** (pedido do dono, todos com licença MIT): `jasonc00person/fewchat` e `ChatbotXIO/ChatbotX`. Foi por eles
  que se descobriu o login unificado, e o exemplo de produção do ChatbotX conferiu o formato do TikTok. Nenhum código copiado.
- **Messenger** (`facebook-api.ts`): a Página do Facebook, com o MESMO app do Instagram e uma configuração própria
  (`FACEBOOK_CONFIGURACAO_ID`). Mensagens, comentários (`feed`), resposta pública, link m.me com código e perguntas iniciais. O login
  e o cadastro do webhook são compartilhados em `login-da-meta.ts`. O conector pago continua, recolhido na tela.
- **Webhooks:** `/api/v1/webhooks/instagram`, `/api/v1/webhooks/facebook` e `/api/v1/webhooks/tiktok` (por app: assinatura do app, empresa pela conta que
  recebeu); Telegram entra por `/api/v1/webhooks/channel/<token>`.
- **Chatbot:** passo "Iniciar pelas redes sociais" (comentário, live, resposta e menção em story, link com código) e a condição
  "Segue o perfil?". Escolha do fluxo em `gatilhos.ts`: o mais específico vence. Comentário só entra em Conversas se acionar fluxo.
- **Regra da Meta** (`direto.ts`): quem comentou recebe UMA mensagem até responder, em até 7 dias. `rede_comentarios.direto_enviado_em`
  é a trava; o editor não deixa ligar fluxo com duas mensagens seguidas no começo.
- **Telas** (com dados de exemplo): `evidence/redes-sociais/conexoes.png`, `evidence/redes-sociais/conexoes-celular.png`, `evidence/redes-sociais/perguntas-iniciais-celular.png` e
  `evidence/redes-sociais/passo-do-chatbot.png`.
- **Funil:** o card mostra o ícone da rede, e o negócio nasce com a origem certa (antes, todo canal social virava "whatsapp").
- **Relógio:** `cron/redes-renovar-acesso`, de hora em hora (Instagram de app antigo vale 60 dias, TikTok 1 dia).
- **Não medido com conta real:** as quatro. O TikTok ainda depende de aprovação da empresa por eles.
- **Fora desta entrega:** SMS, "seguiu, recebe mensagem" (a Meta não abre o
  aviso de novo seguidor) e comentário no TikTok que vira mensagem direta (o TikTok só libera para Tailândia, Indonésia e Vietnã).

## Auditoria das redes sociais e fecho da run-11 (31/12/2026, Opus 5.6)

- **Run-11 conferida item a item:** os 52 itens do relatório foram relidos no código da 2.9.0; todos têm correção. Só falta o que
  depende de conta real (lista na seção da run-11).
- **Redes sociais (código novo), revisão focada.** Assinatura dos webhooks, volta da autorização, isolamento entre empresas, segredos e
  LGPD. Nenhum caminho para uma empresa ver ou responder a conta de outra. Corrigido, cada um com teste:
  1. A volta do login do Messenger não estava liberada no proxy: a conexão morreria na tela de login.
  2. Apagar o contato (LGPD) deixava o id da pessoa na rede (`contacts.social_identity`, `conversations.provider_conversation_id`).
     Valia também para o chat do site e o conector pago.
  3. O comentário não saía na cópia dos dados nem era limpo na anonimização.
  4. A trava de vocabulário interno do agente barrava resposta que citasse "Instagram", "TikTok" ou "Telegram".
  5. A mídia recebida passa a ser baixada com IP público fixado, conferindo cada redirecionamento.
- Rede social não ocupa a vaga de WhatsApp do plano (`fn_cota_do_plano_na_escrita`).

## Seguir para liberar o link, no formulário rápido (31/12/2026, Opus 5.6)

Pedido do dono: liberar o link só para quem segue a conta, no molde já validado pelo ManyChat. **Entra na 2.11.0.**

- **Chatbots › "Comentou, recebe no direct"** (`ComentouRecebe.tsx`): responde quatro blocos e o fluxo nasce montado, DESLIGADO. Quem
  monta é `lib/chatbot/comentou-recebe.ts` (puro). Ordem: abertura com botão → e-mail → seguir → link → lembrete.
- **Seguir:** condição `segue_perfil` em laço, com um segundo texto para quem tocou sem ter seguido. Só Instagram. Se o Instagram não
  informar, o link é liberado (perder o seguidor é melhor que prender o cliente).
- **"Só na próxima que eu publicar":** `inicio_rede.publicacoes = "proxima"` + `proxima_desde`. Lista de publicações em memória por 10 min.
- **Lembrete:** vai a quem não RESPONDEU (não medimos clique), uma vez, até 20 horas depois.
- **Link vira botão** no Instagram, Messenger e Telegram (`separarBotao` em `lib/channels/diretas/catalogo.ts`).
- **Não dá para fazer:** mensagem a quem apenas começou a seguir. É teste fechado da Meta, fora da API pública.
- **Não medido com conta real.** Telas: `evidence/redes-sociais/comentou-recebe.png` e `evidence/redes-sociais/comentou-recebe-celular.png`.

## Auditoria antes do app da Meta, e agente de suporte forte (31/12/2026)

**Entra na 2.12.0.**

- **Redes sociais, segunda revisão** (código da 2.10.0 e 2.11.0, conferido com a documentação da Meta de out/nov de 2026). Isolamento entre
  empresas, assinatura, volta da autorização e segredos: sem achado. Corrigido, com teste:
  1. As escolhas da PRIMEIRA mensagem a quem comentou iam como resposta rápida, que pode não aparecer nas solicitações de mensagem. Agora
     vão como botão dentro da mensagem (`botoesNaMensagem`), e voltam à forma antiga se a Meta recusar.
  2. Um "ok" digitado no celular podia ser tomado por eco nosso e sumir (`mesmoEnvio`).
  3. O teto do corpo do webhook valia só com `content-length`.
  4. Erro 200 do Instagram agora diz o que ligar no aplicativo.
- **Para criar o app:** roteiro em `docs/chataionline/APP-NA-META.md`. Páginas exigidas, no site: `/privacidade` (seção 2.1) e `/exclusao-de-dados`.
- **Agente de suporte (botão Ajuda):** decisão do dono: o modelo mais forte, porque sai mais barato que contratar. `lib/ajuda/assistente.ts`.
  Lê um retrato da conta (`lib/ajuda/situacao.ts`): conexões, agentes, chatbots, lojas, banco e falhas de envio, só para gerente e
  administrador; nunca conversa, contato, prompt ou chave. Dois guias novos: "O que automatizar em cada tipo de empresa" e "Quando algo não
  funciona". O cache do manual vale uma hora.
- **Agenda no último dia do mês:** o painel de marcação abria num mês sem dia livre (achado pelo e2e em 31/12, 16h53). Abre no seguinte
  (`horariosProntos` em `PainelDeMarcacao.tsx`).
- **Manual em site:** repositório `andrewsmorais/CRM-Manual-`. As telas e os guias saem deste código (`scripts/exportar-manual.ts`).

## Chat de ajuda com opções, guias de marketing e manual ilustrado (01/01/2027)

**Entra na 2.13.0.** Pedido do dono: o cliente abre a Ajuda, diz "sou cabeleireira" e sai com um plano.

- **Seis portas** (`lib/ajuda/assuntos.ts`): estratégia para o negócio, criar agente ou chatbot, marketing, como usar, algo não funciona, elogio
  ou sugestão. Cada uma tem abertura, atalhos e instrução própria (`INSTRUCAO_DO_ASSUNTO`). Quem só escreve também é atendido.
- **Modelo por assunto** (`modelosDoPedido`): troca a regra "Opus nas 25 primeiras" de 31/12. O leve só é barato até 100 mil tokens de
  prompt; `prompt.test.ts` segura o tamanho do manual.
- **Erro sem conserto e elogio** vão por e-mail ao suporte (`aviso-a-equipe.ts`) e aparecem em Admin › Perguntas da ajuda, com filtro por
  assunto (migration 0613). Elogio não gasta IA.
- **Guias de marketing** (`lib/ajuda/manual/marketing.ts`): o assistente e o site do manual leem o mesmo texto.
- **Fotos das telas do manual:** branch `manual/telas` (nunca vai para a main). Cada push nele sobe o CRM no GitHub com uma empresa de
  exemplo e grava as fotos em `manual/telas-fotos`.

## Follow-ups prontos por ramo (01/01/2027)

**Entra na 2.14.0.** Os modelos só eram de clínica. `lib/followup/modelos/ramos.ts` traz 3 por ramo (salão, loja, delivery, serviços,
curso, imobiliária, academia, pet); a galeria (`ModelosDialog.tsx`) pede o ramo antes de listar. Mesmas regras da clínica: sem variável,
sem promessa de preço ou horário, nasce rascunho e a resposta cancela.

## Menu da Ajuda revisto (02/01/2027)

Pedido do dono. Portas: Montar meu atendimento (id `agente`, um passo por mensagem), Plano para o meu negócio (`negocio`), Divulgar um produto
ou serviço (`marketing`), Tirar uma dúvida, Algo não está funcionando, Elogio. O ramo tocado fica no `localStorage` (`ajuda.ramo`) e vai no
pedido (`ramo`). O manual da ajuda passou a explicar "Dias fora da rotina".
- **Agenda:** horário do atendente virou semana com caixas por dia (`components/agenda/DiasDeAtendimento.tsx`). "Intervalo até o próximo" no
  tipo grava `buffer_before_minutes` + `slot_interval_minutes = duração + intervalo` (só `buffer_after` não criava folga: a grade é fixa).
  Google Planilhas não foi feito: a agenda é do próprio sistema e o Google Agenda já sincroniza.

## Agenda de outra plataforma (02/01/2027)

Pedido do dono: o cliente que já tem outro sistema de agendamento liga ele aqui. Já existia: avisar outro sistema (Webhooks com `appointment.*`),
outro sistema marcar aqui (API da agenda com token) e o passo WebHook do chatbot. **Faltava** ler a ocupação de fora e o agente marcar lá.
- Tela `/app/settings/agenda-externa`; código em `lib/agenda/externa/` (`ler.ts` entende iCal e JSON, `sincronizar.ts` lê, `enviar.ts` manda).
- Migration 0614: a ocupação de fora entrou DENTRO de `fn_agenda_ocupacao_google_do_dono`; por isso grade, encaixe, agente e chatbot respeitam.
- Lê a cada 5 min (cron `agenda-externa`) e na hora da pergunta, se a leitura tem mais de 1 min. Falhou: o último retrato continua ocupando.
- Marcar não se repete quando a resposta não chega (evita horário em dobro): vira aviso. Plano: o mesmo de `webhooks` (Impulso).
- Não testado com uma plataforma real. Google Planilhas ficou de fora: planilha não diz na hora se o horário está livre.
