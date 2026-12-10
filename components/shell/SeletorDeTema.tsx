"use client";

import { useT } from "@/hooks/i18n/useT";
import { useTheme } from "@/lib/theme";
import { Moon, Sun } from "@/lib/ui/icons";

const PILULA =
  "flow-trilho-pilula flex flex-col items-center gap-1 rounded-full p-1.5";
const BOTAO =
  "flow-trilho-botao relative flex size-11 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden";

/**
 * Sol e lua. Mora no trilho (computador) e no rodapé da gaveta (celular), e é
 * só um seletor: o atalho Ctrl+Shift+L continua com o `ThemeToggle`, que fica
 * montado no menu do usuário — dois donos do mesmo atalho trocariam o tema duas
 * vezes por toque.
 */
export function SeletorDeTema({ deitado = false }: { deitado?: boolean }) {
  const t = useT();
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <div
      className={deitado ? PILULA.replace("flex-col", "flex-row") : PILULA}
      role="group"
      aria-label={t("Tema")}
    >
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
