"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { removerLinkDeProduto, salvarLinkDeProduto } from "@/app/actions/settings/conexaoDePagamento";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import {
  CONFIRMA_SOZINHO,
  MAXIMO_DE_PRODUTOS,
  NOME_DA_PLATAFORMA,
  PLATAFORMAS_DE_PRODUTO,
  type PlataformaDeProduto,
} from "@/lib/pagamentos/links-de-produto";

export interface ProdutoNaTela {
  id: string;
  plataforma: PlataformaDeProduto;
  nome: string;
  preco: string;
  link: string;
}

const CLASSE_DO_SELECT =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

export function LinksDeProduto({ idioma, produtos }: { idioma: Idioma; produtos: ProdutoNaTela[] }) {
  const t = (texto: string) => traduzir(texto, idioma);
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [plataforma, setPlataforma] = useState<PlataformaDeProduto>("kiwify");
  const [nome, setNome] = useState("");
  const [preco, setPreco] = useState("");
  const [link, setLink] = useState("");

  const erros: Record<string, string> = {
    validation_failed: t("Confira os campos: nome, preço e link são obrigatórios."),
    link_de_outra_plataforma: t("Este link não é do checkout da plataforma escolhida. Cole o link de pagamento do produto, começando com https."),
    limite_de_produtos: t("Você chegou ao limite de 30 produtos. Remova um para cadastrar outro."),
    link_repetido: t("Este link já está cadastrado."),
    unauthenticated: t("Sua sessão expirou. Entre de novo."),
    forbidden_tenant: t("Você não está em nenhuma organização ativa."),
    forbidden_role: t("Só um administrador da organização pode mudar esta conexão."),
    mfa_required: t("Confirme o segundo fator para salvar esta mudança."),
    erro_ao_gravar: t("Não consegui gravar agora. Tente de novo em instantes."),
  };

  const precoNumero = Number(preco.replace(/\./g, "").replace(",", "."));
  const valido = nome.trim().length >= 2 && Number.isFinite(precoNumero) && precoNumero > 0 && link.trim().length >= 10;

  function adicionar(evento: React.FormEvent) {
    evento.preventDefault();
    startTransition(async () => {
      const r = await salvarLinkDeProduto({ plataforma, nome: nome.trim(), preco_reais: precoNumero, link: link.trim() });
      if (r.ok) {
        setNome("");
        setPreco("");
        setLink("");
        toast.success(t("Produto cadastrado. O agente já pode mandar este link."));
        router.refresh();
        return;
      }
      toast.error(erros[r.error] ?? t("Não consegui salvar agora."));
    });
  }

  function remover(id: string) {
    startTransition(async () => {
      const r = await removerLinkDeProduto(id);
      if (r.ok) {
        toast.success(t("Produto removido."));
        router.refresh();
        return;
      }
      toast.error(erros[r.error] ?? t("Não consegui remover agora."));
    });
  }

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold">{t("Links dos produtos (Kiwify, Cakto, Hotmart, Kirvano, Stone e Ton)")}</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(
            "Essas plataformas não deixam o agente criar um link com qualquer valor: cada produto tem o link de checkout dele. Cadastre aqui os produtos que você vende, e o agente manda o link certo quando o cliente decidir comprar.",
          )}
        </p>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          {t(
            "Para o negócio ir para “Pago” sozinho, ligue o aviso de venda da plataforma em Conexões (webhook de entrada). Kiwify, Cakto e Hotmart já funcionam. Kirvano, Stone e Ton ainda não: o link é enviado, mas a confirmação do pagamento é manual por enquanto. Na Stone e na Ton, crie o link no app da sua conta e cole aqui.",
          )}
        </p>
      </div>

      <Card className="p-6">
        <form onSubmit={adicionar} className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="plataforma">{t("Plataforma")}</Label>
            <select
              id="plataforma"
              className={CLASSE_DO_SELECT}
              value={plataforma}
              onChange={(e) => {
                const v = PLATAFORMAS_DE_PRODUTO.find((p) => p === e.target.value);
                if (v) setPlataforma(v);
              }}
            >
              {PLATAFORMAS_DE_PRODUTO.map((p) => (
                <option key={p} value={p}>
                  {NOME_DA_PLATAFORMA[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="produto-nome">{t("Nome do produto")}</Label>
            <Input id="produto-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t("Ex.: Curso completo")} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="produto-preco">{t("Preço (R$)")}</Label>
            <Input id="produto-preco" inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="197,90" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="produto-link">{t("Link de checkout do produto")}</Label>
            <Input id="produto-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://pay.kiwify.com.br/…" />
          </div>
          <div className="md:col-span-2">
            <Button type="submit" disabled={isPending || !valido || produtos.length >= MAXIMO_DE_PRODUTOS}>
              {isPending ? t("Salvando…") : t("Adicionar produto")}
            </Button>
          </div>
        </form>
      </Card>

      {produtos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Nenhum produto cadastrado ainda.")}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="p-3 font-medium">{t("Produto")}</th>
                <th className="p-3 font-medium">{t("Plataforma")}</th>
                <th className="p-3 font-medium">{t("Preço")}</th>
                <th className="p-3 font-medium">{t("Confirmação do pagamento")}</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {produtos.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="p-3">
                    <div>{p.nome}</div>
                    <div className="max-w-xs truncate text-xs text-muted-foreground">{p.link}</div>
                  </td>
                  <td className="p-3 whitespace-nowrap">{NOME_DA_PLATAFORMA[p.plataforma]}</td>
                  <td className="p-3 whitespace-nowrap">{p.preco}</td>
                  <td className="p-3 whitespace-nowrap">
                    {CONFIRMA_SOZINHO[p.plataforma] ? t("Pelo aviso de venda") : t("Manual por enquanto")}
                  </td>
                  <td className="p-3 text-right">
                    <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={() => remover(p.id)}>
                      {t("Remover")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
