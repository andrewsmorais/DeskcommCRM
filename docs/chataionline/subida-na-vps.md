# Subida do ChatAI Online na VPS — guia do dono

Escrito em 02/12/2026 para a versão **v2.0.0**. Linguagem simples de propósito: quem roda é o dono.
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
| `SENTRY_DSN` | opcional: a chave do seu Sentry, para receber os erros | painel do Sentry |
| `APP_NAME`, `APP_LOGO_URL`, `APP_ACCENT_HEX` | marca (nome, logo, cor `#rrggbb`) | só sementes: depois da primeira leitura o que vale é a tela **/admin/marca** |
| `VOIP_TRUNK_COMPARTILHADO` | `ligado` **somente** se várias empresas ligam pelo tronco SIP do servidor | se você não usa telefonia, não coloque |

**Não vão no `.env`:**
- A chave Anthropic do chat de ajuda: cole em **Admin › Instalação › Ajuda e suporte**, já com o sistema no ar.
- As chaves do Asaas e as variáveis da página de vendas: são de outro lugar (o `.env` da página de vendas).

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

## Se algo der errado

- **Voltar atrás:** `bash hostgator-setup-kit/restore.sh backups/db-DATA.sql.gz` (pede para você digitar `RESTAURAR`).
  Isto sobrescreve o banco atual com o do backup.
- **Ver o que o app diz:** `docker compose logs --tail=50 app` (com os dois arquivos de compose, se for proxy próprio).
- **Atualização pela tela (Admin › Sistema):** só instala versão **publicada** e só volta para a versão de onde veio.
  Na primeira volta ela descobre a origem pelo histórico do git; se não achar, ensina o comando do terminal
  (`bash hostgator-setup-kit/update.sh --to <versão> --force`).
- **Depois de atualizar:** a rotina `contact-names` passa a preencher o nome da agenda do celular aos poucos
  (5 contatos a cada 10 minutos). Ela só funciona se o número tiver a opção de guardar o histórico ligada no WhatsApp.
