"use client";

import { LogotipoDoProduto, SimboloDoProduto } from "@/components/branding/MarcaDoProduto";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { DEFAULT_APP_NAME, marcaEhADoProduto } from "@/lib/branding";
import { useMarcaDaInstalacao } from "@/lib/branding/contexto";
import { cn } from "@/lib/utils";

/**
 * A marca da casca: logo do produto, logo enviado pela instalação/organização,
 * ou o nome escrito. Saiu de dentro do `SidebarContent` quando a barra lateral
 * virou coluna de ícones (design de 09/12/2026) e a marca subiu para a pílula do
 * topo — os dois lugares (topo no computador, gaveta no celular) desenham a MESMA
 * decisão, e a decisão mora num lugar só.
 *
 * `collapsed` = só o símbolo (ou a inicial), para espaço estreito.
 */
export function MarcaDoMenu({ collapsed }: { collapsed: boolean }) {
  const { activeOrg } = useAuth();
  const brand = useMarcaDaInstalacao();
  /**
   * O CONSUMIDOR do nome por organização.
   *
   * Sem ele, `settings.branding.app_name` seria campo decorativo: medido, o nome
   * da org não aparece em lugar nenhum da casca para o cliente típico de um
   * revendedor — o único leitor é o `TenantSwitcher`, e ele devolve `null` com
   * uma organização só.
   *
   * A marca da INSTALAÇÃO continua embaixo: a organização que não definiu nome
   * vê exatamente o que via antes. O que mudou é POR ONDE ela chega — era
   * `branding()`, que no navegador lê `window.__PUBLIC_ENV__` e no servidor lê
   * `process.env`, e essas duas fontes passaram a divergir quando o layout raiz
   * começou a injetar a marca do BANCO. Divergência entre SSR e cliente aqui não
   * é detalhe: com logo no banco e `APP_LOGO_URL` vazio, o servidor desenhava o
   * `<span>` de baixo e o cliente desenhava o `<img>` — React #418 em toda tela.
   * Hoje a marca vem por PROP do servidor (`useMarcaDaInstalacao`), pela mesma
   * rota de `activeOrg`, e os dois lados leem o mesmo objeto por construção.
   */
  const nome = activeOrg?.marca?.nome ?? brand.name;
  /**
   * O mesmo desenho para o LOGO — e é este par de linhas que fecha o caminho do
   * `logo_url` gravado até a tela.
   *
   * `||` e não `??`: vazio é AUSÊNCIA de logo, não "logo em branco". É a regra
   * que `resolveBranding` e `primeiroDefinido` já aplicam nas camadas de baixo, e
   * com `??` um `""` vindo de cima apagaria o logo do revendedor em vez de
   * descer para ele — que é o contrário do que a precedência por campo promete.
   */
  const logo = activeOrg?.marca?.logoUrl || brand.logoUrl;
  const logoEscuro =
    activeOrg?.marca?.logoDarkUrl !== undefined
      ? activeOrg.marca.logoDarkUrl
      : activeOrg?.marca?.logoUrl
        ? null
        : brand.logoDarkUrl;
  // Só quando NINGUÉM — nem a instalação, nem a organização — pôs marca própria:
  // é a condição de `lib/branding.ts`, avaliada sobre o que a barra vai mostrar.
  //
  // O nome sozinho não basta: com o nome padrão e um logo ENVIADO pela tela, o
  // logo enviado é que vale — antes o `nome === "ChatAI Online" ||` ignorava o
  // upload. `/logo.png` é o próprio logo do ChatAI Online (`APP_LOGO_URL` de
  // instalação nossa), e com ele o desenho do produto continua.
  const marcaDoProduto =
    marcaEhADoProduto({ name: nome, logoUrl: logo ?? null }) ||
    (nome === DEFAULT_APP_NAME && (!logo || logo === "/logo.png"));

  return (
    <>
          {marcaDoProduto ? (
            collapsed ? (
              <SimboloDoProduto nome={nome} className="h-9 w-9" />
            ) : (
              <LogotipoDoProduto nome={nome} className="h-9 w-auto max-w-full" />
            )
          ) : (logo || logoEscuro) && !collapsed ? (
            <div
              className={cn(
                "rounded-md",
                !logoEscuro && "dark:bg-white dark:px-2 dark:py-1 dark:shadow-sm",
              )}
            >
              {logo ? (
                <img
                  src={logo}
                  alt={nome}
                  className={cn(
                    "h-7 w-auto max-w-[10rem] object-contain",
                    logoEscuro && "dark:hidden",
                  )}
                />
              ) : (
                <span className="dark:hidden">{nome}</span>
              )}
              {logoEscuro ? (
                <img
                  src={logoEscuro}
                  alt={nome}
                  className="hidden h-7 w-auto max-w-[10rem] object-contain dark:block"
                />
              ) : null}
            </div>
          ) : (
            <span className={cn("text-[17px] font-extrabold tracking-[-0.02em]", collapsed && "sr-only")}>{nome}</span>
          )}
          {collapsed && !marcaDoProduto && (
            <span aria-hidden className="text-lg font-bold text-primary">
              {/* Spread e não `[0]`: nome começando com emoji ou acento composto
                  quebraria no meio do code point. Mesma regra de `resolveBranding`
                  — a inicial precisa acompanhar o nome que a barra mostra, senão
                  recolher o menu troca a marca. */}
              {[...nome][0]?.toUpperCase() ?? brand.initial}
            </span>
          )}
    </>
  );
}
