"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { GRUPO_NO_RODAPE, sidebarGroups } from "@/lib/navigation/registry";
import { cn } from "@/lib/utils";

/**
 * As SEÇÕES no topo da tela — o menu em pílulas do design de 09/12/2026.
 *
 * Não é uma segunda lista de telas: são os MESMOS grupos que a barra lateral
 * mostra, tirados de `sidebarGroups()` com o mesmo papel, a mesma interface e os
 * mesmos módulos. Cada pílula leva à primeira tela do grupo (ou ao hub, quando o
 * grupo só tem hub), e fica ativa quando a tela aberta pertence a ele. Nenhuma
 * tela some e nenhuma aparece: quem decide o que cada pessoa vê continua sendo o
 * registro de navegação.
 *
 * O grupo do rodapé (Configurações) fica de fora de propósito: ele já tem o seu
 * lugar fixo embaixo da barra lateral, e um segundo link com o mesmo nome no
 * topo seria ambíguo para quem usa leitor de tela.
 */
export function SecoesDoTopo() {
  const t = useT();
  const pathname = usePathname();
  const { user, activeOrg } = useAuth();
  const grupos = sidebarGroups(
    user.is_platform_admin && !user.support,
    activeOrg?.role ?? null,
    activeOrg?.interface_settings,
    activeOrg?.modulos_ligados ?? [],
    activeOrg?.capacidades_ligadas ?? [],
  ).filter((g) => g.group.id !== GRUPO_NO_RODAPE);

  if (grupos.length < 2) return null;

  const pertence = (href: string) => pathname === href || pathname.startsWith(href + "/");

  return (
    <nav
      aria-label={t("Seções do menu")}
      className="hidden min-w-0 items-center gap-1 rounded-full bg-surface p-1.5 lg:flex"
    >
      {grupos.map(({ group, items }) => {
        const destino = items[0]?.href ?? group.hub?.href;
        if (!destino) return null;
        const ativo =
          items.some((i) => pertence(i.href)) || (group.hub ? pertence(group.hub.href) : false);
        return (
          <Link
            key={group.id}
            href={destino}
            aria-current={ativo ? "true" : undefined}
            className={cn(
              "rounded-full px-4 py-2 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
              ativo
                ? "bg-[var(--color-ink)] text-[var(--color-ink-fg)]"
                : "text-text hover:bg-surface-elevated",
            )}
          >
            {t(group.label)}
          </Link>
        );
      })}
    </nav>
  );
}
