"use client";

/**
 * Plano da organização no painel do dono da plataforma, os EXTRAS cobrados à
 * parte (prospecção, ligações, nota de voz) e o Escala por PROPOSTA — para o
 * cliente que precisa de outros números além dos pacotes do checkout (de 1 a
 * 1000 em cada um). "Preencher tudo no máximo, sem cobrança" é para a empresa do
 * próprio dono: só preenche o formulário, quem grava é o botão de ativar.
 */
import * as React from "react";
import { toast } from "sonner";
import { copyToClipboard } from "@/lib/clipboard";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  daquiDias,
  daquiUmMes,
  emCentavos,
  ExtrasDoPlano,
  QuantidadesDoPlano,
  RecursosDoPlano,
  TUDO_NO_MAXIMO,
  type Limites,
} from "@/components/admin/tenants/EscolhasDoPlano";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

type Leitura = {
  assinatura: {
    plano: string | null;
    status: string | null;
    ate: string | null;
    no_asaas: boolean;
    valor_mensal_cents: number | null;
    extras?: string[];
    recursos_desligados?: string[];
  } | null;
  cliente?: {
    nome: string | null;
    email: string | null;
    telefone: string | null;
    whatsapp_do_agente: string | null;
  } | null;
  ativo: boolean;
  limites: Partial<Limites> | null;
  pacote_base_escala: Limites;
};

export function PlanoDoTenant({ organizationId }: { organizationId: string }) {
  const t = useT();
  const tagDeIdioma = useTagDeIdioma();
  const [leitura, setLeitura] = React.useState<Leitura | null>(null);
  const [erro, setErro] = React.useState(false);
  const [limites, setLimites] = React.useState<Limites | null>(null);
  const [ate, setAte] = React.useState(daquiUmMes());
  const [valor, setValor] = React.useState("349,90");
  const [enviando, setEnviando] = React.useState(false);
  const [conflitoAsaas, setConflitoAsaas] = React.useState<string | null>(null);
  const [cobrarNoAsaas, setCobrarNoAsaas] = React.useState(true);
  const [vencimento, setVencimento] = React.useState(daquiDias(3));
  const [cpfCnpj, setCpfCnpj] = React.useState("");
  const [linkDaFatura, setLinkDaFatura] = React.useState<string | null>(null);
  const [extras, setExtras] = React.useState<string[]>([]);
  const [desligados, setDesligados] = React.useState<string[]>([]);

  const carregar = React.useCallback(async () => {
    const res = await fetch(`/api/v1/admin/tenants/${organizationId}/plano`);
    const corpo = await res.json().catch(() => null);
    if (!res.ok || !corpo?.data) {
      setErro(true);
      return;
    }
    const dados = corpo.data as Leitura;
    setLeitura(dados);
    setExtras(dados.assinatura?.extras ?? []);
    setDesligados(dados.assinatura?.recursos_desligados ?? []);
    const base = dados.pacote_base_escala;
    const atuais = dados.assinatura?.plano === "escala" ? dados.limites : null;
    setLimites({
      whatsapp: atuais?.whatsapp ?? base.whatsapp,
      agentes_ia: atuais?.agentes_ia ?? base.agentes_ia,
      chatbots: atuais?.chatbots ?? base.chatbots,
      pipelines: atuais?.pipelines ?? base.pipelines,
      usuarios: atuais?.usuarios ?? base.usuarios,
    });
    if (dados.assinatura?.plano === "escala" && dados.assinatura.valor_mensal_cents != null) {
      setValor((dados.assinatura.valor_mensal_cents / 100).toFixed(2).replace(".", ","));
    }
  }, [organizationId]);

  React.useEffect(() => {
    void carregar();
  }, [carregar]);

  function preencherNoMaximo() {
    setLimites(TUDO_NO_MAXIMO);
    setDesligados([]);
    setValor("0,00");
    setCobrarNoAsaas(false);
    setAte(daquiDias(3650));
  }

  async function ativar(substituir: boolean) {
    if (!limites) return;
    const cents = emCentavos(valor);
    if (cents === null) {
      toast.error(t("Valor mensal inválido."));
      return;
    }
    setEnviando(true);
    try {
      const res = await fetch(`/api/v1/admin/tenants/${organizationId}/plano`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          valor_mensal_cents: cents,
          limites,
          recursos_desligados: desligados,
          ...(cobrarNoAsaas
            ? {
                cobrar_no_asaas: true,
                primeiro_vencimento: vencimento,
                ...(cpfCnpj.trim() ? { cpf_cnpj: cpfCnpj.trim() } : {}),
              }
            : { ate }),
          ...(substituir ? { substituir_assinatura_asaas: true } : {}),
        }),
      });
      const corpo = await res.json().catch(() => null);
      if (res.status === 409) {
        setConflitoAsaas(corpo?.error?.message ?? t("Há uma assinatura em vigor no Asaas."));
        return;
      }
      if (!res.ok) {
        toast.error(corpo?.error?.message ?? t("Não foi possível ativar o plano sob medida."));
        return;
      }
      setConflitoAsaas(null);
      setLinkDaFatura(
        typeof corpo?.data?.link_da_fatura === "string" ? corpo.data.link_da_fatura : null,
      );
      toast.success(
        cobrarNoAsaas
          ? t("Plano sob medida ativado e cobrança mensal criada no Asaas.")
          : t("Plano sob medida ativado."),
      );
      await carregar();
    } finally {
      setEnviando(false);
    }
  }

  async function gravarExtras(proximos: string[]) {
    setEnviando(true);
    try {
      const res = await fetch(`/api/v1/admin/tenants/${organizationId}/plano`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extras: proximos }),
      });
      const corpo = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(corpo?.error?.message ?? t("Não foi possível gravar os extras."));
        return;
      }
      setExtras(proximos);
      toast.success(t("Extras atualizados."));
    } finally {
      setEnviando(false);
    }
  }

  if (erro) {
    return (
      <Card className="p-5 text-sm text-muted-foreground">
        {t("Não foi possível ler o plano desta organização.")}
      </Card>
    );
  }
  if (!leitura || !limites) return null;

  const a = leitura.assinatura;

  return (
    <Card className="space-y-5 p-5" data-testid="plano-do-tenant">
      <div>
        <h2 className="text-base font-semibold">{t("Plano")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {a?.plano
            ? `${a.plano} · ${a.status ?? "—"}${a.ate ? ` · ${t("até")} ${new Date(a.ate).toLocaleDateString(tagDeIdioma)}` : ""}${a.no_asaas ? ` · ${t("cobrado pelo Asaas")}` : ""}`
            : t("Sem assinatura.")}
          {!leitura.ativo && a?.plano ? ` · ${t("inativo")}` : ""}
        </p>
        {leitura.cliente ? (
          <p className="mt-1 text-sm text-muted-foreground" data-testid="cliente-do-plano">
            {[
              leitura.cliente.nome,
              leitura.cliente.email,
              leitura.cliente.telefone,
              leitura.cliente.whatsapp_do_agente
                ? `${t("WhatsApp do agente")}: ${leitura.cliente.whatsapp_do_agente}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
      </div>

      <div className="space-y-3 border-t pt-4">
        <h3 className="text-sm font-semibold">{t("Extras cobrados à parte")}</h3>
        <p className="text-xs text-muted-foreground">
          {t("Nenhum plano inclui estes recursos. Ligue só para quem contratou o extra com você.")}
        </p>
        {a ? (
          <ExtrasDoPlano
            ligados={extras}
            disabled={enviando}
            onChange={(v) => void gravarExtras(v)}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("Esta organização ainda não tem plano. Os extras entram junto de um plano.")}
          </p>
        )}
      </div>

      <div className="space-y-3 border-t pt-4">
        <h3 className="text-sm font-semibold">{t("Plano sob medida")}</h3>
        <p className="text-xs text-muted-foreground">
          {t(
            "Monte os números e o valor que você combinou com esta empresa — acima ou abaixo dos pacotes da página.",
          )}
        </p>
        <div className="space-y-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={enviando}
            data-testid="preencher-no-maximo"
            onClick={preencherNoMaximo}
          >
            {t("Preencher tudo no máximo, sem cobrança")}
          </Button>
          <p className="text-[11px] text-muted-foreground">
            {t("Use na sua própria empresa. Depois confira e clique em ativar.")}
          </p>
        </div>
        <QuantidadesDoPlano
          valor={limites}
          base={leitura.pacote_base_escala}
          onChange={setLimites}
        />
        <RecursosDoPlano desligados={desligados} disabled={enviando} onChange={setDesligados} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="escala-valor" className="text-xs">
              {t("Valor mensal combinado (R$)")}
            </Label>
            <Input id="escala-valor" value={valor} onChange={(e) => setValor(e.target.value)} />
          </div>
          {cobrarNoAsaas ? (
            <div className="space-y-1">
              <Label htmlFor="escala-vencimento" className="text-xs">
                {t("Primeiro vencimento")}
              </Label>
              <Input
                id="escala-vencimento"
                type="date"
                value={vencimento}
                onChange={(e) => setVencimento(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-1">
              <Label htmlFor="escala-ate" className="text-xs">
                {t("Ativo até")}
              </Label>
              <Input
                id="escala-ate"
                type="date"
                value={ate}
                onChange={(e) => setAte(e.target.value)}
              />
            </div>
          )}
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={cobrarNoAsaas}
            disabled={enviando}
            data-testid="cobrar-no-asaas"
            onChange={(e) => setCobrarNoAsaas(e.target.checked)}
          />
          {t("Cobrar todo mês pelo Asaas, no Pix")}
        </label>
        {cobrarNoAsaas ? (
          <div className="space-y-1 sm:max-w-xs">
            <Label htmlFor="escala-documento" className="text-xs">
              {t("CPF ou CNPJ (só se a empresa ainda não pagou pelo Asaas)")}
            </Label>
            <Input
              id="escala-documento"
              inputMode="numeric"
              value={cpfCnpj}
              onChange={(e) => setCpfCnpj(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              {t(
                "O acesso vale até 5 dias depois de cada vencimento; cada pagamento estende mais um mês.",
              )}
            </p>
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            {t("Sem Asaas, ninguém é cobrado: você recebe por fora e renova a data à mão.")}
          </p>
        )}

        {linkDaFatura ? (
          <div className="space-y-2 rounded-md border border-success/40 bg-success-bg p-3 text-sm">
            <p>{t("Link da primeira fatura — mande para o cliente pelo WhatsApp ou e-mail:")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={linkDaFatura}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-primary underline"
              >
                {linkDaFatura}
              </a>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  if (await copyToClipboard(linkDaFatura)) toast.success(t("Link copiado."));
                  else toast.error(t("Não consegui copiar. Selecione o link e copie à mão."));
                }}
              >
                {t("Copiar")}
              </Button>
            </div>
          </div>
        ) : null}

        {conflitoAsaas ? (
          <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <p>{conflitoAsaas}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={enviando}
              onClick={() => void ativar(true)}
            >
              {t("Substituir a cobrança antiga pela nova")}
            </Button>
          </div>
        ) : null}

        <Button disabled={enviando} onClick={() => void ativar(false)} data-testid="ativar-escala">
          {a?.plano === "escala"
            ? t("Atualizar o plano sob medida")
            : t("Ativar o plano sob medida")}
        </Button>
      </div>
    </Card>
  );
}
