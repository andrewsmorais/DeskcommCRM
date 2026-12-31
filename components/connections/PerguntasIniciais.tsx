"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

const ROTA = "/api/v1/channels/redes/perguntas";
const QUATRO = [0, 1, 2, 3] as const;

/** Até 4 botões para quem abre a conversa do Instagram pela primeira vez. */
export function PerguntasIniciais({ canalId }: { canalId: string }) {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  const [perguntas, setPerguntas] = useState<string[] | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function abrir() {
    setAberto(true);
    setPerguntas(null);
    try {
      const r = await apiClient.get<{ data: { perguntas: string[] } }>(`${ROTA}?canal=${canalId}`);
      setPerguntas(QUATRO.map((i) => r.data.perguntas[i] ?? ""));
    } catch (e) {
      setAberto(false);
      toast.error(e instanceof Error ? e.message : t("O Instagram não respondeu agora. Tente de novo."));
    }
  }

  async function salvar() {
    if (!perguntas) return;
    setSalvando(true);
    try {
      await apiClient.put(ROTA, { canal: canalId, perguntas: perguntas.map((p) => p.trim()).filter(Boolean) });
      toast.success(t("Perguntas salvas no Instagram."));
      setAberto(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("O Instagram não respondeu agora. Tente de novo."));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void abrir()}>
        {t("Perguntas iniciais")}
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Perguntas iniciais")}</DialogTitle>
            <DialogDescription>
              {t("Aparecem como botões para quem abre o seu direct pela primeira vez. O toque chega como mensagem, e o chatbot ou a IA responde.")}
            </DialogDescription>
          </DialogHeader>
          {perguntas === null ? (
            <p role="status" className="text-sm">
              {t("Carregando…")}
            </p>
          ) : (
            <div className="space-y-3">
              {QUATRO.map((i) => (
                <div key={i} className="space-y-1.5">
                  <Label htmlFor={`pergunta-${i}`}>
                    {t("Pergunta")} {i + 1}
                  </Label>
                  <Input
                    id={`pergunta-${i}`}
                    maxLength={80}
                    value={perguntas[i] ?? ""}
                    placeholder={i === 0 ? t("Ex.: Quais são os horários?") : undefined}
                    onChange={(e) => setPerguntas(perguntas.map((p, n) => (n === i ? e.target.value : p)))}
                  />
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAberto(false)}>
              {t("Cancelar")}
            </Button>
            <Button disabled={perguntas === null || salvando} onClick={() => void salvar()}>
              {salvando ? t("Salvando…") : t("Salvar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
