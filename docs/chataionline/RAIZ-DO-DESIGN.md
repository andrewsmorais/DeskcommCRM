# Raiz do design — onde mudar a aparência INTEIRA (não só cor e logo)

> Para o dono: este sistema é open source e muita gente tem o mesmo visual. Mudar só a cor ou a
> logo deixa igual aos outros. Para ficar diferente, a mudança é em camadas. Esta é a lista, da
> mais profunda para a mais rasa. Hoje o visual é o "tema violeta" de 20/10/2026
> (`docs/design/tema-violeta.md`, referência `docs/design/flowdash-reference.json`).
> O redesign novo está ADIADO por decisão do dono (02/12).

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
