"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import {
  CAMPOS_DO_MENU,
  nomesParaOAgente,
  personalizarModelo,
} from "@/lib/atendimento/nomes-do-menu";
import { PACOTES_POR_NEGOCIO, modeloDoPacote } from "@/lib/atendimento/pacotes";
import { montarIdeia } from "@/lib/chatbot/ideias";
import { randomId } from "@/lib/random-id";

type Resultado = { agenteId: string; chatbotId: string | null; motivo?: string };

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
  // Listas que o cliente escreve para o menu ("Profissionais", "Serviços").
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  // Parte 2: a IA da plataforma escreve "Sobre a empresa"; o texto volta para revisão.
  const [descricao, setDescricao] = useState("");
  const [instrucoes, setInstrucoes] = useState<string | null>(null);
  const [ia, setIa] = useState<{ disponivel: boolean; restantes: number; limite: number } | null>(
    null,
  );
  const [adaptando, setAdaptando] = useState(false);
  const [erroDaIa, setErroDaIa] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/atendimento/texto-com-ia")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.data && setIa(j.data))
      .catch(() => null);
  }, []);

  const pacote = PACOTES_POR_NEGOCIO.find((p) => p.id === id) ?? null;
  const modelo = pacote ? modeloDoPacote(pacote) : undefined;

  function escolher(novo: string) {
    setId(novo);
    setNomes({});
    setErro(null);
    // O texto adaptado é composto com as regras do ramo: trocou de ramo, recomeça.
    setInstrucoes(null);
    setErroDaIa(null);
    const p = PACOTES_POR_NEGOCIO.find((x) => x.id === novo);
    if (p) setNome(t(p.nomeDoAgente));
  }

  async function adaptar() {
    if (!pacote || descricao.trim().length < 20) return;
    setAdaptando(true);
    setErroDaIa(null);
    try {
      const res = await fetch("/api/v1/atendimento/texto-com-ia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pacote_id: pacote.id, descricao: descricao.trim() }),
      }).catch(() => null);
      const json = res ? await res.json().catch(() => null) : null;
      if (res?.ok && json?.data?.instrucoes) {
        setInstrucoes(json.data.instrucoes);
        setIa((atual) => (atual ? { ...atual, restantes: json.data.restantes } : atual));
        return;
      }
      if (res?.status === 429 && json?.error?.code === "limite_diario") {
        setIa((atual) => (atual ? { ...atual, restantes: 0 } : atual));
      }
      const restantes = json?.error?.details?.restantes;
      if (typeof restantes === "number") {
        setIa((atual) => (atual ? { ...atual, restantes } : atual));
      }
      setErroDaIa(
        json?.error?.message ?? t("A IA não conseguiu escrever o texto agora. Tente de novo."),
      );
    } finally {
      setAdaptando(false);
    }
  }

  async function montar() {
    if (!pacote || !modelo || !nome.trim()) return;
    if (instrucoes !== null && instrucoes.trim().length < 10) {
      setErro(t("As instruções do agente estão vazias. Escreva o texto ou volte ao texto pronto."));
      return;
    }
    setMontando(true);
    setErro(null);
    try {
      const resAgente = await fetch("/api/v1/ai/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nome.trim(),
          version: {
            system_prompt: [
              (instrucoes ?? pacote.instrucoes).trim(),
              nomesParaOAgente(pacote.id, nomes),
            ]
              .filter(Boolean)
              .join("\n\n"),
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
          body: JSON.stringify({ grafo: montarIdeia(personalizarModelo(modelo, nomes), randomId) }),
        }).catch(() => null);
        if (aplicou?.ok) chatbotId = jsonFluxo.data.id;
      }
      // Motivo da recusa (ex.: dado inválido), para não mandar repetir às cegas.
      // Erro 5xx traz texto técnico do banco: não vai para o cliente.
      const motivo: string | undefined =
        chatbotId || !resFluxo || resFluxo.status >= 500 ? undefined : jsonFluxo?.error?.message;
      setResultado({ agenteId, chatbotId, motivo });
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
            {resultado.motivo && <span className="mt-1 block">{resultado.motivo}</span>}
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
          {(CAMPOS_DO_MENU[pacote.id] ?? []).map((campo) => (
            <div key={campo.passo} className="space-y-1.5">
              <Label htmlFor={`menu-${campo.passo}`}>
                {t(campo.rotulo)} {t("(opcional, separe por vírgula)")}
              </Label>
              <Input
                id={`menu-${campo.passo}`}
                value={nomes[campo.passo] ?? ""}
                placeholder={campo.exemplo}
                onChange={(e) => setNomes((a) => ({ ...a, [campo.passo]: e.target.value }))}
              />
            </div>
          ))}
          {ia?.disponivel && (
            <div className="space-y-2 rounded-md border p-3">
              <Label htmlFor="descricao-do-negocio">
                {t("Adaptar ao seu negócio com IA (opcional)")}
              </Label>
              <Textarea
                id="descricao-do-negocio"
                rows={4}
                maxLength={1500}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder={t(
                  "Ex.: Barbearia do Zé, no bairro Centro. Corte, barba e sobrancelha. Atendemos de terça a sábado, das 9h às 19h. Aceitamos Pix e cartão. Falamos de um jeito descontraído.",
                )}
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  'Conte o nome, os serviços, os horários, o endereço e o jeito de falar. A IA escreve a parte "Sobre a empresa" do agente; as regras de segurança do seu ramo continuam iguais. Você revisa antes de criar.',
                )}{" "}
                {t("Restam {n} de {total} hoje.")
                  .replace("{n}", String(ia.restantes))
                  .replace("{total}", String(ia.limite))}
              </p>
              {erroDaIa && (
                <p role="alert" className="rounded-md border border-destructive/40 p-2 text-sm">
                  {erroDaIa}
                </p>
              )}
              <Button
                variant="outline"
                onClick={adaptar}
                disabled={adaptando || ia.restantes <= 0 || descricao.trim().length < 20}
              >
                {adaptando ? t("Escrevendo…") : t("Adaptar com IA")}
              </Button>
            </div>
          )}
          {instrucoes !== null && (
            <div className="space-y-1.5">
              <Label htmlFor="instrucoes-do-agente">
                {t("Instruções do agente (revise antes de criar)")}
              </Label>
              <Textarea
                id="instrucoes-do-agente"
                rows={14}
                value={instrucoes}
                onChange={(e) => setInstrucoes(e.target.value)}
              />
              <Button variant="ghost" size="sm" onClick={() => setInstrucoes(null)}>
                {t("Voltar ao texto pronto")}
              </Button>
            </div>
          )}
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
