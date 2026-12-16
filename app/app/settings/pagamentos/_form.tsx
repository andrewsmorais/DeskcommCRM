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
import { NOME_DO_BANCO, PROVEDORES_DE_PAGAMENTO, type ProvedorDePagamento } from "@/lib/pagamentos/tipos";

export interface ConexaoNaTela {
  banco: ProvedorDePagamento;
  /** É o banco que o agente usa para o link novo. */
  escolhida: boolean;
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

/** O tamanho mínimo do que a pessoa cola, por banco (a InfiniteTag é curta). */
const MINIMO_DA_CHAVE: Record<ProvedorDePagamento, number> = { asaas: 20, mercadopago: 20, infinitepay: 2 };

export function FormularioDePagamentos({
  idioma,
  conexoes,
  agentes,
}: {
  idioma: Idioma;
  conexoes: ConexaoNaTela[];
  agentes: { id: string; nome: string }[];
}) {
  const t = (texto: string) => traduzir(texto, idioma);
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const inicial = conexoes.find((c) => c.escolhida)?.banco ?? "asaas";
  const [banco, setBanco] = useState<ProvedorDePagamento>(inicial);
  const conexao = conexoes.find((c) => c.banco === banco) ?? null;

  const [ambiente, setAmbiente] = useState<"sandbox" | "production">(conexao?.ambiente ?? "production");
  const [chave, setChave] = useState("");
  const [teto, setTeto] = useState(conexao?.tetoReais != null ? String(conexao.tetoReais) : "");
  const [agente, setAgente] = useState(conexao?.agenteDeRecuperacaoId ?? "");
  const [espera, setEspera] = useState(String(conexao?.esperaHoras ?? 5));

  function trocarDeBanco(novo: ProvedorDePagamento) {
    const c = conexoes.find((x) => x.banco === novo) ?? null;
    setBanco(novo);
    setChave("");
    setAmbiente(c?.ambiente ?? "production");
    setTeto(c?.tetoReais != null ? String(c.tetoReais) : "");
    setAgente(c?.agenteDeRecuperacaoId ?? "");
    setEspera(String(c?.esperaHoras ?? 5));
  }

  const textos: Record<
    ProvedorDePagamento,
    { rotulo: string; exemplo: string; ajuda: string; recusada: string; semPermissao: string; foraDoAr: string }
  > = {
    asaas: {
      rotulo: t("Chave da API do Asaas"),
      exemplo: "$aact_…",
      ajuda: t(
        "No Asaas: Integrações › Chaves de API › Gerar chave. Ela fica guardada criptografada e nunca é mostrada de volta.",
      ),
      recusada: t("O Asaas recusou esta chave. Confira se copiou a chave inteira e se ela é do ambiente escolhido."),
      semPermissao: t("A chave não tem permissão suficiente. No Asaas, use uma chave com acesso a cobranças e webhooks."),
      foraDoAr: t("O Asaas não respondeu agora. Tente de novo em instantes."),
    },
    mercadopago: {
      rotulo: t("Access Token do Mercado Pago"),
      exemplo: "APP_USR-…",
      ajuda: t(
        "No Mercado Pago: Suas integrações › sua aplicação › Credenciais de produção › Access Token. Ele fica guardado criptografado e nunca é mostrado de volta.",
      ),
      recusada: t("O Mercado Pago recusou este Access Token. Confira se copiou o token inteiro, de produção."),
      semPermissao: t("Este Access Token não tem permissão para criar cobranças no Mercado Pago."),
      foraDoAr: t("O Mercado Pago não respondeu agora. Tente de novo em instantes."),
    },
    infinitepay: {
      rotulo: t("Sua InfiniteTag"),
      exemplo: "$minhaloja",
      ajuda: t(
        "É o seu nome de usuário na InfinitePay, que aparece no app com o $ na frente. Pode colar com ou sem o $.",
      ),
      recusada: t("Esta InfiniteTag não parece certa. Use só letras, números, ponto, hífen ou sublinhado."),
      semPermissao: t("A InfinitePay recusou esta InfiniteTag."),
      foraDoAr: t("A InfinitePay não respondeu agora. Tente de novo em instantes."),
    },
  };
  const texto = textos[banco];
  const nomeDoBanco = NOME_DO_BANCO[banco];

  const erros: Record<string, string> = {
    validation_failed: t("Confira os campos. Na primeira conexão, ou ao trocar o ambiente, a chave é obrigatória."),
    unauthenticated: t("Sua sessão expirou. Entre de novo."),
    forbidden_tenant: t("Você não está em nenhuma organização ativa."),
    forbidden_role: t("Só um administrador da organização pode mudar esta conexão."),
    mfa_required: t("Confirme o segundo fator para salvar esta mudança."),
    cifra_indisponivel: t(
      "Esta instalação está sem a chave mestra de criptografia, e a chave não foi gravada. Quem instalou o sistema precisa configurá-la.",
    ),
    chave_recusada: texto.recusada,
    sem_permissao: texto.semPermissao,
    banco_indisponivel: texto.foraDoAr,
    agente_invalido: t("O agente escolhido não existe mais. Escolha outro."),
    erro_ao_gravar: t("Não consegui gravar agora. Tente de novo em instantes."),
  };

  const tetoNumero = teto.trim() ? Number(teto.replace(",", ".")) : null;
  const esperaNumero = Number(espera.replace(",", "."));
  const trocouAmbiente = banco === "asaas" && !!conexao && conexao.ambiente !== ambiente;
  const precisaDeChave = !conexao || trocouAmbiente;
  const valido =
    (!precisaDeChave || chave.trim().length >= MINIMO_DA_CHAVE[banco]) &&
    (tetoNumero === null || (Number.isFinite(tetoNumero) && tetoNumero > 0)) &&
    Number.isFinite(esperaNumero) &&
    esperaNumero >= 0.5 &&
    esperaNumero <= 168;

  function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    startTransition(async () => {
      const r = await salvarConexaoDePagamento({
        banco,
        ambiente,
        chave: chave.trim() || undefined,
        teto_reais: tetoNumero,
        agente_de_recuperacao_id: agente || null,
        espera_horas: esperaNumero,
      });
      if (r.ok) {
        setChave("");
        toast.success(
          banco === "asaas" && r.avisoCadastrado
            ? t("Banco conectado. O aviso de pagamento foi cadastrado no Asaas.")
            : t("Conexão salva. O agente passa a cobrar por este banco."),
        );
        router.refresh();
        return;
      }
      toast.error(erros[r.error] ?? t("Não consegui salvar agora."));
    });
  }

  function desconectar() {
    startTransition(async () => {
      const r = await desconectarBancoDePagamento(banco);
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
        <div className="flex flex-col gap-2">
          <Label htmlFor="banco">{t("Banco")}</Label>
          <select
            id="banco"
            className={CLASSE_DO_SELECT}
            value={banco}
            onChange={(e) => {
              const v = PROVEDORES_DE_PAGAMENTO.find((p) => p === e.target.value);
              if (v) trocarDeBanco(v);
            }}
          >
            {PROVEDORES_DE_PAGAMENTO.map((p) => {
              const c = conexoes.find((x) => x.banco === p);
              return (
                <option key={p} value={p}>
                  {NOME_DO_BANCO[p]}
                  {c ? (c.escolhida ? ` — ${t("usado pelo agente")}` : ` — ${t("conectado")}`) : ""}
                </option>
              );
            })}
          </select>
          <p className="text-xs text-muted-foreground">
            {t("Você pode conectar mais de um. O link novo do agente sai do último banco que você salvou.")}
          </p>
        </div>

        {conexao && (
          <div
            className={
              conexao.estado === "active"
                ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm"
                : "rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm"
            }
          >
            {conexao.estado === "active"
              ? `${nomeDoBanco} ${t("conectado.")}`
              : `${t("A conexão com o banco está com problema:")} ${nomeDoBanco}.`}{" "}
            {conexao.final ? `${t("Chave terminada em")} ${conexao.final}. ` : ""}
            {conexao.estado === "error" && conexao.motivo ? `${conexao.motivo} ` : ""}
            {conexao.escolhida
              ? t("É por este banco que o agente cobra.")
              : t("O agente está cobrando por outro banco. Salvar aqui passa a usar este.")}{" "}
            {banco === "asaas"
              ? conexao.avisoCadastrado
                ? t("O aviso de pagamento está cadastrado: o pagamento aparece na hora.")
                : t(
                    "O aviso de pagamento não foi cadastrado no Asaas. O sistema confere os pagamentos a cada 15 minutos.",
                  )
              : t("O aviso de pagamento vai junto em cada link: o pagamento aparece na hora.")}
          </div>
        )}

        {banco === "infinitepay" && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            {t(
              "Na InfinitePay, o pagamento é confirmado pelo aviso que ela manda na hora em que o cliente paga — e cada aviso é conferido de novo na InfinitePay antes de valer. O link dela não vence sozinho: depois de 24 horas o sistema o marca como vencido, e se o cliente pagar depois, o pagamento ainda é registrado.",
            )}
          </p>
        )}

        {banco === "asaas" && (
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
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="chave">{texto.rotulo}</Label>
          <Input
            id="chave"
            type={banco === "infinitepay" ? "text" : "password"}
            autoComplete="off"
            value={chave}
            onChange={(e) => setChave(e.target.value)}
            placeholder={precisaDeChave ? texto.exemplo : t("Guardada — preencha só para trocar")}
          />
          <p className="text-xs text-muted-foreground">{texto.ajuda}</p>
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
              {t("De meia hora a 7 dias (168 horas). Antes de passar, o sistema confere no banco que o pagamento não caiu.")}
            </p>
          </div>
        )}

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={isPending || !valido}>
            {isPending
              ? t("Salvando…")
              : !conexao
                ? t("Conectar")
                : conexao.escolhida
                  ? t("Salvar")
                  : t("Salvar e usar este banco")}
          </Button>
          {conexao && (
            <Button type="button" variant="outline" disabled={isPending} onClick={desconectar}>
              {t("Desconectar")}
            </Button>
          )}
        </div>

        {conexao && (
          <p className="text-xs text-muted-foreground">
            {t("Desconectar apaga a chave guardada. As cobranças já feitas continuam na lista abaixo.")}
          </p>
        )}
      </form>
    </Card>
  );
}
