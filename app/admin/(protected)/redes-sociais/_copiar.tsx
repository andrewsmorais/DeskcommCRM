"use client";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { copyToClipboard } from "@/lib/clipboard";

export function ParaCopiar({ rotulo, valor }: { rotulo: string; valor: string }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{rotulo}</span>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md border border-border bg-muted px-2 py-1.5 text-xs">
          {valor}
        </code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`${t("Copiar")}: ${rotulo}`}
          onClick={async () => {
            if (await copyToClipboard(valor)) toast.success(t("Copiado."));
            else toast.error(t("Não consegui copiar. Selecione o texto e copie."));
          }}
        >
          {t("Copiar")}
        </Button>
      </div>
    </div>
  );
}
