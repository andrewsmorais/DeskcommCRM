"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { PACOTES_POR_NEGOCIO, modeloDoPacote } from "@/lib/atendimento/pacotes";
import { montarIdeia } from "@/lib/chatbot/ideias";
import { randomId } from "@/lib/random-id";

type Resultado = { agenteId: string; chatbotId: string | null };

/**
 * "Montar meu atendimento" — sem IA: o cliente escolhe o ramo e criamos, de uma
 * vez, o agente (texto pronto) e o chatbot (menu pronto). Os dois nascem como
 * RASCUNHO: o agente sem número de WhatsApp e o chatbot desligado. Nada vai ao ar
 * sozinho; quem publica e liga é o cliente, depois de revisar.
 */
export function MontarAtendimento() {
  const t = useT();
  const [id, setId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [montando, setMontando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const pacote = PACOTES_POR_NEGOCIO.find((p) => p.id === id) ?? null;
  const modelo = pacote ? modeloDoPacote(pacote) : undefined;

  function escolher(novo: string) {
    setId(novo);
    setErro(null);
    const p = PACOTES_POR_NEGOCIO.find((x) => x.id === novo);
    if (p) setNome(t(p.nomeDoAgente));
  }

  async function montar() {
    if (!pacote || !modelo || !nome.trim()) return;
    setMontando(true);
    setErro(null);
    try {
      const resAgente = await fetch("/api/v1/ai/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nome.trim(),
          version: {
            system_prompt: pacote.instrucoes,
            handoff_keywords: pacote.passarParaEquipe,
            // Rascunho: o número de WhatsApp se escolhe ao publicar.
            channel_session_id: null,
          },
        }),
      }).catch(() => null);
      const jsonAgente = resAgente ? await resAgente.json().catch(() => null) : null;
      const agenteId: string | undefined = jsonAgente?.data?.agent?.id;
      if (!resAgente?.ok || !agenteId) {
        // Mensagem do servidor (ex.: limite de agentes do plano) — já vem traduzida.
        setErro(
          jsonAgente?.error?.message ??
            t("Não deu para criar o agente agora. Nada foi criado; tente de novo."),
        );
        return;
      }

      // O agente já existe. Se o chatbot falhar, não desfazemos o agente: o
      // cliente já tem o texto e termina o menu pela lâmpada do editor.
      let chatbotId: string | null = null;
      const resFluxo = await fetch("/api/v1/chatbot-flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: t(modelo.nome), description: t(modelo.descricao) }),
      }).catch(() => null);
      const jsonFluxo = resFluxo ? await resFluxo.json().catch(() => null) : null;
      if (resFluxo?.ok && jsonFluxo?.data?.id) {
        const aplicou = await fetch(`/api/v1/chatbot-flows/${jsonFluxo.data.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ grafo: montarIdeia(modelo, randomId) }),
        }).catch(() => null);
        if (aplicou?.ok) chatbotId = jsonFluxo.data.id;
      }
      setResultado({ agenteId, chatbotId });
    } finally {
      setMontando(false);
    }
  }

  if (resultado) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-5 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("Pronto! Seu atendimento foi montado")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(
            "Criamos tudo como rascunho. Nada foi ao ar: revise os textos, escolha o número de WhatsApp do agente e só então publique e ligue.",
          )}
        </p>
        {!resultado.chatbotId && (
          <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
            {t(
              "O agente foi criado, mas não deu para criar o chatbot. Em Chatbots, use Novo chatbot e escolha o mesmo modelo.",
            )}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href={`/app/ai/agents/${resultado.agenteId}`}>{t("Revisar o agente")}</Link>
          </Button>
          {resultado.chatbotId && (
            <Button asChild variant="outline">
              <Link href={`/app/ai/chatbots/${resultado.chatbotId}`}>{t("Revisar o chatbot")}</Link>
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Montar meu atendimento")}</h1>
        <p className="text-sm text-muted-foreground">
          {t(
            "Escolha o seu ramo. Criamos, de uma vez, o agente de IA com as instruções prontas e o chatbot com o menu pronto. Tudo fica como rascunho para você revisar antes de ligar.",
          )}
        </p>
      </header>

      <div
        role="radiogroup"
        aria-label={t("Qual é o seu ramo?")}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
      >
        {PACOTES_POR_NEGOCIO.map((p) => {
          const m = modeloDoPacote(p);
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={id === p.id}
              onClick={() => escolher(p.id)}
              className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                id === p.id ? "border-primary bg-primary/5" : "hover:border-primary/50"
              }`}
            >
              <span className="font-medium">{t(m?.nome ?? p.nomeDoAgente)}</span>
              <span className="block text-xs text-muted-foreground">{t(m?.descricao ?? "")}</span>
            </button>
          );
        })}
      </div>

      {pacote && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="nome-do-agente">{t("Nome do agente")}</Label>
            <Input id="nome-do-agente" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">
            {t(
              "Você poderá editar tudo depois. Os ramos de saúde (clínica, dentista, estética, farmácia) já saem com a regra de não dar orientação de saúde e passar para a equipe.",
            )}
          </p>
          {erro && (
            <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
              {erro}
            </p>
          )}
          <Button onClick={montar} disabled={montando || !nome.trim()}>
            {montando ? t("Montando…") : t("Montar agente e chatbot")}
          </Button>
        </div>
      )}
    </div>
  );
}
