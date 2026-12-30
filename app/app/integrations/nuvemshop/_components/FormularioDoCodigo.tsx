"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  conectarNuvemshopPorCodigo,
  type ErroAoConectar,
} from "@/app/actions/integrations/conectarNuvemshopPorCodigo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";

const ERROS: Record<ErroAoConectar, string> = {
  auth_required: "Faça login para conectar.",
  no_active_org: "Nenhuma organização ativa.",
  forbidden: "Apenas admins podem conectar integrações.",
  mfa_required: "Confirme o código do seu aplicativo de duas etapas e tente de novo.",
  dados_invalidos: "Confira o endereço da loja e o código.",
  muitas_tentativas: "Muitas tentativas. Aguarde alguns minutos.",
  loja_nao_encontrada:
    "Não achei uma loja Nuvemshop nesse endereço. Confira se a loja está no ar e sem senha de acesso.",
  codigo_recusado: "A Nuvemshop não aceitou esse código para esta loja. Gere um código novo e tente de novo.",
  sem_permissao_de_pedidos:
    "O código funciona, mas falta a permissão de Pedidos. Ajuste o aplicativo na Nuvemshop e tente de novo.",
  loja_fora_do_ar: "A Nuvemshop não respondeu agora. Tente de novo em alguns minutos.",
  store_already_linked:
    "Esta loja já está conectada a outra organização nesta instalação. Desconecte lá antes de conectar aqui.",
  erro_ao_guardar: "Não consegui guardar a conexão. Tente de novo.",
};

export function FormularioDoCodigo({ disabled }: { disabled?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [loja, setLoja] = useState("");
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    iniciar(async () => {
      const r = await conectarNuvemshopPorCodigo({ loja, codigo });
      if (!r.ok) {
        setErro(ERROS[r.error]);
        return;
      }
      setCodigo("");
      toast.success(t("Nuvemshop conectada com sucesso."));
      router.refresh();
    });
  }

  return (
    <form onSubmit={enviar} className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t("No painel da Nuvemshop, abra Aplicativos › Aplicativos sob medida.")}</li>
        <li>{t("Clique em Criar aplicativo sob medida, dê um nome e marque a permissão de Pedidos.")}</li>
        <li>{t("Salve, abra o aplicativo, clique em Revelar e depois em Copiar token.")}</li>
        <li>{t("Cole o código aqui embaixo. Ele aparece uma vez só na Nuvemshop.")}</li>
      </ol>
      <p className="text-xs text-muted-foreground">
        {t("O plano Começo da Nuvemshop não tem essa opção.")}
      </p>
      <div className="space-y-2">
        <Label htmlFor="nuvemshop-loja">{t("Endereço da loja")}</Label>
        <Input
          id="nuvemshop-loja"
          value={loja}
          onChange={(e) => setLoja(e.target.value)}
          placeholder={t("O endereço que seus clientes abrem")}
          required
          disabled={disabled}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="nuvemshop-codigo">{t("Código da loja (token)")}</Label>
        <Input
          id="nuvemshop-codigo"
          type="password"
          autoComplete="off"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          required
          disabled={disabled}
        />
      </div>
      {erro ? (
        <p role="alert" className="text-sm text-destructive">
          {t(erro)}
        </p>
      ) : null}
      <Button type="submit" disabled={disabled || pendente || !loja.trim() || !codigo.trim()}>
        {pendente ? t("Conferindo a loja…") : t("Conectar loja")}
      </Button>
    </form>
  );
}
