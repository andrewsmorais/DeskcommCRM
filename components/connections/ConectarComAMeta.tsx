"use client";
/**
 * O botão "Conectar com a Meta" — o cadastro fácil da API oficial (Embedded
 * Signup). Abre a janela da própria Meta; o cliente entra com o Facebook,
 * escolhe ou cria a conta do WhatsApp Business e o número, e volta conectado.
 *
 * O navegador só carrega o SDK da Meta, recebe o código de uso único e os dois
 * IDs, e os manda ao servidor. A troca do código por token acontece lá
 * (`/api/v1/channels/official/cadastro-facil`), porque exige o App Secret.
 *
 * Só aparece quando a instalação tem o ID do app e o ID da configuração
 * cadastrados (Admin › API Oficial (Meta)). Sem eles, nada aparece e a conexão
 * manual segue sendo o caminho.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

type Configuracao =
  | { disponivel: false }
  | { disponivel: true; contratado: false }
  | { disponivel: true; contratado: true; app_id: string; config_id: string; versao: string };

interface FacebookSdk {
  init(opts: { appId: string; autoLogAppEvents: boolean; xfbml: boolean; version: string }): void;
  login(
    cb: (r: { authResponse?: { code?: string } | null }) => void,
    opts: Record<string, unknown>,
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

const SDK_URL = "https://connect.facebook.net/pt_BR/sdk.js";

/** Origens de onde a mensagem `WA_EMBEDDED_SIGNUP` pode vir. Qualquer outra é ignorada. */
function origemDaMeta(origem: string): boolean {
  try {
    const host = new URL(origem).hostname;
    return host === "facebook.com" || host.endsWith(".facebook.com");
  } catch {
    return false;
  }
}

function carregarSdk(appId: string, versao: string): Promise<FacebookSdk> {
  return new Promise((resolve, reject) => {
    if (window.FB) {
      resolve(window.FB);
      return;
    }
    window.fbAsyncInit = () => {
      window.FB?.init({ appId, autoLogAppEvents: true, xfbml: false, version: versao });
      if (window.FB) resolve(window.FB);
      else reject(new Error("sdk"));
    };
    if (!document.getElementById("facebook-jssdk")) {
      const s = document.createElement("script");
      s.id = "facebook-jssdk";
      s.src = SDK_URL;
      s.async = true;
      s.defer = true;
      s.crossOrigin = "anonymous";
      s.onerror = () => reject(new Error("sdk"));
      document.body.appendChild(s);
    }
  });
}

export function ConectarComAMeta({ conectado }: { conectado: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const [sdk, setSdk] = useState<FacebookSdk | null>(null);
  const [sdkFalhou, setSdkFalhou] = useState(false);
  const ids = useRef<{ waba_id?: string; phone_number_id?: string }>({});

  const { data } = useQuery({
    queryKey: ["official-channel", "cadastro-facil"],
    queryFn: async () =>
      apiClient.get<{ data: Configuracao }>("/api/v1/channels/official/cadastro-facil"),
    staleTime: 60_000,
  });
  const config = data?.data;

  useEffect(() => {
    function aoReceber(ev: MessageEvent) {
      if (!origemDaMeta(ev.origin)) return;
      let msg: unknown = ev.data;
      if (typeof msg === "string") {
        try {
          msg = JSON.parse(msg);
        } catch {
          return;
        }
      }
      const m = msg as { type?: string; event?: string; data?: Record<string, unknown> };
      if (m?.type !== "WA_EMBEDDED_SIGNUP") return;
      // Só o fim do cadastro com número. A coexistência com o app WhatsApp
      // Business não é oferecida (featureType vazio): ela não pode passar pelo
      // registro do número que o servidor faz.
      if (m.event === "FINISH") {
        const d = m.data ?? {};
        ids.current = {
          waba_id: typeof d.waba_id === "string" ? d.waba_id : undefined,
          phone_number_id: typeof d.phone_number_id === "string" ? d.phone_number_id : undefined,
        };
      }
    }
    window.addEventListener("message", aoReceber);
    return () => window.removeEventListener("message", aoReceber);
  }, []);

  // O SDK carrega ANTES do clique. O navegador só deixa abrir a janela da Meta
  // dentro do próprio clique: esperar o script carregar depois dele faz o
  // bloqueador de janelas engolir a janela, e a pessoa não vê nada acontecer.
  const appIdPronto = config?.disponivel && config.contratado ? config.app_id : null;
  const versaoPronta = config?.disponivel && config.contratado ? config.versao : null;
  useEffect(() => {
    if (!appIdPronto || !versaoPronta) return;
    let vivo = true;
    carregarSdk(appIdPronto, versaoPronta).then(
      (fb) => vivo && setSdk(fb),
      () => vivo && setSdkFalhou(true),
    );
    return () => {
      vivo = false;
    };
  }, [appIdPronto, versaoPronta]);

  if (!config?.disponivel) return null;
  if (!config.contratado) {
    return (
      <Card className="flex flex-col gap-1 p-4" data-testid="api-oficial-nao-contratada">
        <h2 className="font-medium">{t("API oficial do WhatsApp")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("A API oficial do WhatsApp é contratada à parte. Fale com o suporte para ativar.")}
        </p>
      </Card>
    );
  }
  const { config_id } = config;

  function abrir() {
    ids.current = {};
    const fb = sdk;
    if (!fb) {
      toast.error(
        t(
          "Não deu para abrir a janela da Meta. Confira se o navegador não está bloqueando e tente de novo.",
        ),
      );
      return;
    }
    fb.login(
      (resposta) => {
        const code = resposta.authResponse?.code;
        if (!code) {
          toast.message(t("A conexão com a Meta foi cancelada."));
          return;
        }
        // A mensagem com os IDs costuma chegar antes do retorno do login, mas
        // não há garantia de ordem: espera um instante antes de desistir.
        void (async () => {
          for (let i = 0; i < 20 && !(ids.current.waba_id && ids.current.phone_number_id); i++) {
            await new Promise((r) => setTimeout(r, 250));
          }
          const { waba_id, phone_number_id } = ids.current;
          if (!waba_id || !phone_number_id) {
            toast.error(
              t(
                "A Meta não informou o número escolhido. Termine todos os passos da janela e tente de novo.",
              ),
            );
            return;
          }
          setEnviando(true);
          try {
            const r = await apiClient.post<{
              data: { displayName: string; phoneNumber: string | null };
            }>("/api/v1/channels/official/cadastro-facil", { code, waba_id, phone_number_id });
            toast.success(
              `${t("Conectado:")} ${r.data.displayName} ${r.data.phoneNumber ?? ""}`.trim(),
            );
            await qc.invalidateQueries({ queryKey: ["official-channel"] });
          } catch (e) {
            showApiError(e);
          } finally {
            setEnviando(false);
          }
        })();
      },
      {
        config_id,
        response_type: "code",
        override_default_response_type: true,
        extras: { setup: {}, featureType: "", sessionInfoVersion: "3" },
      },
    );
  }

  return (
    <Card className="flex flex-col gap-3 p-4" data-testid="conectar-com-a-meta">
      <div>
        <h2 className="font-medium">
          {conectado ? t("Trocar o número pela Meta") : t("Conectar com a Meta")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(
            "Abre a janela da Meta: entre com o seu Facebook, escolha ou crie a conta do WhatsApp Business e o número. Quando terminar, o canal já volta ligado aqui, sem copiar nenhum código.",
          )}
        </p>
      </div>
      <Button
        type="button"
        onClick={abrir}
        disabled={enviando || (!sdk && !sdkFalhou)}
        className="w-fit"
      >
        {enviando ? t("Conectando…") : t("Conectar com a Meta")}
      </Button>
    </Card>
  );
}
