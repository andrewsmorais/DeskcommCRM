import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { MontarAtendimento } from "./_components/MontarAtendimento";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Montar meu atendimento" };

/**
 * Escolha o ramo e o CRM monta o agente de IA e o chatbot de uma vez.
 * Criar agente é de `admin` (mesma regra de `POST /api/v1/ai/agents`).
 */
export default async function MontarAtendimentoPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) redirect("/403");
  return <MontarAtendimento />;
}
