"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, GitBranch, Circle, Star, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MODELOS_POR_NEGOCIO, montarIdeia } from "@/lib/chatbot/ideias";
import { randomId } from "@/lib/random-id";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

import { ComentouRecebe } from "./ComentouRecebe";

type Flow = {
  id: string;
  name: string;
  description: string | null;
  status: "draft" | "active" | "archived";
  is_active: boolean;
  trigger_channel: string | null;
  created_at: string;
  updated_at: string;
};

const STATUS_LABEL: Record<Flow["status"], string> = {
  draft: "Rascunho",
  active: "Ativo",
  archived: "Arquivado",
};

const STATUS_COLOR: Record<Flow["status"], string> = {
  draft: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400",
  active: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
  archived: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
};

export function ChatbotsList({
  flows: initial,
  satisfacao = {},
}: {
  flows: Flow[];
  orgId: string;
  /** Média (escala de 5) e quantidade de notas dos últimos 30 dias, por fluxo. */
  satisfacao?: Record<string, { media: number; total: number }>;
}) {
  const router = useRouter();
  const t = useT();
  const tagDeData = useTagDeIdioma();
  const [flows, setFlows] = useState(initial);
  const [paraExcluir, setParaExcluir] = useState<Flow | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [open, setOpen] = useState(false);
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [criando, setCriando] = useState(false);
  /** Modelo escolhido para começar já montado (null = em branco). */
  const [modeloId, setModeloId] = useState<string | null>(null);

  function escolherModelo(id: string | null) {
    const anterior = MODELOS_POR_NEGOCIO.find((m) => m.id === modeloId);
    const escolhido = MODELOS_POR_NEGOCIO.find((m) => m.id === id);
    setModeloId(id);
    // O nome acompanha o modelo enquanto a pessoa não escreveu o dela.
    if (!nome.trim() || nome === (anterior ? t(anterior.nome) : "")) {
      setNome(escolhido ? t(escolhido.nome) : "");
    }
  }

  async function criarFluxo() {
    if (!nome.trim()) return;
    setCriando(true);
    try {
      const res = await fetch("/api/v1/chatbot-flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nome.trim(), description: descricao.trim() || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data) {
        const modelo = MODELOS_POR_NEGOCIO.find((m) => m.id === modeloId);
        if (modelo) {
          // O fluxo nasce desligado: salvar grava o desenho direto, sem publicar nada.
          const aplicou = await fetch(`/api/v1/chatbot-flows/${json.data.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ grafo: montarIdeia(modelo, randomId) }),
          }).catch(() => null);
          if (!aplicou?.ok) {
            toast.error(
              t(
                'O chatbot foi criado, mas não deu para aplicar o modelo. No editor, use a lâmpada "Ver ideias de bot".',
              ),
            );
          }
        }
        setOpen(false);
        setNome("");
        setDescricao("");
        setModeloId(null);
        router.push(`/app/ai/chatbots/${json.data.id}`);
      } else {
        // O texto de um erro 5xx é do banco, não de gente.
        toast.error(
          (res.status < 500 && json?.error?.message) || t("Não foi possível criar o chatbot."),
        );
      }
    } catch {
      toast.error(t("Não foi possível criar o chatbot."));
    } finally {
      setCriando(false);
    }
  }

  async function excluirFluxo() {
    if (!paraExcluir) return;
    setExcluindo(true);
    try {
      const res = await fetch(`/api/v1/chatbot-flows/${paraExcluir.id}`, { method: "DELETE" });
      if (res.ok) {
        setFlows((atuais) => atuais.filter((f) => f.id !== paraExcluir.id));
        toast.success(t("Chatbot excluído."));
        setParaExcluir(null);
        router.refresh();
        return;
      }
      const corpo = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      toast.error(corpo?.error?.message ?? t("Não foi possível excluir o chatbot."));
    } catch {
      toast.error(t("Não foi possível excluir o chatbot."));
    } finally {
      setExcluindo(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Chatbots</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Fluxos automáticos sem custo de IA — triagem, FAQ e desvios antes do agente.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ComentouRecebe />
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Novo chatbot
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Novo chatbot</DialogTitle>
                <DialogDescription>
                  {t(
                    "Dê um nome para o fluxo. Você vai montar as perguntas e respostas no canvas.",
                  )}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <Label>{t("Começar de um modelo (opcional)")}</Label>
                  <div
                    role="radiogroup"
                    aria-label={t("Começar de um modelo (opcional)")}
                    className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2"
                  >
                    {[{ id: null as string | null, nome: "Em branco" }, ...MODELOS_POR_NEGOCIO].map(
                      (m) => (
                        <button
                          key={m.id ?? "branco"}
                          type="button"
                          role="radio"
                          aria-checked={modeloId === m.id}
                          onClick={() => escolherModelo(m.id)}
                          className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                            modeloId === m.id
                              ? "border-primary bg-primary/5 font-medium"
                              : "hover:border-primary/50"
                          }`}
                        >
                          {t(m.nome)}
                        </button>
                      ),
                    )}
                  </div>
                  {modeloId && (
                    <p className="text-xs text-muted-foreground">
                      {t(MODELOS_POR_NEGOCIO.find((m) => m.id === modeloId)?.descricao ?? "")}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nome">Nome</Label>
                  <Input
                    id="nome"
                    placeholder="Ex: Triagem inicial, FAQ de suporte…"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && criarFluxo()}
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="descricao">{t("Descrição (opcional)")}</Label>
                  <Textarea
                    id="descricao"
                    placeholder={t("Para que serve este chatbot?")}
                    value={descricao}
                    onChange={(e) => setDescricao(e.target.value)}
                    rows={2}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
                <Button onClick={criarFluxo} disabled={!nome.trim() || criando}>
                  {criando ? "Criando…" : "Criar e editar"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Lista vazia */}
      {flows.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
          <GitBranch aria-hidden="true" className="h-12 w-12 text-muted-foreground/40" />
          <p className="text-lg font-medium text-muted-foreground">{t("Nenhum chatbot ainda")}</p>
          <p className="max-w-xs text-sm text-muted-foreground">
            {t("Crie um fluxo visual de perguntas e respostas — sem custo de IA, sem tokens.")}
          </p>
          <Button className="mt-2" onClick={() => setOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Criar primeiro chatbot
          </Button>
        </div>
      )}

      {/* Grid de cards */}
      {flows.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {flows.map((flow) => (
            <Card
              key={flow.id}
              className="group cursor-pointer transition-colors hover:border-primary/50"
              onClick={() => router.push(`/app/ai/chatbots/${flow.id}`)}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <GitBranch className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <CardTitle className="truncate text-base">{flow.name}</CardTitle>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLOR[flow.status]}`}
                    >
                      {STATUS_LABEL[flow.status]}
                    </span>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`${t("Ações do chatbot")} ${flow.name}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MoreHorizontal className="h-4 w-4" aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => setParaExcluir(flow)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                          {t("Excluir")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                {flow.description && (
                  <CardDescription className="mt-1 line-clamp-2 text-xs">
                    {flow.description}
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent className="pt-0">
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    {flow.is_active ? (
                      <>
                        <Circle className="h-2 w-2 fill-green-500 text-green-500" />
                        Ligado
                      </>
                    ) : (
                      <>
                        <Circle className="h-2 w-2 fill-gray-400 text-gray-400" />
                        Desligado
                      </>
                    )}
                  </span>
                  <span>
                    Atualizado{" "}
                    {new Date(flow.updated_at).toLocaleDateString(tagDeData, {
                      day: "2-digit",
                      month: "short",
                    })}
                  </span>
                </div>
                {satisfacao[flow.id] ? (
                  <div
                    className="mt-2 flex items-center gap-1 text-xs text-muted-foreground"
                    data-testid="satisfacao-do-fluxo"
                  >
                    <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-500" aria-hidden />
                    <span className="font-medium text-foreground">
                      {satisfacao[flow.id]!.media.toLocaleString(tagDeData, {
                        maximumFractionDigits: 1,
                        minimumFractionDigits: 1,
                      })}
                    </span>
                    <span>
                      · {satisfacao[flow.id]!.total}{" "}
                      {satisfacao[flow.id]!.total === 1
                        ? t("avaliação nos últimos 30 dias")
                        : t("avaliações nos últimos 30 dias")}
                    </span>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={paraExcluir !== null}
        onOpenChange={(aberto) => !aberto && setParaExcluir(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("Excluir")} &ldquo;{paraExcluir?.name}&rdquo;?
            </DialogTitle>
            <DialogDescription>
              {paraExcluir?.is_active
                ? t(
                    "Este chatbot está ligado. Desligue-o antes de excluir, para não interromper quem está conversando com ele agora.",
                  )
                : t(
                    "O chatbot some da lista junto com o histórico de conversas e as estatísticas dele. Isso não pode ser desfeito.",
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setParaExcluir(null)} disabled={excluindo}>
              {t("Cancelar")}
            </Button>
            <Button
              variant="destructive"
              onClick={excluirFluxo}
              disabled={excluindo || Boolean(paraExcluir?.is_active)}
            >
              {excluindo ? t("Excluindo…") : t("Excluir de vez")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
