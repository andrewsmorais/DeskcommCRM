"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/IdiomaProvider";

import { enviarLinkDeNovo } from "./acoes";

const MENSAGEM: Record<string, string> = {
  enviado: "Pronto! Enviamos o link. Ele vale por 48 horas.",
  aguarde: "Acabamos de enviar um link. Espere um minuto antes de pedir outro.",
  limite_do_dia:
    "Já enviamos o link várias vezes hoje. Procure na caixa de spam ou tente de novo amanhã.",
  email_nao_configurado:
    "O envio de e-mails ainda não está ligado nesta instalação. Fale com o suporte.",
  falha_no_envio: "Não conseguimos enviar agora. Tente de novo em alguns minutos.",
  sem_conta: "Sua sessão terminou. Entre de novo.",
};

/**
 * Na primeira vez que a tela abre, o link sai sozinho (a conta acabou de ser
 * criada no checkout). Depois, só pelo botão.
 */
export function EnviarLink({ enviarAoAbrir }: { enviarAoAbrir: boolean }) {
  const t = useT();
  const [estado, setEstado] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const disparou = useRef(false);

  const enviar = () =>
    iniciar(async () => {
      const r = await enviarLinkDeNovo();
      if (r.ok && r.ja_confirmado) {
        window.location.assign("/app");
        return;
      }
      setEstado(r.ok ? "enviado" : r.motivo);
    });

  useEffect(() => {
    if (enviarAoAbrir && !disparou.current) {
      disparou.current = true;
      enviar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uma vez, ao abrir
  }, []);

  return (
    <div className="space-y-3">
      {estado ? (
        <p
          role="status"
          className="rounded-md border px-4 py-3 text-sm"
          data-testid="confirmar-email-estado"
        >
          {t(MENSAGEM[estado] ?? MENSAGEM.falha_no_envio!)}
        </p>
      ) : null}
      <Button type="button" className="w-full" onClick={enviar} disabled={pendente}>
        {pendente ? t("Enviando…") : t("Enviar o link de novo")}
      </Button>
    </div>
  );
}
