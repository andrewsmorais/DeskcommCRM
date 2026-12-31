"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { InstagramLogo, MessengerLogo, TelegramLogo, TiktokLogo } from "@/lib/ui/icons";

import { ChannelAiAccess } from "./ChannelAiAccess";
import { PerguntasIniciais } from "./PerguntasIniciais";

type Rede = "instagram" | "facebook" | "tiktok" | "telegram";
interface Conta {
  id: string;
  rede: Rede;
  nome: string | null;
  usuario: string | null;
  status: string;
}
interface Estado {
  disponiveis: Record<Rede, boolean>;
  contas: Conta[];
}

const REDES = [
  {
    id: "instagram" as const,
    nome: "Instagram",
    Icone: InstagramLogo,
    cor: "text-[#c13584] dark:text-[#f472b6]",
  },
  {
    id: "facebook" as const,
    nome: "Messenger",
    Icone: MessengerLogo,
    cor: "text-[#0866ff] dark:text-[#60a5fa]",
  },
  {
    id: "telegram" as const,
    nome: "Telegram",
    Icone: TelegramLogo,
    cor: "text-[#229ed9]",
  },
  {
    id: "tiktok" as const,
    nome: "TikTok",
    Icone: TiktokLogo,
    cor: "text-foreground",
  },
];

const RESUMO: Record<Rede, string> = {
  instagram: "Direct, comentários e stories. Precisa ser conta profissional (comercial ou de criador).",
  facebook: "Mensagens e comentários da Página da sua empresa no Facebook.",
  telegram: "Um robô com o nome da sua empresa recebe as conversas. É de graça.",
  tiktok: "Mensagens diretas. Precisa ser conta comercial ligada ao TikTok for Business.",
};

const DESFECHOS: Record<string, string> = {
  cancelada: "Você cancelou a autorização. Nada foi conectado.",
  falhou: "A conexão não foi concluída. Tente de novo; se continuar, fale com o suporte.",
  nao_verificavel: "A autorização demorou demais ou foi aberta em outro navegador. Clique em Conectar e tente de novo.",
  permissao_incompleta:
    "Faltou permissão. Conecte de novo e deixe todas as opções marcadas na tela da Meta.",
  conta_de_outra_empresa: "Esta conta já está conectada em outra empresa. Desconecte lá antes.",
  nenhuma_conta:
    "A Meta não compartilhou nenhum Instagram. Conecte de novo e marque a sua conta na tela dela. A conta precisa ser comercial ou de criador.",
  nenhuma_pagina:
    "A Meta não compartilhou nenhuma Página. Conecte de novo e marque a Página da sua empresa na tela dela.",
  rede_nao_configurada: "Esta rede ainda não foi liberada nesta plataforma. Fale com o suporte.",
};

/** Instagram, Messenger, Telegram e TikTok ligados direto na API oficial de cada rede. */
export function RedesDiretasClient() {
  const t = useT();
  const params = useSearchParams();
  const desfecho = params.get("desfecho");
  const [abrirTelegram, setAbrirTelegram] = useState(false);
  const [token, setToken] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [desligar, setDesligar] = useState<Conta | null>(null);
  const consulta = useQuery({
    queryKey: ["redes-diretas"],
    queryFn: async () => (await apiClient.get<{ data: Estado }>("/api/v1/channels/redes")).data,
  });
  const estado = consulta.data;

  async function conectarTelegram() {
    setOcupado(true);
    setErro(null);
    try {
      await apiClient.post("/api/v1/channels/redes", { token: token.trim() });
      setToken("");
      setAbrirTelegram(false);
      toast.success(t("Telegram conectado."));
      await consulta.refetch();
    } catch (e) {
      setErro(e instanceof Error ? e.message : t("Não foi possível conectar. Tente de novo."));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarDesligar() {
    if (!desligar) return;
    setOcupado(true);
    try {
      await apiClient.delete(`/api/v1/channel-sessions/${desligar.id}`);
      toast.success(t("Conta desconectada."));
      setDesligar(null);
      await consulta.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Não foi possível desconectar. Tente de novo."));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="flex flex-col gap-4" data-testid="redes-diretas">
      <div>
        <h2 className="text-lg font-semibold">{t("Redes sociais")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("As mensagens entram em Conversas e viram card no funil, igual ao WhatsApp.")}
        </p>
      </div>
      {desfecho === "conectada_sem_pagina" ? (
        <p role="status" className="rounded-md border p-3 text-sm">
          {t("Conta conectada. Atenção: se este Instagram está ligado a uma Página do Facebook, clique em Conectar outra conta e marque também a Página. Sem ela, os comentários chegam, mas os directs não.")}
        </p>
      ) : desfecho === "conectada" ? (
        <p role="status" className="rounded-md border p-3 text-sm">
          {t("Conta conectada. As próximas mensagens já chegam em Conversas.")}
        </p>
      ) : desfecho && DESFECHOS[desfecho] ? (
        <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
          {t(DESFECHOS[desfecho])}
        </p>
      ) : null}
      {consulta.isLoading && <p role="status">{t("Carregando…")}</p>}
      {consulta.error && (
        <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
          {t("Não foi possível carregar as redes sociais.")}
        </p>
      )}
      {estado && (
        <div className="grid gap-4 lg:grid-cols-2">
          {REDES.map(({ id, nome, Icone, cor }) => {
            const contas = estado.contas.filter((c) => c.rede === id);
            const jaTem = contas.length > 0;
            return (
              <Card key={id} className="flex flex-col gap-3 p-4" data-testid={`rede-${id}`}>
                <div className="flex items-center gap-2">
                  <Icone size={24} weight="fill" className={cor} aria-hidden />
                  <h3 className="font-semibold">{nome}</h3>
                </div>
                <p className="text-sm text-muted-foreground">{t(RESUMO[id])}</p>

                {contas.map((c) => (
                  <div key={c.id} className="space-y-3 rounded-md border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate text-sm font-medium">
                        {c.usuario && id !== "facebook" ? `@${c.usuario}` : (c.nome ?? nome)}
                      </p>
                      <Badge variant={c.status === "WORKING" ? "secondary" : "outline"}>
                        {c.status === "WORKING" ? t("Conectada") : t("Reconectar")}
                      </Badge>
                    </div>
                    <ChannelAiAccess channelId={c.id} phoneTesting={false} />
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href="/app/inbox">{t("Abrir conversas")}</Link>
                      </Button>
                      {(id === "instagram" || id === "facebook") && <PerguntasIniciais canalId={c.id} />}
                      <Button size="sm" variant="ghost" onClick={() => setDesligar(c)}>
                        {t("Desconectar")}
                      </Button>
                    </div>
                  </div>
                ))}

                {!estado.disponiveis[id] ? (
                  <p className="text-sm text-muted-foreground">
                    {t("Em breve: esta rede ainda está sendo liberada na plataforma.")}
                  </p>
                ) : id === "telegram" ? (
                  abrirTelegram ? (
                    <div className="space-y-3">
                      <ol className="list-decimal space-y-1 pl-5 text-sm">
                        <li>{t("No Telegram, procure por @BotFather e abra a conversa.")}</li>
                        <li>{t("Mande /newbot e responda o nome da sua empresa.")}</li>
                        <li>{t("Escolha um usuário que termine em “bot”, por exemplo minhaloja_bot.")}</li>
                        <li>{t("Copie o token que ele mandar e cole aqui.")}</li>
                      </ol>
                      <div className="space-y-1.5">
                        <Label htmlFor="telegram-token">{t("Token do robô")}</Label>
                        <Input
                          id="telegram-token"
                          type="password"
                          autoComplete="off"
                          value={token}
                          onChange={(e) => setToken(e.target.value)}
                        />
                        <p className="text-xs text-muted-foreground">
                          {t("Fica guardado com cifra e não aparece de novo.")}
                        </p>
                      </div>
                      {erro && (
                        <p role="alert" className="text-sm text-destructive">
                          {erro}
                        </p>
                      )}
                      <Button disabled={ocupado || token.trim().length < 10} onClick={() => void conectarTelegram()}>
                        {ocupado ? t("Conectando…") : t("Conectar Telegram")}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      className="self-start"
                      variant={jaTem ? "outline" : "default"}
                      onClick={() => setAbrirTelegram(true)}
                    >
                      {jaTem ? t("Conectar outro robô") : t("Conectar Telegram")}
                    </Button>
                  )
                ) : (
                  <Button asChild className="self-start" variant={jaTem ? "outline" : "default"}>
                    {/* Navegação de página inteira: a ida grava o cookie que prova a volta. */}
                    <a href={`/api/v1/channels/redes/${id}/conectar`}>
                      {jaTem ? t("Conectar outra conta") : `${t("Conectar")} ${nome}`}
                    </a>
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {t("Para responder comentários e stories sozinho, monte um chatbot com o passo “Iniciar pelas redes sociais”.")}{" "}
        <Link href="/app/ai/chatbots" className="underline">
          {t("Abrir Chatbots")}
        </Link>
      </p>

      <AlertDialog open={desligar !== null} onOpenChange={(v) => !v && setDesligar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Desconectar esta conta?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Novas mensagens param de chegar. As conversas que já existem continuam guardadas.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={ocupado}
              onClick={(e) => {
                e.preventDefault();
                void confirmarDesligar();
              }}
            >
              {t("Desconectar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
