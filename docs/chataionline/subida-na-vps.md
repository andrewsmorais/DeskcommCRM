# Subida do ChatAI Online na VPS — guia do dono

Escrito em 02/12/2026 para a versão **v2.0.0** (armadilhas da primeira subida acrescentadas no fim). Linguagem simples de propósito: quem roda é o dono.
Todos os comandos abaixo são para copiar e colar **dentro da VPS**, na pasta da instalação.
**Nunca cole chave, senha ou segredo no chat com o Claude.** Digite-os só no arquivo `.env`, dentro da VPS.

---

## Antes de entrar na VPS (no seu computador)

1. No GitHub, abra o seu perfil › **Packages**. Para cada um destes pacotes, entre em *Package settings* e
   confira se a visibilidade é **Public**; se estiver *Private*, mude:
   `deskcommcrm`, `deskcomm-worker`, `deskcomm-scheduler`, `deskcomm-voice-agent`.
   (Pacote novo nasce privado, e a VPS não consegue baixar pacote privado.)
2. Junte, num lugar seu fora do chat, o que o `.env` vai pedir (tabela da próxima seção).

---

## O que você preenche no `.env`

O instalador já gerou a maior parte das 104 variáveis do arquivo. **Só estas são suas.** Em cada uma:
se a linha já existe no `.env`, troque o valor; se não existe, acrescente no fim do arquivo.

| Variável | O que colocar | Onde conseguir |
|---|---|---|
| `EXIGIR_ASSINATURA` | `true` | Sem isso, plano vencido e recurso fora do plano **não são barrados**. |
| `RESEND_API_KEY` | a chave da Resend | painel da Resend › API Keys |
| `RESEND_FROM_EMAIL` | `suporte@chataionline.io` | o domínio precisa estar **verificado** na sua conta Resend; senão todo envio é recusado |
| `SUPPORT_EMAIL` | e-mail de suporte que o cliente vê | você escolhe |
| `SUPPORT_WHATSAPP` | WhatsApp de suporte, só dígitos com país e DDD (ex.: `5511999999999`) | você escolhe |
| `OPENAI_API_KEY` | a chave da OpenAI que **todos os agentes dos clientes** usam | painel da OpenAI. O cliente nunca a vê; só você, no Painel do dono. |
| `PLATAFORMA_IA_PROVEDOR` / `PLATAFORMA_IA_MODELO` | `openai` e o modelo (o padrão do arquivo é `gpt-5.4-nano`) | só mude se quiser outro modelo |
| `INTERNAL_SECRET` | um segredo **novo** (ver abaixo) | gerado na VPS |
| `WAHA_WEBHOOK_REQUIRE_SIGNATURE` | `true` só se o WAHA assina as entregas | o padrão `false` serve se você não sabe |
| `SENTRY_DSN` | opcional: a chave do seu Sentry. **Vazio = o sistema manda erros anonimizados para o Sentry da comunidade** (o log do app avisa). Para não mandar nada: `SENTRY_DSN=off` | painel do Sentry |
| `SUPABASE_DB_URL` | a conexão com o banco pelo **Session pooler** (host `…pooler.supabase.com`, porta 5432). A conexão "direta" usa IPv6 e a VPS só tem IPv4 | Supabase › Connect › Session pooler. O nome da variável tem de ser exatamente este |
| `ASAAS_API_KEY` | a chave da Asaas, **entre aspas simples**: `ASAAS_API_KEY='$aact_...'` (a chave começa com `$`) | painel da Asaas › Integrações |
| `WAHA_API_KEY` e `WAHA_API_KEY_SHA512` | **um par**: a segunda é o SHA-512 da primeira. Se não bater, o WhatsApp aparece como `down` / `credencial_recusada` na saúde (ver "Armadilhas") | gerados pelo instalador; não troque só uma |
| `IMPERSONATE_COOKIE_SECRET` | 32 caracteres ou mais (`openssl rand -hex 32`). Sem ele, o suporte não consegue "entrar como o cliente" (erro 503) | gerado na VPS |
| `APP_NAME`, `APP_LOGO_URL`, `APP_ACCENT_HEX` | marca (nome, logo, cor `#rrggbb`) | só sementes: depois da primeira leitura o que vale é a tela **/admin/marca** |
| `VOIP_TRUNK_COMPARTILHADO` | `ligado` **somente** se várias empresas ligam pelo tronco SIP do servidor | se você não usa telefonia, não coloque |

**Não vão no `.env`:**
- A chave Anthropic do chat de ajuda: cole em **Admin › Instalação › Ajuda e suporte**, já com o sistema no ar.
- As variáveis da **página de vendas** (`ASAAS_API_KEY`, `ASAAS_WEBHOOK_SECRET` etc.) ficam no `.env.local` dela
  (pasta `chatai-landing`), não no do CRM. A chave da Asaas precisa estar nos dois, cada um no seu formato (ver "Armadilhas").

### Trocar o `INTERNAL_SECRET` (faça ANTES de gerar códigos de recuperação)

O antigo apareceu num print. Trocar **depois** de gerar os códigos de recuperação da verificação em duas etapas
invalida esses códigos, por isso a troca vem primeiro.

```
openssl rand -hex 32
```

Copie a linha que aparecer, abra o `.env` com `nano .env`, troque o valor de `INTERNAL_SECRET=` por ela,
salve (Ctrl+O, Enter) e saia (Ctrl+X). Não cole esse valor em nenhum chat.

Depois de atualizar, quem já tinha a verificação em duas etapas precisa **gerar códigos de recuperação novos**
em Configurações › Segurança. (A migration 0527 apaga os antigos, que nunca funcionaram.)

---

## O dia da subida, na ordem

> Os comandos do `update.sh` já escolhem sozinhos os arquivos de compose certos para o seu servidor
> (`dc()` em `hostgator-setup-kit/_common.sh`). Só quando você for rodar `docker compose` **na mão** é que
> valem os **dois** arquivos (ver o passo 5).

**1. Entrar na VPS e achar a pasta.**
```
ssh SEU_USUARIO@IP_DA_VPS
docker compose ls
```
Entre na pasta que aparece na coluna `CONFIG FILES`: `cd /caminho/da/pasta` (sem o nome do arquivo no fim).

**2. Conferir de onde a VPS puxa o código.**
```
git remote -v
```
Tem de mostrar `github.com/andrewsmorais/DeskcommCRM`. Se mostrar outro endereço, **pare** e fale com o Claude.

**3. Fazer o backup** (e guardar uma cópia fora da VPS).
```
bash hostgator-setup-kit/backup.sh
ls -lh backups/ | tail -5
```
Devem aparecer `db-DATA.sql.gz` e `waha-DATA.tgz`. Linha amarela dizendo que o snapshot do WhatsApp saiu **vazio**
significa que o banco foi salvo mas o pareamento não: avise o Claude antes de seguir. Para copiar para o seu
computador, rode **no seu computador**:
```
scp SEU_USUARIO@IP_DA_VPS:/caminho/da/pasta/backups/db-*.sql.gz ./
```

**4. Preencher o `.env`** (tabela acima) com `nano .env`.

**5. Atualizar.**
```
bash hostgator-setup-kit/update.sh
```
Ele faz sozinho: backup, baixa a **v2.0.0** pelo número da versão, aplica o banco (até a migration **0576**),
troca as imagens e confere se o app respondeu. Se o aviso disser que a imagem não existe ou é privada, volte ao
"Antes de entrar na VPS", item 1.

Se alguma vez precisar subir **na mão** numa VPS que já tem proxy próprio (Hostinger, Coolify, Dokploy…),
leve os dois arquivos, sempre:
```
docker compose -f docker-compose.prod.yml -f docker-compose.traefik.yml --env-file .env up -d app
```
Omitir o `-f docker-compose.traefik.yml` faz o domínio responder **404** com o contêiner "saudável".

**6. Conferir que o domínio responde 307 (e não 404).**
```
curl -s -o /dev/null -w '%{http_code}\n' https://SEU_DOMINIO_DO_CRM/
```
O esperado é `307` (redireciona para o login). `404` = o proxy não enxerga o contêiner (arquivo de compose
faltando). `502`/`503` = o app ainda está subindo: espere um minuto e repita.

**7. Conferir pela tela.** Entre no CRM no navegador, faça login, abra **Conversas**, **Configurações › Segurança**
e **/admin** (Painel do dono). Se algo parecer estranho, mande o print para o Claude.

**8. Só depois:** subir a página de vendas nova (ramo `chataionline/escala-no-checkout`). Ela grava colunas da
migration 0562, que só existem depois do passo 5.

---

## Armadilhas que apareceram na primeira subida (02/12/2026)

Cada uma já custou tempo. Todas têm comando para conferir.

1. **Saúde `unhealthy` com `waha: down / credencial_recusada`.** O par `WAHA_API_KEY` / `WAHA_API_KEY_SHA512` não bate.
   Refaça o par (sem mostrar nada na tela) e recrie os serviços:
   ```
   K=$(openssl rand -hex 24); sed -i "s|^WAHA_API_KEY=.*|WAHA_API_KEY=$K|; s|^WAHA_API_KEY_SHA512=.*|WAHA_API_KEY_SHA512=$(printf '%s' "$K" | openssl dgst -sha512 -hex | awk '{print $NF}')|" .env
   docker compose -f docker-compose.prod.yml up -d --force-recreate waha app worker scheduler
   ```
   Depois: `curl -s https://SEU_DOMINIO_DO_CRM/api/v1/health` — o esperado é `"status":"healthy"`.
2. **Todos os domínios saem do ar de uma vez, com o Caddy reiniciando.** O `Caddyfile` ficou com o mesmo endereço
   definido duas vezes (`ambiguous site definition`). Veja com
   `docker compose -f docker-compose.prod.yml logs --tail=15 caddy`. Conserto: volte ao original com
   `git checkout -- Caddyfile`, acrescente o bloco da página de vendas **uma única vez**, confira com
   `grep -c '^chataionline.io' Caddyfile` (tem de dar `1`) e recrie só o Caddy:
   `docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps caddy`.
3. **O bloco da página de vendas no `Caddyfile` é edição local.** O `update.sh` troca de versão com `git checkout`,
   que recusa trocar um arquivo alterado. Antes de atualizar: `git checkout -- Caddyfile`; depois de atualizar,
   acrescente o bloco de novo (passo 2 acima).
4. **Chave que começa com `$` no `.env.local` da página de vendas.** O Next.js lê `$aact_…` como uma variável vazia e a
   chave vira `::`. Escreva com uma barra antes de cada `$`: `ASAAS_API_KEY=\$aact_…\$aach_…` (no `.env` do CRM, que o
   Docker lê, o certo são aspas simples). Confira sem mostrar a chave:
   `sed -n 's/^ASAAS_API_KEY=\(.\{0,3\}\).*/\1/p' /root/chatai-landing/.env.local` — tem de aparecer `\$a`.
   Depois reinicie a página: `pm2 restart chatai-landing`.
5. **Colar comando no terminal da Hostinger põe `^[[200~` na frente e quebra o comando.** Digite uma vez, por sessão:
   `bind 'set enable-bracketed-paste off'`. O terminal pode cair sozinho; os comandos desta página são seguros de repetir.
6. **A atualização parava no fim com "REGRAS DE ISOLAMENTO AUSENTES" (8 regras de `honorarios_*`) e deixava o CRM parado.**
   Era alarme falso (módulo de honorários não instalado), consertado na **v2.0.1**. Na v2.0.0 o banco estava íntegro.
7. **Prints.** Antes de enviar qualquer print, confira que não há chave, senha ou conexão visível. Se aparecer, a chave
   deve ser trocada. Para conferir uma variável sem mostrar o valor, use só o nome ou o tamanho:
   `grep -c '^NOME=.' .env` ou `awk -F= '/^NOME=/{print length($2)}' .env`.

---

## Se algo der errado

- **Voltar atrás:** `bash hostgator-setup-kit/restore.sh backups/db-DATA.sql.gz` (pede para você digitar `RESTAURAR`).
  Isto sobrescreve o banco atual com o do backup.
- **Ver o que o app diz:** `docker compose logs --tail=50 app` (com os dois arquivos de compose, se for proxy próprio).
- **Atualização pela tela (Admin › Sistema):** só instala versão **publicada** e só volta para a versão de onde veio.
  Na primeira volta ela descobre a origem pelo histórico do git; se não achar, ensina o comando do terminal
  (`bash hostgator-setup-kit/update.sh --to <versão> --force`).
- **Depois de atualizar:** a rotina `contact-names` passa a preencher o nome da agenda do celular aos poucos
  (5 contatos a cada 10 minutos). Ela só funciona se o número tiver a opção de guardar o histórico ligada no WhatsApp.

---

## Atualizar para a 2.2.0 (design novo, tela Início, agente didático, rodapé das campanhas)

Escrito em 10/12/2026. A VPS está na **2.1.0**. Modelo recomendado para acompanhar estes passos: **Sonnet 5.5, esforço médio**.
Nada no `.env` muda nesta versão. O banco ganha as migrations **0578 a 0584**; o `update.sh` aplica sozinho.

**1. Entrar e preparar o terminal.**
```
ssh root@IP_DA_VPS
bind 'set enable-bracketed-paste off'
cd /root/DeskcommCRM
```

**2. Backup** (o `update.sh` também faz, mas este fica na sua mão).
```
bash hostgator-setup-kit/backup.sh
ls -lh backups/ | tail -3
```

**3. Guardar e desfazer as edições locais.** O `update.sh` troca de versão com `git checkout`, que recusa arquivo alterado.
```
git status --short
cp Caddyfile /root/Caddyfile.antes-da-2.2.0
git checkout -- Caddyfile docker-compose.prod.yml
```
(Se o `git status` não listar nenhum dos dois, o `checkout` não faz nada — tudo bem.)

**4. Atualizar.**
```
bash hostgator-setup-kit/update.sh
```
Ele baixa a **v2.2.0**, aplica o banco, troca as imagens e confere o app. Espere a última linha verde.

**5. Devolver o bloco da página de vendas ao Caddy** (só se ele existia no passo 3).
```
diff /root/Caddyfile.antes-da-2.2.0 Caddyfile
```
Se aparecer o bloco `chataionline.io { … }` só no arquivo antigo: `cp /root/Caddyfile.antes-da-2.2.0 Caddyfile`, confira
com `grep -c '^chataionline.io' Caddyfile` (tem de dar `1`) e recrie só o Caddy:
```
docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps caddy
```

**6. Conferir que está no ar.**
```
curl -s -o /dev/null -w '%{http_code}\n' https://SEU_DOMINIO_DO_CRM/
curl -s https://SEU_DOMINIO_DO_CRM/api/v1/health | head -c 200; echo
```
Esperado: `307` e `"status":"healthy"`.

**7. A cor do design novo.** Abra **/admin/marca**. Se houver uma cor de destaque gravada, ela continua mandando
(regra da marca própria). Para ver o roxo `#432dd7` do design, deixe o campo de cor **vazio** ou ponha `#432dd7`, e salve.

**8. Conferir pela tela.**
- Entra e cai na **Início**, com os números do mês; a coluna de ícones aparece à esquerda e as pílulas no topo.
- Na Início, **Ver o funil** abre os Funis.
- Sol e lua no alto da coluna trocam o tema claro/escuro.
- **Agente de IA › Agentes ›** abra um agente: os quadros **Jeito de falar** e **Quando mandar o link** aparecem acima das instruções.
- **Campanhas › Configuração**: o quadro **Rodapé para deixar de receber** aparece ligado, com "Para não receber mais
  mensagens, responda SAIR". Ao criar uma campanha, esse texto aparece embaixo da mensagem.
- No celular: idioma e tema ficam no pé do menu (☰).
- **Conexões**: o QR code do WhatsApp aparece para um número novo.
- Mande um print se algo parecer estranho (sem chave ou senha na tela).

**Se der errado:** `bash hostgator-setup-kit/update.sh --to v2.1.0 --force` volta para a versão anterior; o banco novo
continua compatível (as colunas novas só são ignoradas). Para voltar também o banco: `bash hostgator-setup-kit/restore.sh backups/db-DATA.sql.gz`.
