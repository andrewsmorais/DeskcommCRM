# Criar o aplicativo na Meta: roteiro completo

> Conferido com a documentação da Meta em 31/12/2026. Nenhuma chave entra neste arquivo.
> Antes de começar: CRM e página já atualizados na VPS (a Meta visita os endereços).

## 1. Deixe separado

- [ ] Conta do Facebook com verificação em duas etapas.
- [ ] Portfólio empresarial em business.facebook.com (o app PRECISA pertencer a um; sem isso a opção do login unificado não aparece).
- [ ] Instagram profissional (Comercial ou Criador de conteúdo), dentro desse portfólio, com a Página do Facebook ligada a ele também.
- [ ] No aplicativo do Instagram: "Permitir acesso às mensagens" ligado (Mensagens e respostas a stories › Controles de mensagens).
- [ ] Um segundo Instagram, para testar como cliente. Comentário da própria conta não aciona nada.
- [ ] Ícone de 1024 x 1024: `public/logo.png` do repositório da página já tem esse tamanho.
- [ ] Documento da empresa para a verificação (CNPJ ou MEI, com o nome e o endereço iguais aos do portfólio).

## 2. Criar o app

O passo a passo, com os endereços prontos para copiar, está no CRM em **Admin › Redes sociais**. Em Configurações do app › Básico preencha:

| Campo | Valor |
|---|---|
| Nome do app | ChatAI Online |
| E-mail de contato | suporte@chataionline.io |
| Domínios do app | chataionline.io e crm.chataionline.io |
| Política de Privacidade | https://chataionline.io/privacidade |
| Termos de Serviço | https://chataionline.io/termos |
| Exclusão de dados do usuário | https://chataionline.io/exclusao-de-dados (escolha "URL com instruções") |
| Categoria | Negócios |

## 3. Testar com a sua conta, antes da análise

Marque cada um. O que falhar, anote a mensagem que apareceu.

- [ ] Conexões › Redes sociais › Conectar Instagram: volta como conectada, sem o aviso de Página.
- [ ] Direct do segundo Instagram entra em Conversas e vira card no funil.
- [ ] Responder pelo CRM chega no Instagram, uma vez só.
- [ ] Responder pelo aplicativo do Instagram aparece no CRM, e a IA para naquela conversa.
- [ ] Foto e áudio entram e saem.
- [ ] Chatbots › "Comentou, recebe no direct": comentar a palavra gera a resposta pública e a mensagem com o BOTÃO visível, inclusive de
      uma conta que não segue o seu perfil (chega em "Solicitações").
- [ ] Sem seguir, o link não sai; depois de seguir e tocar no botão, sai.
- [ ] Messenger: mensagem, comentário na Página e resposta.
- [ ] Desconectar e conectar de novo mantém as conversas.

## 4. Pedir a aprovação (para os clientes conectarem a conta deles)

1. Verificação da empresa no portfólio.
2. Análise do app, com **acesso avançado** a: `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`,
   `pages_show_list`, `business_management`; e, para o Messenger, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`,
   `pages_read_user_content`, `pages_manage_engagement`.
3. Para cada permissão, um vídeo da tela mostrando: entrar no CRM, clicar em Conectar, escolher a conta na janela da Meta, e a permissão em uso.
4. Um usuário de teste no CRM para o revisor entrar, sem verificação em duas etapas.
5. Publicar o app (modo Ativo). Sem isso os avisos de mensagem não chegam.

### Textos para colar (em inglês, porque o revisor lê em inglês)

- **instagram_basic:** ChatAI Online is a customer service CRM. We use this permission to show the business which Instagram professional account it connected (username and ID).
- **instagram_manage_messages:** Businesses read and answer the direct messages their customers send them, inside our shared inbox, manually or with an automated assistant they configure.
- **instagram_manage_comments:** When a person comments a keyword chosen by the business, we reply to the comment and send one private reply with the information the person asked for.
- **pages_show_list:** During login the business selects the Facebook Page linked to its account. We list the Pages it shared so we can connect the right one.
- **business_management:** Required dependency of the messaging permissions, used only to access the assets the business selected during login.
- **pages_messaging:** Businesses read and answer Messenger conversations started by their customers, inside our shared inbox.
- **pages_manage_metadata:** We subscribe the connected Page to webhooks so new messages and comments arrive in real time.
- **pages_read_engagement / pages_read_user_content:** We read comments left on the Page posts to detect the keyword chosen by the business.
- **pages_manage_engagement:** We publish the business reply under the comment that triggered the automation.

## 5. Não anunciar antes

Decisão do dono (31/12/2026): redes sociais só entram na página de vendas depois da aprovação.
