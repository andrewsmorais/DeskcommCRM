"use client";

/**
 * "Cliente com plano sob medida": o dono preenche os dados da pessoa, escolhe
 * quantidades, recursos, extras e cobrança, e o sistema abre a conta já com o plano
 * e manda o acesso por e-mail (`POST /api/v1/admin/tenants/sob-medida`). O link
 * também aparece aqui, para mandar pelo WhatsApp.
 */
import * as React from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  daquiDias,
  daquiUmMes,
  emCentavos,
  ExtrasDoPlano,
  QuantidadesDoPlano,
  RecursosDoPlano,
  type Limites,
} from "@/components/admin/tenants/EscolhasDoPlano";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { limitesEfetivos } from "@/lib/billing/catalogo";
import { copyToClipboard } from "@/lib/clipboard";
import { randomId } from "@/lib/random-id";

type Criado = {
  id: string;
  display_name: string;
  email: string;
  acesso: { link: string; vale_ate: string; email_enviado: boolean };
  link_da_fatura: string | null;
};

const VAZIO = { nome: "", empresa: "", email: "", documento: "", telefone: "", whatsapp: "" };

export function NovoClienteSobMedida() {
  const t = useT();
  const tagDeIdioma = useTagDeIdioma();
  const consultas = useQueryClient();
  const [pessoa, setPessoa] = React.useState(VAZIO);
  const [limites, setLimites] = React.useState<Limites>(limitesEfetivos("escala", null));
  const [desligados, setDesligados] = React.useState<string[]>([]);
  const [extras, setExtras] = React.useState<string[]>([]);
  const [valor, setValor] = React.useState("");
  const [cobrar, setCobrar] = React.useState(true);
  const [vencimento, setVencimento] = React.useState(daquiDias(3));
  const [ate, setAte] = React.useState(daquiUmMes());
  const [enviando, setEnviando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [criado, setCriado] = React.useState<Criado | null>(null);
  // A mesma chave enquanto os dados da pessoa não mudam: repetir depois de uma falha
  // continua a mesma conta, em vez de abrir outra.
  const intencao = React.useRef<{ dados: string; chave: string } | null>(null);

  const campos: { id: keyof typeof VAZIO; rotulo: string; tipo?: string; opcional?: boolean }[] = [
    { id: "nome", rotulo: t("Nome completo") },
    { id: "email", rotulo: t("E-mail do cliente"), tipo: "email" },
    { id: "documento", rotulo: t("CPF ou CNPJ") },
    { id: "telefone", rotulo: t("Telefone com DDD"), tipo: "tel" },
    { id: "whatsapp", rotulo: t("WhatsApp do agente (se já souber)"), tipo: "tel", opcional: true },
    { id: "empresa", rotulo: t("Nome da empresa (se tiver)"), opcional: true },
  ];

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const cents = emCentavos(valor || "0");
    if (cents === null) {
      setErro(t("Valor mensal inválido."));
      return;
    }
    const dados = JSON.stringify([pessoa.nome, pessoa.empresa, pessoa.email, pessoa.documento]);
    if (intencao.current?.dados !== dados) intencao.current = { dados, chave: randomId() };
    const chave = intencao.current.chave;
    setEnviando(true);
    setErro(null);
    try {
      const res = await fetch("/api/v1/admin/tenants/sob-medida", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": chave,
        },
        body: JSON.stringify({
          nome_completo: pessoa.nome,
          ...(pessoa.empresa.trim() ? { empresa: pessoa.empresa } : {}),
          email: pessoa.email,
          documento: pessoa.documento,
          telefone: pessoa.telefone,
          ...(pessoa.whatsapp.trim() ? { whatsapp_do_agente: pessoa.whatsapp } : {}),
          plano: {
            valor_mensal_cents: cents,
            limites,
            recursos_desligados: desligados,
            extras,
            ...(cobrar ? { cobrar_no_asaas: true, primeiro_vencimento: vencimento } : { ate }),
          },
        }),
      });
      const corpo = await res.json().catch(() => null);
      if (!res.ok || !corpo?.data) {
        setErro(corpo?.error?.message ?? t("Não foi possível criar a conta do cliente."));
        return;
      }
      setCriado(corpo.data as Criado);
      void consultas.invalidateQueries({ queryKey: ["admin", "tenants"] });
    } catch {
      setErro(t("Não foi possível criar a conta do cliente."));
    } finally {
      setEnviando(false);
    }
  }

  async function copiar(link: string) {
    if (await copyToClipboard(link)) toast.success(t("Link copiado."));
    else toast.error(t("Não consegui copiar. Selecione o link e copie à mão."));
  }

  if (criado)
    return (
      <Card className="mx-auto max-w-3xl space-y-4 p-5" data-testid="cliente-criado">
        <h1 className="text-xl font-semibold">{t("Conta criada, com o plano já ativo")}</h1>
        <p className="text-sm">
          {criado.acesso.email_enviado
            ? `${t("O acesso foi enviado para")} ${criado.email}.`
            : t("O e-mail não saiu. Copie o link abaixo e mande para o cliente.")}
        </p>
        <div className="space-y-1">
          <Label htmlFor="link-do-acesso">{t("Link de acesso do cliente")}</Label>
          <div className="flex gap-2">
            <Input id="link-do-acesso" readOnly value={criado.acesso.link} />
            <Button type="button" onClick={() => void copiar(criado.acesso.link)}>
              {t("Copiar")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Só funciona com o e-mail do cliente, e ele mesmo cria a senha.")} {t("Válido até")}{" "}
            {new Date(criado.acesso.vale_ate).toLocaleDateString(tagDeIdioma)}.
          </p>
        </div>
        {criado.link_da_fatura ? (
          <div className="space-y-1">
            <Label htmlFor="link-da-fatura">{t("Link da primeira fatura")}</Label>
            <div className="flex gap-2">
              <Input id="link-da-fatura" readOnly value={criado.link_da_fatura} />
              <Button
                type="button"
                variant="outline"
                onClick={() => void copiar(criado.link_da_fatura!)}
              >
                {t("Copiar")}
              </Button>
            </div>
          </div>
        ) : null}
        <Button asChild variant="outline">
          <Link href={`/admin/tenants/${criado.id}`}>
            {t("Ver ou mudar o plano deste cliente")}
          </Link>
        </Button>
      </Card>
    );

  return (
    <form onSubmit={(e) => void enviar(e)} className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("Cliente com plano sob medida")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Preencha os dados, escolha o que ele vai ter e o acesso chega no e-mail dele.")}
        </p>
      </div>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-semibold">{t("Dados do cliente")}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {campos.map((c) => (
            <div key={c.id} className="space-y-1">
              <Label htmlFor={`cliente-${c.id}`} className="text-xs">
                {c.rotulo}
              </Label>
              <Input
                id={`cliente-${c.id}`}
                type={c.tipo ?? "text"}
                inputMode={c.id === "documento" ? "numeric" : undefined}
                required={!c.opcional}
                autoComplete="off"
                value={pessoa[c.id]}
                onChange={(e) => setPessoa((p) => ({ ...p, [c.id]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            "A senha é criada pelo próprio cliente. O WhatsApp ele conecta depois, lendo o QR code.",
          )}
        </p>
      </Card>

      <Card className="space-y-5 p-5">
        <h2 className="text-base font-semibold">{t("O que ele vai ter")}</h2>
        <QuantidadesDoPlano valor={limites} onChange={setLimites} />
        <RecursosDoPlano desligados={desligados} onChange={setDesligados} disabled={enviando} />
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t("Extras cobrados à parte")}</h3>
          <ExtrasDoPlano ligados={extras} onChange={setExtras} disabled={enviando} />
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-semibold">{t("Cobrança")}</h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={cobrar}
            disabled={enviando}
            data-testid="cobrar-no-asaas"
            onChange={(e) => setCobrar(e.target.checked)}
          />
          {t("Cobrar todo mês pelo Asaas, no Pix")}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="cliente-valor" className="text-xs">
              {t("Valor mensal combinado (R$)")}
            </Label>
            <Input
              id="cliente-valor"
              inputMode="decimal"
              placeholder="0,00"
              required={cobrar}
              value={valor}
              onChange={(e) => setValor(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="cliente-data" className="text-xs">
              {cobrar ? t("Primeiro vencimento") : t("Ativo até")}
            </Label>
            <Input
              id="cliente-data"
              type="date"
              required
              value={cobrar ? vencimento : ate}
              onChange={(e) => (cobrar ? setVencimento(e.target.value) : setAte(e.target.value))}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {cobrar
            ? t(
                "O acesso vale até 5 dias depois de cada vencimento; cada pagamento estende mais um mês.",
              )
            : t("Sem Asaas, ninguém é cobrado: você recebe por fora e renova a data à mão.")}
        </p>
      </Card>

      {erro ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          {erro}
        </p>
      ) : null}
      <Button type="submit" disabled={enviando} data-testid="criar-cliente">
        {enviando ? t("Criando…") : t("Criar conta e enviar o acesso por e-mail")}
      </Button>
    </form>
  );
}
