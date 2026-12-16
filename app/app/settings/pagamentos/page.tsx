/**
 * Configurações → Pagamentos. Onde a empresa conecta o BANCO dela para o agente
 * de IA gerar o link de pagamento e saber quando o cliente pagou (0589).
 *
 * Leitura pelo service role: `payment_connections` e `payment_charges` não têm
 * policy (só servidor). Quem autoriza é o gate de papel abaixo — `admin` da
 * organização, o mesmo de Meta Ads: é a conta bancária do negócio. A chave
 * nunca é lida nem decifrada aqui; a tela só mostra os 4 últimos caracteres.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { conexoesDaOrganizacao } from "@/lib/pagamentos/conexao";
import { linksDaOrganizacao } from "@/lib/pagamentos/links-de-produto";
import { createAdminClient } from "@/lib/supabase/admin";
import { emReais } from "@/lib/webhooks/plataformas-de-venda";

import { FormularioDePagamentos } from "./_form";
import { LinksDeProduto } from "./_links-de-produto";

export const metadata = { title: "Pagamentos" };
export const dynamic = "force-dynamic";

type Cobranca = {
  id: string;
  amount_cents: number | string;
  description: string;
  status: string;
  created_at: string;
  paid_at: string | null;
  contacts: { name: string | null; display_name: string | null; phone_number: string | null } | null;
};

export default async function PagamentosPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  // Mesma regra das ações: só o admin da organização (o dono entra pelo suporte full).
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    redirect("/403");
  }

  const admin = createAdminClient();
  const [conexoes, produtos, agentes, cobrancas] = await Promise.all([
    conexoesDaOrganizacao(admin, activeOrg.orgId).catch(() => []),
    linksDaOrganizacao(admin, activeOrg.orgId),
    admin
      .from("ai_agents")
      .select("id, name")
      .eq("organization_id", activeOrg.orgId)
      .is("archived_at", null)
      .order("name", { ascending: true })
      .limit(100),
    admin
      .from("payment_charges")
      .select("id, amount_cents, description, status, created_at, paid_at, contacts(name, display_name, phone_number)")
      .eq("organization_id", activeOrg.orgId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);
  const lista = (cobrancas.data ?? []) as unknown as Cobranca[];
  const rotuloDoEstado: Record<string, string> = {
    // Rótulos do ESTADO DA COBRANÇA, distintos dos nomes de etapa do funil de loja
    // ("Aguardando pagamento", "Pago"), que são dado do cliente e não se traduzem.
    pending: t("Esperando o cliente pagar"),
    paid: t("Paga"),
    expired: t("Link vencido"),
    canceled: t("Cancelado"),
    refunded: t("Estornado"),
  };
  const data = (iso: string) =>
    new Date(iso).toLocaleString(idioma === "es" ? "es" : "pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    });

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Pagamentos")}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(
            "Conecte o banco da sua empresa para o agente de IA gerar o link de pagamento do cliente e saber quando ele pagou. Quem não pagar pode receber o follow-up de recuperação ou ser passado para um agente de recuperação.",
          )}
        </p>
      </header>

      <div className="rounded-md border border-sky-500/40 bg-sky-500/10 p-4 text-sm">
        {t(
          "Para o funil acompanhar sozinho, crie as etapas “Aguardando pagamento” e “Pago”. Quando o agente envia o link, o negócio vai para “Aguardando pagamento” (é ali que você arma o follow-up de recuperação, em Follow-up). Quando o pagamento cai, o negócio vai para “Pago” e o follow-up para sozinho.",
        )}
      </div>

      <FormularioDePagamentos
        idioma={idioma}
        conexoes={conexoes.map((c, i) => ({
          banco: c.provedor,
          // A lista vem do escolhido por último para o mais antigo: o primeiro é o do agente.
          escolhida: i === 0,
          ambiente: c.ambiente,
          final: c.final,
          estado: c.estado,
          motivo: c.motivo,
          tetoReais: c.tetoCents === null ? null : c.tetoCents / 100,
          agenteDeRecuperacaoId: c.agenteDeRecuperacaoId,
          esperaHoras: c.esperaMinutos / 60,
          avisoCadastrado: c.avisoCadastrado,
        }))}
        agentes={((agentes.data ?? []) as { id: string; name: string }[]).map((a) => ({
          id: a.id,
          nome: a.name,
        }))}
      />

      <LinksDeProduto
        idioma={idioma}
        produtos={produtos.map((p) => ({
          id: p.id,
          plataforma: p.plataforma,
          nome: p.nome,
          preco: emReais(p.precoCents),
          link: p.link,
        }))}
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("Últimas cobranças do agente")}</h2>
        {lista.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("Nenhuma cobrança ainda. Elas aparecem aqui quando o agente gerar o primeiro link.")}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-3 font-medium">{t("Cliente")}</th>
                  <th className="p-3 font-medium">{t("O que foi cobrado")}</th>
                  <th className="p-3 font-medium">{t("Valor")}</th>
                  <th className="p-3 font-medium">{t("Situação")}</th>
                  <th className="p-3 font-medium">{t("Criada em")}</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="p-3">{rotuloDoContato(c.contacts, t)}</td>
                    <td className="p-3">{c.description}</td>
                    <td className="p-3 whitespace-nowrap">{emReais(Number(c.amount_cents))}</td>
                    <td className="p-3 whitespace-nowrap">
                      {rotuloDoEstado[c.status] ?? c.status}
                    </td>
                    <td className="p-3 whitespace-nowrap">{data(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
