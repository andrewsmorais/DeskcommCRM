import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { getOrganizationBilling } from "@/lib/billing";
import { lerResumoDoInicio } from "@/lib/inicio/resumo";
import { PainelDoInicio, saudacaoDoHorario } from "./_components/PainelDoInicio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Início" };

/**
 * A tela Início — o painel da prévia "Design novo do CRM" que o dono aprovou em
 * 09/12/2026, com os números de verdade da empresa.
 *
 * Só leitura. Cada bloco é uma contagem do que outra tela já mostra (Conversas,
 * Funil, Conexões, Agentes, Atividades), lida com a sessão de quem abre — a RLS
 * decide o que entra (`lib/inicio/resumo.ts`). Bloco cuja leitura falhou mostra
 * "—" em vez de derrubar a página. As contas de mês moram em
 * `lib/inicio/periodo.ts`, com teste; o desenho, em `PainelDoInicio`.
 */
export default async function InicioPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  const fuso = org.timezone ?? "America/Sao_Paulo";

  const [resumo, plano] = await Promise.all([
    lerResumoDoInicio(org.orgId, fuso),
    getOrganizationBilling(org.orgId).catch(() => null),
  ]);
  const billing = plano && plano.ok ? plano.billing : null;

  return (
    <PainelDoInicio
      resumo={resumo}
      idioma={user.idioma}
      fuso={fuso}
      primeiroNome={(user.full_name ?? "").trim().split(/\s+/)[0] || ""}
      saudacao={saudacaoDoHorario(fuso)}
      limiteWhats={typeof billing?.limits?.whatsapp === "number" ? billing.limits.whatsapp : null}
      nomeDoPlano={billing?.plan_name ?? null}
    />
  );
}
