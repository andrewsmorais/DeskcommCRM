# Raiz do design — onde mudar a aparência INTEIRA (não só cor e logo)

> Para o dono: este sistema é open source e muita gente tem o mesmo visual. Mudar só a cor ou a
> logo deixa igual aos outros. Para ficar diferente, a mudança é em camadas. Esta é a lista, da
> mais profunda para a mais rasa. Hoje o visual é o "tema violeta" de 20/10/2026
> (`docs/design/tema-violeta.md`, referência `docs/design/flowdash-reference.json`).
> **Design novo aplicado em 09/12/2026** (decisão do dono): a referência é o painel "Finexy" que ele
> mandou em foto, com o laranja trocado pelo roxo `#432dd7`, nos temas claro e escuro. Prévia aprovada no
> canvas "Design novo do CRM". O que mudou, camada por camada, está na tabela abaixo (coluna "Hoje").

| Camada | Onde fica | O que muda |
|---|---|---|
| 1. Tokens | `app/globals.css` (`:root`, `[data-theme=light]`, `[data-theme=dark]`) | cores, raios (`--radius-*`), espaços, sombras, `--flow-*` (menu, cartão, foco) |
| 2. Ponte para as classes | `app/globals.css`, bloco `@theme inline` | liga token às classes do Tailwind; trocar o nome quebra tudo |
| 3. Fontes | `app/layout.tsx` + `app/fonts/` | hoje Plus Jakarta Sans e Manrope; há outras 8 já no repositório |
| 4. Peças básicas | `components/ui/` (21 arquivos: botão, cartão, campo, tabela...) | forma de cada peça; todas as telas herdam |
| 5. Moldura | `components/shell/` (`Sidebar`, `TopBar`, `MobileSidebar`) | menu lateral, cabeçalho, onde ficam as coisas |
| 6. Telas de entrada | `app/(public)/` (login, cadastro) | primeira impressão |
| 7. Marca | `lib/branding/` e Admin › Marca | só logo, nome e cor de destaque (o banco manda, não o `.env`) |

**Regra de ouro:** para mudar a FORMA do sistema, mexa nas camadas 1 a 5. A camada 7 só troca
logo e cor. Os tokens de `globals.css` são vigiados por `tests/unit/tailwind-tokens.test.ts` e
a régua do produto por `lib/branding/regua-do-produto.ts` (gerada do CSS): mude o CSS, rode os
testes, regenere a régua.

Regras da casa de design: `docs/design-system/README.md` (a doc vence o código em conflito).

## Design de 09/12/2026 — o que mudou em cada camada

| Camada | Hoje |
|---|---|
| 1. Tokens | fundo `#f2f2f2`, cartão branco, bloco interno `#f5f5f5`, texto `#1a1a1a`, cinza `#6b6b6b`; rampa roxa com o 600 em `#432dd7`; **tinta** (`--color-ink`) preta no claro e quase branca no escuro; escuro em `#111114`/`#1a1a1f`/`#232329`. |
| 3. Fonte | Inter (`app/fonts/inter-100-900-latin.woff2`, `--font-inter`). |
| 4. Peças | botão principal = tinta em pílula; `secondary` = pílula cinza; cartão com cantos de 22px e sem borda; campo com 12px. |
| 5. Moldura | **topo** com pílulas soltas: marca (`MarcaDoMenu`), empresa, **telas da seção aberta** (`components/shell/PaginasDaSecao.tsx`, o `nav` "Navegação principal") e ações + pessoa; **coluna de ícones** à esquerda (`components/shell/TrilhoDoMenu.tsx`, o `nav` "Seções do menu"): sol/lua, uma pílula por seção e sair. Qual seção está aberta: `lib/navigation/secao-ativa.ts`. Altura do topo numa medida só: `--altura-do-topo`. |
| Tela Início | `/app/inicio` — `app/app/inicio/page.tsx` lê (`lib/inicio/resumo.ts`, sessão + RLS) e `_components/PainelDoInicio.tsx` desenha. Contas de mês no fuso da empresa em `lib/inicio/periodo.ts`. Só leitura: nenhum número inventado. |

Nenhuma tela saiu: a coluna de ícones + as pílulas mostram exatamente o que a lista lateral mostrava
(quem decide continua sendo `sidebarGroups()`). A lista inteira segue na gaveta do celular
(`MobileSidebar` → `SidebarContent`). Entrou uma tela, a Início, que só junta o que as outras já mostram.
O "Recolher menu" deixou de existir no computador: a coluna já é só ícones.
