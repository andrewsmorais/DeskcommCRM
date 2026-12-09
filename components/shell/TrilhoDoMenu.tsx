"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTransition } from "react";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";

import { ConnectionHealthDot } from "@/components/connections/ConnectionHealthDot";
import { ContadorDaFila } from "@/components/shell/ContadorDaFila";
import { ContadorDeCasos } from "@/components/shell/ContadorDeCasos";
import { VersionFooter } from "@/components/shell/VersionFooter";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { type NavGroupId, GRUPO_NO_RODAPE, sidebarGroups } from "@/lib/navigation/registry";
import { entradaDaSecao, secaoDaRota } from "@/lib/navigation/secao-ativa";
import { useTheme } from "@/lib/theme";
import {
  ChartBar,
  ChatsCircle,
  Gear,
  Kanban,
  Moon,
  PlugsConnected,
  Robot,
  SignOut,
  Sun,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/**
 * A coluna de ícones da esquerda — design de 09/12/2026, escolhido pelo dono a
 * partir da prévia "Design novo do CRM" (referência Finexy, roxo #432dd7).
 *
 * Três pílulas empilhadas, como na prévia:
 *   1. tema: sol e lua, escolha explícita (não um botão que alterna às cegas);
 *   2. SEÇÕES do menu: um ícone por grupo (Atendimento, CRM, Agente de IA,
 *      Canais, Análise) e Configurações. A pílula clara/escura marca a seção da
 *      tela aberta; as telas DA seção aparecem como pílulas no topo
 *      (`PaginasDaSecao`). Nenhuma tela sumiu do menu — só mudou de lugar;
 *   3. sair e a versão instalada.
 *
 * Quem decide o que cada papel vê continua sendo `sidebarGroups()`: esta coluna
 * só desenha. Seção sem tela visível não ganha ícone.
 *
 * No celular a coluna não existe: a gaveta (`MobileSidebar`) mostra a lista
 * completa, que cabe numa tela estreita melhor do que ícones soltos.
 */

const ICONE_DA_SECAO: Record<NavGroupId, PhosphorIcon> = {
  atendimento: ChatsCircle,
  crm: Kanban,
  ia: Robot,
  canais: PlugsConnected,
  analise: ChartBar,
  organizacao: Gear,
};

const PILULA =
  "flow-trilho-pilula flex flex-col items-center gap-1 rounded-full p-1.5";
const BOTAO =
  "flow-trilho-botao relative flex size-11 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden";

function SeletorDeTema() {
  const t = useT();
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <div className={PILULA} role="group" aria-label={t("Tema")}>
      <button
        type="button"
        className={BOTAO}
        aria-label={t("Tema claro")}
        aria-pressed={resolvedTheme === "light"}
        title={t("Tema claro")}
        onClick={() => setTheme("light")}
        suppressHydrationWarning
      >
        <Sun size={20} aria-hidden />
      </button>
      <button
        type="button"
        className={BOTAO}
        aria-label={t("Tema escuro")}
        aria-pressed={resolvedTheme === "dark"}
        title={t("Tema escuro")}
        onClick={() => setTheme("dark")}
        suppressHydrationWarning
      >
        <Moon size={20} aria-hidden />
      </button>
    </div>
  );
}

export function TrilhoDoMenu() {
  const t = useT();
  const pathname = usePathname();
  const { user, activeOrg, signOut } = useAuth();
  const [saindo, startTransition] = useTransition();
  const todos = sidebarGroups(
    user.is_platform_admin && !user.support,
    activeOrg?.role ?? null,
    activeOrg?.interface_settings,
    activeOrg?.modulos_ligados ?? [],
    activeOrg?.capacidades_ligadas ?? [],
  );
  const ativa = secaoDaRota(pathname, todos);
  // Configurações vai por último, como na prévia: é o que se ajusta uma vez por
  // mês, e não o que se abre toda hora.
  const ordenados = [
    ...todos.filter((g) => g.group.id !== GRUPO_NO_RODAPE),
    ...todos.filter((g) => g.group.id === GRUPO_NO_RODAPE),
  ];

  return (
    <aside
      aria-label={t("Coluna do menu")}
      className="flow-trilho sticky top-[calc(var(--altura-do-topo)+var(--space-6))] z-20 mt-6 hidden h-[calc(100svh-var(--altura-do-topo)-2*var(--space-6))] self-start w-[60px] shrink-0 flex-col items-center gap-4 md:flex"
    >
      <SeletorDeTema />

      <nav aria-label={t("Seções do menu")} className={cn(PILULA, "mt-6")}>
        {ordenados.map((g) => {
          const href = entradaDaSecao(g);
          if (!href) return null;
          const Icone = ICONE_DA_SECAO[g.group.id];
          const rotulo = g.group.id === GRUPO_NO_RODAPE ? t(g.group.hub?.label ?? g.group.label) : t(g.group.label);
          const temSaude = g.items.some((d) => d.healthDot);
          const contador = g.items.find((d) => d.contador)?.contador;
          return (
            <Link
              key={g.group.id}
              href={href}
              aria-label={rotulo}
              title={rotulo}
              aria-current={ativa === g.group.id ? "true" : undefined}
              data-secao={g.group.id}
              className={BOTAO}
            >
              <Icone size={20} aria-hidden />
              {temSaude ? <ConnectionHealthDot className="absolute top-1.5 right-1.5" /> : null}
              {contador === "casos" ? <ContadorDeCasos compacto /> : null}
              {contador === "fila" ? <ContadorDaFila compacto /> : null}
            </Link>
          );
        })}
      </nav>

      <div className={cn(PILULA, "mt-auto")}>
        <button
          type="button"
          className={BOTAO}
          aria-label={t("Sair")}
          title={t("Sair")}
          disabled={saindo}
          onClick={() =>
            startTransition(async () => {
              await signOut();
            })
          }
        >
          <SignOut size={20} aria-hidden />
        </button>
        <div className="w-11">
          <VersionFooter collapsed />
        </div>
      </div>
    </aside>
  );
}
