# Prova das telas — Pagamentos com mais bancos e links de produto (0592)

Os dois componentes REAIS (`app/app/settings/pagamentos/_form.tsx` e `_links-de-produto.tsx`)
abertos no Chromium (Playwright), com o `app/globals.css` do sistema, em 15/12/2026.

**O que isto é e o que não é:** as ações do servidor foram trocadas por dublês (a sessão não tinha
Supabase Auth/REST — Docker Hub bloqueado), então isto prova a TELA e o que ela faz com as respostas,
não o caminho até o banco. O caminho até o banco é provado pelos testes de unidade e pelo invariante
`tests/invariants/cobranca-pelo-agente-e-server-side.test.ts`.

Medido pela ferramenta (não a olho):
- banco inicial = o escolhido para o agente (Mercado Pago); botão "Salvar";
- trocar para Asaas (conectado, não escolhido) → botão "Salvar e usar este banco";
- InfinitePay → rótulo "Sua InfiniteTag", aviso da confirmação presente, sem campo Ambiente;
- link de produto de outro domínio → recusa com a frase "Este link não é do checkout da plataforma escolhida…";
- celular (390 px): `scrollWidth` 390 = largura da tela, sem rolagem lateral da página;
- nenhum erro no console nem na página.

Fotos: `1-pagamentos-light.png`, `1-pagamentos-dark.png`, `2-infinitepay-light.png`,
`3-link-errado-light.png`, `4-celular-light.png`.
