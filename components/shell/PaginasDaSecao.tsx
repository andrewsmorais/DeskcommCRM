"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ConnectionHealthDot } from "@/components/connections/ConnectionHealthDot";
import { ContadorDaFila } from "@/components/shell/ContadorDaFila";
import { ContadorDeCasos } from "@/components/shell/ContadorDeCasos";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { GRUPO_NO_RODAPE, sidebarGroups } from "@/lib/navigation/registry";
import { secaoDaRota } from "@/lib/navigation/secao-ativa";
import { cn } from "@/lib/utils";

/**
 * As pílulas do meio do topo: as TELAS da seção aberta — design de 09/12/2026,
 * a barra "Início · Conversas · Contatos · Funil" da prévia aprovada pelo dono.
 *
 * A seção vem da coluna de ícones (`TrilhoDoMenu`): no CRM, aqui aparecem Funis,
 * Contatos, Tarefas e "Ver tudo em CRM"; na IA, Agentes, Follow-ups, Casos,
 * Chatbots e "Ver tudo em IA". Juntas, as duas peças mostram exatamente o que a
 * lista lateral antiga mostrava — nenhuma tela entrou, nenhuma saiu.
 *
 * É a "Navegação principal" da tela no computador: é aqui que estão os links com
 * nome legível. Tela fora de qualquer seção (onboarding, por exemplo) mostra a
 * primeira seção, para a barra nunca ficar vazia.
 *
 * Só aparece de `md` para cima — no celular a gaveta mostra a lista inteira.
 */
export function PaginasDaSecao() {
  const t = useT();
  const pathname = usePathname();
  const { user, activeOrg } = useAuth();
  const todos = sidebarGroups(
    user.is_platform_admin && !user.support,
    activeOrg?.role ?? null,
    activeOrg?.interface_settings,
    activeOrg?.modulos_ligados ?? [],
    activeOrg?.capacidades_ligadas ?? [],
  );
  const ativa = secaoDaRota(pathname, todos);
  const secao =
    todos.find((g) => g.group.id === ativa) ??
    todos.find((g) => g.group.id !== GRUPO_NO_RODAPE) ??
    todos[0];
  if (!secao) return null;

  const paginas = [
    ...secao.items.map((d) => ({
      href: d.href,
      rotulo: t(d.label),
      ativa: pathname === d.href || pathname.startsWith(`${d.href}/`),
      healthDot: d.healthDot,
      contador: d.contador,
    })),
    ...(secao.group.hub
      ? [
          {
            href: secao.group.hub.href,
            rotulo: t(secao.group.hub.label),
            // O hub é exato: `/app/crm/qualquer` é uma tela do CRM, e quem acende
            // é ela — nunca as duas pílulas ao mesmo tempo.
            ativa:
              secao.group.id === GRUPO_NO_RODAPE
                ? pathname === secao.group.hub.href || pathname.startsWith(`${secao.group.hub.href}/`)
                : pathname === secao.group.hub.href,
            healthDot: false,
            contador: undefined,
          },
        ]
      : []),
  ];

  return (
    <nav
      aria-label={t("Navegação principal")}
      data-secao={secao.group.id}
      className="flow-pilulas-do-topo hidden min-w-0 items-center gap-1 overflow-x-auto rounded-full p-1.5 md:flex"
    >
      {paginas.map((p) => (
        <Link
          key={p.href}
          href={p.href}
          aria-current={p.ativa ? "page" : undefined}
          className={cn(
            "flow-pilula-do-topo relative flex shrink-0 items-center gap-2 rounded-full px-[18px] py-[9px] text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
          )}
        >
          <span>{p.rotulo}</span>
          {p.healthDot ? <ConnectionHealthDot /> : null}
          {p.contador === "casos" ? <ContadorDeCasos compacto={false} /> : null}
          {p.contador === "fila" ? <ContadorDaFila compacto={false} /> : null}
        </Link>
      ))}
    </nav>
  );
}
