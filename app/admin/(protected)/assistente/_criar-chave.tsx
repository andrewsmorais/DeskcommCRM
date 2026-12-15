"use client";

import { useState, useTransition } from "react";

import { criarChaveDeLeitura } from "@/app/actions/admin/chaveDeLeitura";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";

const ERRO: Record<string, string> = {
  sem_permissao: "Só um dono da plataforma com acesso completo cria chaves.",
  nome_invalido: "Dê um nome para a chave (até 80 letras).",
  falhou: "Não consegui criar a chave agora. Tente de novo.",
};

/**
 * Cria a chave e mostra o texto UMA vez. Depois de fechar ou recarregar a
 * página, o texto não volta: o banco guarda só o hash.
 */
export function CriarChave({ endereco }: { endereco: string }) {
  const t = useT();
  const [nome, setNome] = useState("Hermes no Telegram");
  const [chave, setChave] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [pendente, comecar] = useTransition();

  function criar() {
    setErro(null);
    comecar(async () => {
      const r = await criarChaveDeLeitura(nome);
      if (r.ok) setChave(r.texto);
      else setErro(ERRO[r.erro] ?? ERRO.falhou ?? null);
    });
  }

  async function copiar() {
    if (!chave) return;
    try {
      await navigator.clipboard.writeText(chave);
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  }

  if (chave) {
    return (
      <div className="space-y-3 rounded-lg border border-warning/40 bg-warning-bg p-4">
        <p className="text-sm font-medium text-warning-fg">
          {t("Copie a chave agora. Ela não aparece de novo depois que você sair desta página.")}
        </p>
        <code className="block break-all rounded-md border bg-background p-3 text-xs" data-testid="chave-criada">
          {chave}
        </code>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={copiar}>
            {copiado ? t("Copiada") : t("Copiar chave")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setChave(null)}>
            {t("Já guardei")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("Endereço para o Hermes")}: <code>{endereco}</code>
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-64 flex-1 space-y-1 text-sm">
        <span className="block text-xs text-muted-foreground">{t("Nome da chave")}</span>
        <Input value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} />
      </label>
      <Button type="button" onClick={criar} disabled={pendente}>
        {pendente ? t("Criando…") : t("Criar chave de leitura")}
      </Button>
      {erro ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {t(erro)}
        </p>
      ) : null}
    </div>
  );
}
