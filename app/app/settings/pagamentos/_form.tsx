"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  desconectarBancoDePagamento,
  salvarConexaoDePagamento,
} from "@/app/actions/settings/conexaoDePagamento";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

export interface ConexaoNaTela {
  ambiente: "sandbox" | "production";
  final: string | null;
  estado: "active" | "error";
  motivo: string | null;
  tetoReais: number | null;
  agenteDeRecuperacaoId: string | null;
  esperaHoras: number;
  avisoCadastrado: boolean;
}

const CLASSE_DO_SELECT =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

export function FormularioDePagamentos({
  idioma,
  conexao,
  agentes,
}: {
  idioma: Idioma;
  conexao: ConexaoNaTela | null;
  agentes: { id: string; nome: string }[];
}) {
  const t = (texto: string) => traduzir(texto, idioma);
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [ambiente, setAmbiente] = useState<"sandbox" | "production">(conexao?.ambiente ?? "production");
  const [chave, setChave] = useState("");
  const [teto, setTeto] = useState(conexao?.tetoReais != null ? String(conexao.tetoReais) : "");
  const [agente, setAgente] = useState(conexao?.agenteDeRecuperacaoId ?? "");
  const [espera, setEspera] = useState(String(conexao?.esperaHoras ?? 5));

  const erros: Record<string, string> = {
    validation_failed: t("Confira os campos. Na primeira conexão, ou ao trocar o ambiente, a chave é obrigatória."),
    unauthenticated: t("Sua sessão expirou. Entre de novo."),
    forbidden_tenant: t("Você não está em nenhuma organização ativa."),
    forbidden_role: t("Só um administrador da organização pode mudar esta conexão."),
    mfa_required: t("Confirme o segundo fator para salvar esta mudança."),
    cifra_indisponivel: t(
      "Esta instalação está sem a chave mestra de criptografia, e a chave não foi gravada. Quem instalou o sistema precisa configurá-la.",
    ),
    chave_recusada: t("O Asaas recusou esta chave. Confira se copiou a chave inteira e se ela é do ambiente escolhido."),
    sem_permissao: t("A chave não tem permissão suficiente. No Asaas, use uma chave com acesso a cobranças e webhooks."),
    banco_indisponivel: t("O Asaas não respondeu agora. Tente de novo em instantes."),
    agente_invalido: t("O agente escolhido não existe mais. Escolha outro."),
    erro_ao_gravar: t("Não consegui gravar agora. Tente de novo em instantes."),
  };

  const tetoNumero = teto.trim() ? Number(teto.replace(",", ".")) : null;
  const esperaNumero = Number(espera.replace(",", "."));
  const trocouAmbiente = !!conexao && conexao.ambiente !== ambiente;
  const precisaDeChave = !conexao || trocouAmbiente;
  const valido =
    (!precisaDeChave || chave.trim().length >= 20) &&
    (tetoNumero === null || (Number.isFinite(tetoNumero) && tetoNumero > 0)) &&
    Number.isFinite(esperaNumero) &&
    esperaNumero >= 0.5 &&
    esperaNumero <= 168;

  function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    startTransition(async () => {
      const r = await salvarConexaoDePagamento({
        ambiente,
        chave: chave.trim() || undefined,
        teto_reais: tetoNumero,
        agente_de_recuperacao_id: agente || null,
        espera_horas: esperaNumero,
      });
      if (r.ok) {
        setChave("");
        toast.success(
          r.avisoCadastrado
            ? t("Banco conectado. O aviso de pagamento foi cadastrado no Asaas.")
            : t("Conexão salva."),
        );
        router.refresh();
        return;
      }
      toast.error(erros[r.error] ?? t("Não consegui salvar agora."));
    });
  }

  function desconectar() {
    startTransition(async () => {
      const r = await desconectarBancoDePagamento();
      if (r.ok) {
        setChave("");
        toast.success(t("Banco desconectado."));
        router.refresh();
        return;
      }
      toast.error(erros[r.error] ?? t("Não consegui desconectar agora."));
    });
  }

  return (
    <Card className="p-6">
      <form onSubmit={salvar} className="flex flex-col gap-5">
        {conexao && (
          <div
            className={
              conexao.estado === "active"
                ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm"
                : "rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm"
            }
          >
            {conexao.estado === "active" ? t("Asaas conectado.") : t("A conexão com o Asaas está com problema.")}{" "}
            {conexao.final ? `${t("Chave terminada em")} ${conexao.final}. ` : ""}
            {conexao.estado === "error" && conexao.motivo ? `${conexao.motivo} ` : ""}
            {conexao.avisoCadastrado
              ? t("O aviso de pagamento está cadastrado: o pagamento aparece na hora.")
              : t(
                  "O aviso de pagamento não foi cadastrado no Asaas. O sistema confere os pagamentos a cada 15 minutos.",
                )}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="ambiente">{t("Ambiente")}</Label>
          <select
            id="ambiente"
            className={CLASSE_DO_SELECT}
            value={ambiente}
            onChange={(e) => setAmbiente(e.target.value === "sandbox" ? "sandbox" : "production")}
          >
            <option value="production">{t("Produção (cobranças de verdade)")}</option>
            <option value="sandbox">{t("Teste (sandbox do Asaas, dinheiro de mentira)")}</option>
          </select>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="chave">{t("Chave da API do Asaas")}</Label>
          <Input
            id="chave"
            type="password"
            autoComplete="off"
            value={chave}
            onChange={(e) => setChave(e.target.value)}
            placeholder={precisaDeChave ? "$aact_…" : t("Guardada — preencha só para trocar")}
          />
          <p className="text-xs text-muted-foreground">
            {t(
              "No Asaas: Integrações › Chaves de API › Gerar chave. Ela fica guardada criptografada e nunca é mostrada de volta.",
            )}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="teto">{t("Valor máximo por cobrança (opcional)")}</Label>
          <Input
            id="teto"
            inputMode="decimal"
            value={teto}
            onChange={(e) => setTeto(e.target.value)}
            placeholder="5000"
          />
          <p className="text-xs text-muted-foreground">
            {t("Em reais. Acima disso o agente não gera o link e pede ajuda de uma pessoa. Em branco, sem limite.")}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="agente">{t("Quem cuida de quem não pagou")}</Label>
          <select
            id="agente"
            className={CLASSE_DO_SELECT}
            value={agente}
            onChange={(e) => setAgente(e.target.value)}
          >
            <option value="">{t("Só o follow-up de recuperação (padrão)")}</option>
            {agentes.map((a) => (
              <option key={a.id} value={a.id}>
                {t("Passar a conversa para o agente")} {a.nome}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            {t(
              "O follow-up manda as mensagens nos tempos que você montar. O agente de recuperação conversa de verdade, responde dúvidas e gera um link novo quando o cliente quiser.",
            )}
          </p>
        </div>

        {agente && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="espera">{t("Depois de quantas horas sem pagamento passar para o agente")}</Label>
            <Input
              id="espera"
              inputMode="decimal"
              value={espera}
              onChange={(e) => setEspera(e.target.value)}
              placeholder="5"
            />
            <p className="text-xs text-muted-foreground">
              {t("De meia hora a 7 dias (168 horas). Antes de passar, o sistema confere no Asaas que o pagamento não caiu.")}
            </p>
          </div>
        )}

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={isPending || !valido}>
            {isPending ? t("Salvando…") : conexao ? t("Salvar") : t("Conectar")}
          </Button>
          {conexao && (
            <Button type="button" variant="outline" disabled={isPending} onClick={desconectar}>
              {t("Desconectar")}
            </Button>
          )}
        </div>

        {conexao && (
          <p className="text-xs text-muted-foreground">
            {t(
              "Desconectar apaga a chave guardada e tira o aviso da sua conta do Asaas. As cobranças já feitas continuam na lista abaixo.",
            )}
          </p>
        )}
      </form>
    </Card>
  );
}
