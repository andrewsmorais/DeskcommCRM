"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { salvarCadastroFacilDaMeta } from "@/app/actions/settings/updateMetaApp";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";

/**
 * O cadastro fácil da API oficial (Embedded Signup): o ID do app e o ID da
 * configuração do Login do Facebook para Empresas. Com os dois e a chave
 * secreta acima, cada empresa conecta o WhatsApp oficial com um botão.
 */
export function CadastroFacilDaMeta({
  appId,
  configId,
}: {
  readonly appId: string;
  readonly configId: string;
}) {
  const t = useT();
  const router = useRouter();
  const [app, setApp] = useState(appId);
  const [config, setConfig] = useState(configId);
  const [ocupado, iniciar] = useTransition();
  const ligado = Boolean(appId && configId);

  function salvar() {
    iniciar(async () => {
      const r = await salvarCadastroFacilDaMeta({ app_id: app, config_id: config });
      if (r.ok) {
        toast.success(t("Salvo."));
        router.refresh();
      } else {
        toast.error(
          t("Confira os dois números: só dígitos, do jeito que aparecem no painel da Meta."),
        );
      }
    });
  }

  return (
    <Card className="flex flex-col gap-4 p-4" data-testid="meta-cadastro-facil">
      <div>
        <h2 className="font-medium">{t("Botão “Conectar com a Meta” para as empresas")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {ligado
            ? t(
                "Ligado: em Conexões › API Oficial, cada empresa vê o botão e conecta o número sem copiar nenhum código.",
              )
            : t(
                "Preencha os dois números abaixo para cada empresa conectar o WhatsApp oficial com um botão, como na Umbler. Precisa também da chave secreta acima.",
              )}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="meta-app-id">{t("ID do app")}</Label>
        <Input
          id="meta-app-id"
          inputMode="numeric"
          value={app}
          onChange={(e) => setApp(e.target.value)}
          placeholder="1234567890123456"
        />
        <span className="text-xs text-muted-foreground">
          {t("No painel de desenvolvedor da Meta, no topo da página do seu app.")}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="meta-config-id">{t("ID da configuração")}</Label>
        <Input
          id="meta-config-id"
          inputMode="numeric"
          value={config}
          onChange={(e) => setConfig(e.target.value)}
          placeholder="9876543210987654"
        />
        <span className="text-xs text-muted-foreground">
          {t(
            "Em Login do Facebook para Empresas › Configurações: crie uma do tipo “WhatsApp Embedded Signup” e copie o ID.",
          )}
        </span>
      </div>
      <Button className="w-fit" onClick={salvar} disabled={ocupado}>
        {ocupado ? t("Salvando…") : t("Salvar")}
      </Button>
    </Card>
  );
}
