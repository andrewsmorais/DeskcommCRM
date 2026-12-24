-- 0602 — Cadastro fácil da API oficial (Embedded Signup da Meta).
--
-- O botão "Conectar com a Meta" de Conexões › API Oficial abre a janela da
-- própria Meta: o cliente entra com o Facebook, escolhe ou cria a conta do
-- WhatsApp Business e o número, e volta com tudo ligado — sem copiar WABA ID,
-- número ou token à mão.
--
-- Para isso a instalação precisa de dois valores PÚBLICOS do app da Meta: o ID
-- do app (vai para o navegador no FB.init) e o ID da configuração do Login do
-- Facebook para Empresas (vai no FB.login). Nenhum dos dois é segredo — o App
-- Secret continua cifrado em `app_secret_encrypted` e não sai do servidor.
--
-- Colunas de texto simples, opcionais: sem elas o botão não aparece e a conexão
-- manual segue igual. O `.env` (META_APP_ID / META_EMBEDDED_SIGNUP_CONFIG_ID)
-- continua valendo como reserva.
alter table public.platform_meta_app add column if not exists app_id text;
alter table public.platform_meta_app add column if not exists embedded_signup_config_id text;

comment on column public.platform_meta_app.app_id is
  'ID do app da Meta (público): vai ao navegador no FB.init do cadastro fácil. Vazio = usa META_APP_ID do .env.';
comment on column public.platform_meta_app.embedded_signup_config_id is
  'ID da configuração do Login do Facebook para Empresas (público), do tipo "WhatsApp Embedded Signup". Vazio = usa META_EMBEDDED_SIGNUP_CONFIG_ID do .env; sem nenhum dos dois o botão "Conectar com a Meta" não aparece.';

-- A API oficial passa a ser EXTRA cobrado à parte (decisão do dono, 24/12/2026):
-- o dono da plataforma liga `api_oficial` na organização, em Admin ›
-- Organizações, e só então ela conecta o número oficial. A trava aceita o valor novo.
alter table public.subscriptions
  drop constraint if exists subscriptions_extras_conhecidos;
alter table public.subscriptions
  add constraint subscriptions_extras_conhecidos
  check (extras <@ array['prospeccao','ligacoes','nota_de_voz','api_oficial']::text[]);
