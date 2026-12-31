"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import {
  COMENTOU_RECEBE_PADRAO,
  MAX_HORAS_DO_LEMBRETE,
  montarComentouRecebe,
  type ComentouRecebe as Dados,
} from "@/lib/chatbot/comentou-recebe";
import { montarIdeia } from "@/lib/chatbot/ideias";
import { randomId } from "@/lib/random-id";
import { ChatCircle } from "@/lib/ui/icons";

import { Publicacoes, type Conta } from "../[id]/_components/InicioPelaRede";

const SELECT =
  "h-9 w-full rounded-md border border-border bg-background px-2 text-sm outline-hidden focus:border-primary";

/** Botão da lista. O formulário só monta aberto: fechar e abrir começa do zero. */
export function ComentouRecebe() {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <ChatCircle size={16} className="mr-2" aria-hidden />
          {t("Comentou, recebe no direct")}
        </Button>
      </DialogTrigger>
      {aberto && <Formulario aoCancelar={() => setAberto(false)} />}
    </Dialog>
  );
}

/** O formulário rápido do "comentou, recebe no direct": responde e o fluxo nasce montado. */
function Formulario({ aoCancelar }: { aoCancelar: () => void }) {
  const t = useT();
  const router = useRouter();
  const [criando, setCriando] = useState(false);
  const [d, setD] = useState<Dados>(COMENTOU_RECEBE_PADRAO);
  const [palavras, setPalavras] = useState(COMENTOU_RECEBE_PADRAO.palavras.join(", "));
  const [respostas, setRespostas] = useState(COMENTOU_RECEBE_PADRAO.respostasPublicas.join("\n"));
  const mudar = (parcial: Partial<Dados>) => setD((atual) => ({ ...atual, ...parcial }));

  const consulta = useQuery({
    queryKey: ["redes-diretas"],
    queryFn: async () =>
      (await apiClient.get<{ data: { contas: Conta[] } }>("/api/v1/channels/redes")).data,
  });
  const contas = (consulta.data?.contas ?? []).filter(
    (c) => c.rede === "instagram" || c.rede === "facebook",
  );
  const conta = contas.find((c) => c.id === d.contaId) ?? (contas.length === 1 ? contas[0]! : null);
  // Só o Instagram conta quem segue: na Página do Facebook a pergunta não tem resposta.
  const podePedirParaSeguir = conta?.rede !== "facebook";

  const link = d.link.trim();
  const linkRuim = link !== "" && !/^https:\/\/\S+\.\S+$/.test(link);
  const falta =
    !d.abertura.trim() || !d.botaoDaAbertura.trim() || !d.texto.trim()
      ? t("Preencha a mensagem com o botão e a entrega.")
      : linkRuim
        ? t("O link precisa começar com https://")
        : d.publicacoes === "escolhidas" && d.publicacaoIds.length === 0
          ? t("Marque ao menos uma publicação.")
          : null;

  async function criar() {
    setCriando(true);
    try {
      const ideia = montarComentouRecebe({
        ...d,
        contaId: conta?.id ?? null,
        usuario: conta?.rede === "instagram" ? conta.usuario : null,
        pedirParaSeguir: d.pedirParaSeguir && podePedirParaSeguir,
        palavras: palavras
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
          .slice(0, 20),
        respostasPublicas: respostas
          .split("\n")
          .map((r) => r.trim().slice(0, 300))
          .filter(Boolean)
          .slice(0, 5),
        link,
      });
      const { data } = await apiClient.post<{ data: { id: string } }>("/api/v1/chatbot-flows", {
        name: t("Comentou, recebe no direct"),
      });
      // Nasce desligado: a pessoa confere o desenho e liga.
      await apiClient.patch(`/api/v1/chatbot-flows/${data.id}`, {
        grafo: montarIdeia(ideia, randomId),
      });
      toast.success(t("Pronto! Confira o fluxo e ligue o chatbot."));
      router.push(`/app/ai/chatbots/${data.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Não foi possível criar o chatbot."));
      setCriando(false);
    }
  }

  const opcao = (
    id: string,
    rotulo: string,
    ajuda: string,
    ligado: boolean,
    aoMudar: (v: boolean) => void,
  ) => (
    <div className="flex items-start justify-between gap-3">
      <div>
        <Label htmlFor={id}>{rotulo}</Label>
        <p className="text-xs text-muted-foreground">{ajuda}</p>
      </div>
      <Switch id={id} checked={ligado} onCheckedChange={aoMudar} />
    </div>
  );

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Comentou, recebe no direct")}</DialogTitle>
        <DialogDescription>
          {t(
            "Responda e o chatbot sai montado. Vale para o Instagram e para a Página do Facebook, sem gastar IA.",
          )}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5 py-1">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">{t("1. Quando alguém comentar")}</h3>
          {consulta.isSuccess && contas.length === 0 && (
            <p className="rounded-md border border-border p-3 text-xs">
              {t(
                "Nenhuma conta conectada ainda. Você pode montar agora e conectar depois, em Conexões › Redes sociais.",
              )}
            </p>
          )}
          {contas.length > 1 && (
            <div className="space-y-1.5">
              <Label htmlFor="cr-conta">{t("Conta")}</Label>
              <select
                id="cr-conta"
                className={SELECT}
                value={d.contaId ?? ""}
                onChange={(e) => mudar({ contaId: e.target.value || null, publicacaoIds: [] })}
              >
                <option value="">{t("Qualquer conta conectada")}</option>
                {contas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome ?? c.usuario}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="cr-publicacoes">{t("Em quais publicações")}</Label>
            <select
              id="cr-publicacoes"
              className={SELECT}
              value={d.publicacoes}
              onChange={(e) =>
                mudar({
                  publicacoes: e.target.value as Dados["publicacoes"],
                  proximaDesde: e.target.value === "proxima" ? new Date().toISOString() : null,
                })
              }
            >
              <option value="todas">{t("Em todas")}</option>
              <option value="proxima">{t("Só na próxima que eu publicar")}</option>
              <option value="escolhidas">{t("Só nas que eu marcar")}</option>
            </select>
            {d.publicacoes === "escolhidas" &&
              (conta ? (
                <Publicacoes
                  conta={conta.id}
                  marcadas={d.publicacaoIds}
                  aoMudar={(publicacaoIds) => mudar({ publicacaoIds })}
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("Escolha a conta para ver as publicações.")}
                </p>
              ))}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-palavras">{t("Palavras (opcional)")}</Label>
            <Input
              id="cr-palavras"
              value={palavras}
              onChange={(e) => setPalavras(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                "Separe com vírgula. Vazio = começa com qualquer texto. Maiúsculas e acentos não importam.",
              )}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-respostas">{t("Resposta pública (opcional)")}</Label>
            <Textarea
              id="cr-respostas"
              rows={3}
              value={respostas}
              onChange={(e) => setRespostas(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                "Uma por linha, até 5. Sai uma por vez, sorteada. {{usuario}} vira o @ de quem comentou (no Facebook, o nome).",
              )}
            </p>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">{t("2. A primeira mensagem, com um botão")}</h3>
          <div className="space-y-1.5">
            <Label htmlFor="cr-abertura">{t("Mensagem")}</Label>
            <Textarea
              id="cr-abertura"
              rows={2}
              maxLength={600}
              value={d.abertura}
              onChange={(e) => mudar({ abertura: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-botao">{t("Botão")}</Label>
            <Input
              id="cr-botao"
              maxLength={20}
              value={d.botaoDaAbertura}
              onChange={(e) => mudar({ botaoDaAbertura: e.target.value })}
            />
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">{t("3. Antes de entregar (opcional)")}</h3>
          {podePedirParaSeguir &&
            opcao(
              "cr-seguir",
              t("Só liberar para quem segue o perfil"),
              t(
                "Quem ainda não segue recebe o pedido e um botão “Já estou seguindo”. O sistema confere no Instagram antes de liberar.",
              ),
              d.pedirParaSeguir,
              (pedirParaSeguir) => mudar({ pedirParaSeguir }),
            )}
          {opcao(
            "cr-email",
            t("Pedir o e-mail"),
            t(
              "Fica guardado no cadastro do contato. Quem não responder certo recebe o link do mesmo jeito.",
            ),
            d.pedirEmail,
            (pedirEmail) => mudar({ pedirEmail }),
          )}
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">{t("4. A entrega")}</h3>
          <div className="space-y-1.5">
            <Label htmlFor="cr-texto">{t("Mensagem")}</Label>
            <Textarea
              id="cr-texto"
              rows={2}
              maxLength={600}
              value={d.texto}
              onChange={(e) => mudar({ texto: e.target.value })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="cr-link">{t("Link")}</Label>
              <Input
                id="cr-link"
                inputMode="url"
                placeholder="https://"
                value={d.link}
                onChange={(e) => mudar({ link: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cr-botao-link">{t("Botão do link")}</Label>
              <Input
                id="cr-botao-link"
                maxLength={20}
                value={d.botaoDoLink}
                onChange={(e) => mudar({ botaoDoLink: e.target.value.replace(/:/g, "") })}
              />
            </div>
          </div>
          {opcao(
            "cr-lembrete",
            t("Mandar um lembrete a quem não responder"),
            t("Sai uma vez só, dentro das 24 horas que a Meta permite."),
            d.lembreteEmHoras > 0,
            (ligado) => mudar({ lembreteEmHoras: ligado ? 3 : 0 }),
          )}
          {d.lembreteEmHoras > 0 && (
            <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
              <div className="space-y-1.5">
                <Label htmlFor="cr-horas">{t("Depois de quantas horas")}</Label>
                <Input
                  id="cr-horas"
                  type="number"
                  min={1}
                  max={MAX_HORAS_DO_LEMBRETE}
                  value={d.lembreteEmHoras}
                  onChange={(e) =>
                    mudar({
                      lembreteEmHoras: Math.min(
                        MAX_HORAS_DO_LEMBRETE,
                        Math.max(1, Math.round(Number(e.target.value)) || 1),
                      ),
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cr-lembrete-texto">{t("Mensagem")}</Label>
                <Input
                  id="cr-lembrete-texto"
                  maxLength={600}
                  value={d.lembrete}
                  onChange={(e) => mudar({ lembrete: e.target.value })}
                />
              </div>
            </div>
          )}
        </section>
      </div>

      <DialogFooter className="items-center gap-2">
        {falta && <p className="text-xs text-muted-foreground sm:mr-auto">{falta}</p>}
        <Button variant="ghost" onClick={aoCancelar}>
          {t("Cancelar")}
        </Button>
        <Button disabled={falta !== null || criando} onClick={() => void criar()}>
          {criando ? t("Criando…") : t("Criar chatbot")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
