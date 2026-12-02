# Itens que precisam de teste fora da auditoria (10)

Estes pontos têm um caminho claro no código, mas um fato que decide se a falha existe mora fora do repositório: o Asaas, a instalação real, o Supabase de produção ou o proxy. **Não têm gravidade atribuída**: ainda não são falhas confirmadas, e também não foram descartados.

> **Atualização de 30/11/2026:** V6, V9 e V10 foram provados num banco de teste e **se confirmaram**. Os três já foram corrigidos (migrations 0574, 0575 e 0576, com o teste `tests/invariants/itens-validados-auditoria-21-11.test.ts`). Continuam pendentes os outros 7 (V1 a V5, V7 e V8), que dependem do Asaas Sandbox, do `.env` da página de vendas ou de uma instalação de teste.

Regras para qualquer teste daqui:
- **Asaas: só no Sandbox, nunca em produção.**
- Conta, e-mail, cartão e CPF/CNPJ de teste. Nada de dado de cliente real.
- Apague no fim as linhas de teste (fontes, leads, assinaturas).

Sinais: 🧪 = dá para provar num Postgres de teste com `pnpm test:db` (o plano local do registro) · 🔑 = só você consegue (conta do Asaas, `.env` de produção, painel do Supabase).

---

## Grupo A — Conferir no `.env` e no painel (rápido, só leitura)

### V1 · Limite compartilhado do checkout sem ORIGEM_CARTAO_CABECALHO · registro: `protecao-do-checkout.ts`
- **Dúvida:** sem a variável `ORIGEM_CARTAO_CABECALHO`, uma única pessoa anônima pode gastar o limite compartilhado do checkout e bloquear todas as compras (na simulação: 120 requisições inválidas, e a próxima compra legítima por Pix levou 429).
- **O que fazer 🔑:** conferir se `ORIGEM_CARTAO_CABECALHO` está no `.env` de produção da página de vendas (por exemplo `x-real-ip` atrás do Traefik). Sinal rápido: o checkout por cartão só funciona em produção quando ela está definida; sem ela, o `tokenize-card` responde 503 "Pagamento com cartão indisponível".
- **Se estiver definida:** o risco some.

### V2 · Captcha (Turnstile) do checkout · registro: `tokenize-card/route.ts`
- **Dúvida:** o cartão e o cadastro anônimos fazem trabalho pago na sua conta do Asaas, limitados só por um contador em memória por IP, com o captcha desligado por padrão. Cadeias de IPv6 de um mesmo bloco passam como IPs diferentes.
- **O que fazer 🔑:**
  1. No `.env` de produção da página, ver se `TURNSTILE_SECRET_KEY` está definida e se o build tem `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
  2. **No Sandbox do Asaas:** tokenizar o cartão de teste documentado como recusado. Se vier erro, a rota funciona como "testador de cartão"; se vier token, o Asaas não consulta o banco emissor.
  3. Com o gerente de contas do Asaas: perguntar se existe autorização de valor zero ou tarifa por tokenização, cliente, assinatura ou cobrança Pix pendente.

---

## Grupo B — Testar no Asaas Sandbox

### V3 · CPF/CNPJ pré-reivindicado · registro: `asaas/client.ts` (`findOrCreateCustomer`)
- **Dúvida:** o cadastro anônimo no checkout acha o cliente do Asaas pelo CPF/CNPJ digitado, sem provar que é dono. Alguém poderia "reservar" o CNPJ de uma empresa antes dela, e bloquear ou redirecionar a assinatura dela depois.
- **O que fazer 🔑 (Sandbox):** criar o cliente A (CNPJ de teste X) por `POST /v3/customers`; chamar `GET /v3/customers?cpfCnpj=X` e confirmar que A volta; criar o cliente B com o mesmo CNPJ e anotar qual vem em `data[0]`; criar uma assinatura Pix em A e olhar no histórico de notificações do Sandbox para qual e-mail foi o aviso da cobrança.

### V4 · Teste grátis repetido com o mesmo cartão · registro: `teste-gratis.ts`
- **Dúvida:** a elegibilidade ao teste de 7 dias depende só do CPF/CNPJ digitado. O mesmo cartão, com CPFs diferentes, poderia repetir o teste grátis.
- **O que fazer 🔑 (Sandbox):** tokenizar o mesmo cartão de teste com os mesmos dados sob dois clientes com CPFs válidos diferentes; criar duas assinaturas de cartão com `nextDueDate` em hoje + 7 dias e ver se o Asaas aceita as duas sem recusa nem alerta de fraude; apagar uma como o cancelamento do CRM faz e confirmar que não houve cobrança.
- **Contexto:** conferir também se `TURNSTILE_SECRET_KEY` está definida em produção (atrito para quem repete).

---

## Grupo C — Testar no banco e na instalação (dá para provar num banco de teste)

### V5 · Cadastro com e-mail já "confirmado" · registro: `create-payment/route.ts`
- **Dúvida:** o checkout cria uma conta já confirmada, com a senha escolhida por quem digitou, para qualquer e-mail digitado (possível "tomada de conta antes de existir"). Em teste local o dono real do e-mail recebe 409 `conta_existente`.
- **O que fazer 🔑:** num projeto Supabase de teste descartável, com a mesma versão do GoTrue e o Google habilitado: criar a conta pelo checkout com o e-mail de teste X e a senha P; entrar no CRM com uma conta Google de teste de X; olhar em `auth.identities` se as identidades `google` e `email` ficam no mesmo `user_id` e se entrar com X e P continua funcionando; repetir depois de uma redefinição de senha de X, e tentar um refresh token da sessão P anterior à redefinição.
- Separadamente, conferir no painel do Supabase de produção se o provedor Google está ligado.

### V6 · Leitor lê o endereço secreto das fontes · registro: `webhook_sources`
- **Dúvida:** a tela e a API de fontes só deixam gerente ver o `path_token`, mas a política do banco libera para qualquer membro da empresa (inclusive leitor), sem restrição de coluna. Nas fontes de loja sem segredo, o token sozinho autoriza avisos de venda.
- **O que fazer 🧪🔑:**
  - 🧪 No `tests/invariants`, com `pnpm test:db`: depois de `seedGov()`, inserir como service role uma fonte da `GOV_ORG` com `path_token` de teste e contar como `GOV_VIEWER`. Hoje o esperado é 1. Depois do conserto (política exigindo gerente, ou `revoke` da coluna) deve dar 0, enquanto `GOV_MANAGER` continua vendo 1.
  - 🔑 Numa instalação de teste: logar como leitor de uma empresa de teste com uma fonte, pegar o token da sessão e chamar `GET <SUPABASE_URL>/rest/v1/webhook_sources?select=name,path_token` com `apikey` e `Authorization: Bearer`. Qualquer linha com `path_token` confirma. Gire ou apague a fonte de teste depois.

### V7 · Corpo de aviso sem limite de tamanho · registro: rota de captação
- **Dúvida:** a rota grava o corpo bruto do aviso, de qualquer tamanho, em várias cópias no banco compartilhado, parte delas sem prazo de expiração. O limite do gateway (Supabase cloud ou Kong) decide quanto realmente chega.
- **O que fazer 🔑:** numa instalação de teste com a mesma topologia de produção (mesmo proxy e mesmo plano do Supabase), enviar **um** corpo de 9 MiB em formulário a um token de teste e conferir (a) o status HTTP pelo proxy real; (b) `octet_length(raw_body)` da linha mais nova de `webhook_events_log` e `pg_column_size(custom_fields)` do lead criado; (c) a cota de disco do plano e o comportamento ao estourar. Uma linha de cerca de 9 MB confirma que não há teto. Apagar o lead e o log de teste depois.

### V8 · Cliques anônimos sem teto e sem prazo · registro: `rastreio` / `anuncios`
- **Dúvida:** cada GET anônimo de rastreio ou da página de destino cria uma linha permanente em `meta_ads_click_refs`, com limite só por (link, IP exato) e sem expurgo. O tamanho real em disco não foi medido.
- **O que fazer 🔑 (só leitura):** (a) ver o limite de tamanho do banco da instalação e o que acontece ao estourar; (b) ver se algum CDN, WAF ou middleware do Traefik limita `/api/v1/rastreio/*` e `/api/v1/anuncios/*`, e se o proxy de borda substitui um `X-Forwarded-For` falso (mande uma requisição com cabeçalho falso a um link de teste e compare o IP registrado); (c) rodar `select count(*), count(*) filter (where matched_at is null), pg_size_pretty(pg_total_relation_size('public.meta_ads_click_refs'))` nas duas tabelas de cliques.
- **Observação:** é o mesmo assunto do reforço "apagar cliques sem contato depois de um tempo" listado no relatório.

### V9 · "Permissões avançadas" do Escala ligadas em qualquer plano · registro: `permissoes-avancadas`
- **Dúvida:** o recurso Escala (esconder telefone, interface por membro) pode ser ligado num plano Essencial, gravando `user_organizations` direto pela API do banco.
- **O que fazer 🧪🔑:**
  - 🧪 Caso novo em `tests/invariants` com `pnpm test:db`: empresa com assinatura Essencial ativa, admin U e agente V; como U autenticado, `update user_organizations set ocultar_telefone = true where ...` e ver se vai.
  - 🔑 Numa empresa Essencial de teste: `PATCH /rest/v1/user_organizations?id=eq.<membro agente>` com `{"ocultar_telefone":true}`, chave anon e a sessão do admin; depois entrar como esse agente e ver se os telefones aparecem mascarados.

### V10 · Cota de usuários não conta quem é movido de empresa · registro: migration 0563
- **Dúvida:** o gatilho da cota do plano (0563) não conta linhas que chegam numa empresa por mudança só da coluna `organization_id`. Um admin com duas empresas poderia passar membros para uma empresa Essencial acima do limite.
- **O que fazer 🧪🔑:**
  - 🧪 Caso novo em `tests/invariants` com `pnpm test:db` (Postgres 15 ou 16): empresas A (sem assinatura) e B (Essencial ativa); usuário U admin nas duas; usuários X1 a X3 sem vínculo; como U autenticado, mover vínculos de A para B por `update` só de `organization_id` e comparar a contagem com o limite do plano.
  - 🔑 Numa instalação de teste com `EXIGIR_ASSINATURA=true`: `PATCH /rest/v1/user_organizations?id=eq.<vínculo na empresa de origem>` com `{"organization_id":"<empresa Essencial>"}`; depois ver em Configurações › Plano e cobrança da empresa Essencial se aparecem usuários acima do limite e se o membro movido entra nela.

---

### V11 · Contas e empresas criadas antes de qualquer pagamento, sem limpeza · registro: `create-payment` (novo em 01/12/2026)
- **Dúvida:** no cadastro novo, o checkout cria a conta, a empresa e o funil padrão antes de o Asaas confirmar qualquer coisa. Pix ou boleto que ninguém paga deixam a empresa parada para sempre (não há limpeza). Quantas uma pessoa anônima consegue criar depende só do limite por IP e do captcha.
- **O que fazer 🔑:** conferir no `.env` de produção da página de vendas se `ORIGEM_CARTAO_CABECALHO` e `TURNSTILE_SECRET_KEY` estão definidas (é a mesma conferência do V1 e do V2). Sem o cabeçalho, o balde único deixa cerca de 17 mil empresas por dia; com ele, 5 por IP a cada 10 minutos; sem o Turnstile, não há prova de humano.
- **Decisão sua, se quiser:** apagar empresas anônimas que nunca pagaram depois de um prazo. Isso apaga dados, então não foi feito sem você decidir.

---

## Resumo do que é seu

| Onde | Itens |
|---|---|
| Conferir `.env` / painel (rápido) | V1, V2 (parte 1), V11 |
| Asaas **Sandbox** | V2 (partes 2 e 3), V3, V4 |
| Instalação ou projeto Supabase de teste | V5, V6, V7, V8, V9, V10 |
| Dá para provar com `pnpm test:db` (posso fazer, com o Opus) | V6, V9, V10 |

Quando você tiver o resultado de cada um, me conte e eu transformo em "confirmado e corrigido" ou "descartado", com teste.
