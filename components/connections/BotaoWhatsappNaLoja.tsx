"use client";
/** Conexões › Chat no site — o botão de WhatsApp para colar na loja virtual. */
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { codigoDoBotao } from "@/lib/channels/botao-whatsapp";
import { copyToClipboard } from "@/lib/clipboard";
import { useT } from "@/hooks/i18n/useT";

export function BotaoWhatsappNaLoja() {
  const t = useT();
  const [numero, setNumero] = useState("");
  const [texto, setTexto] = useState("");
  const [mensagem, setMensagem] = useState("");
  const codigo = codigoDoBotao({ numero, texto, mensagem });

  return (
    <Card className="flex flex-col gap-3 p-5">
      <div>
        <h2 className="text-base font-semibold">{t("Botão de WhatsApp para a sua loja")}</h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "Um botão flutuante na sua loja. O cliente clica e abre a conversa no WhatsApp, onde o seu agente atende. Use o número que está conectado aqui no sistema.",
          )}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="botao-numero">{t("Número do WhatsApp com DDD")}</Label>
          <Input
            id="botao-numero"
            inputMode="tel"
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="botao-texto">{t("Texto do botão")}</Label>
          <Input
            id="botao-texto"
            maxLength={60}
            placeholder={t("Precisa de ajuda? Fale com a gente")}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="botao-mensagem">{t("Mensagem que o cliente já envia (opcional)")}</Label>
          <Input
            id="botao-mensagem"
            maxLength={200}
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
          />
        </div>
      </div>
      {codigo ? (
        <>
          <code className="block overflow-x-auto rounded-sm border border-border bg-muted px-3 py-2 text-xs">
            {codigo}
          </code>
          <Button
            type="button"
            className="self-start"
            onClick={async () => {
              if (await copyToClipboard(codigo)) toast.success(t("Código copiado."));
              else toast.error(t("Não deu para copiar. Selecione o código e copie."));
            }}
          >
            {t("Copiar código")}
          </Button>
          <p className="text-sm text-muted-foreground">
            {t(
              "Onde colar: na Shopify, em Loja virtual › Temas › Editar código › theme.liquid, antes de </body>. No WordPress, num bloco de HTML no rodapé. Em outras lojas, no campo de código do rodapé.",
            )}
          </p>
        </>
      ) : null}
    </Card>
  );
}
