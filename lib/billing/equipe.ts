import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrganizationBilling, type OrganizationBilling } from "@/lib/billing";
import { assinaturaExigida } from "@/lib/billing/exigencia";
import { comReservaDeCota } from "./reserva";

export class ErroDaCotaDeEquipe extends Error {
  constructor(
    public readonly code: "billing_limit" | "billing_unavailable" | "billing_inactive",
    public readonly status: 403 | 503,
    message: string,
  ) {
    super(message);
    this.name = "ErroDaCotaDeEquipe";
  }
}

/**
 * Quantas pessoas da equipe o plano permite (`PLANOS_COMERCIAIS[plano].usuarios`,
 * ou a proposta do Escala). Desde 27/10/2026 o preço é por plano, então
 * `subscriptions.seats` deixou de ser a cota. Limite ausente ou inválido vale 0:
 * dado ruim nunca vira equipe ilimitada.
 */
export function vagasDaEquipe(billing: OrganizationBilling): number {
  const v = billing.limits?.usuarios;
  if (v === -1) return -1;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;
}

export async function consultarCotaDaEquipe(db: SupabaseClient, orgId: string) {
  const [membros, convites, leitura] = await Promise.all([
    db
      .from("user_organizations")
      .select("user_id, role, provisional_until_handover")
      .eq("organization_id", orgId)
      .is("revoked_at", null),
    db
      .from("team_invites")
      .select("email")
      .eq("organization_id", orgId)
      .is("revoked_at", null)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString()),
    getOrganizationBilling(orgId),
  ]);
  if (membros.error || convites.error || !leitura.ok)
    throw new ErroDaCotaDeEquipe(
      "billing_unavailable",
      503,
      "Não foi possível conferir as vagas da equipe. Tente novamente.",
    );
  const humanos = (membros.data ?? []).filter(
    // Quem criou a conta pelo painel só segura o lugar até o cliente aceitar: não
    // pode ocupar a vaga dele (plano sob medida de 1 usuário travava no convite).
    (m) => m.role !== "ai_operator" && !m.provisional_until_handover,
  );
  const emailsAtivos = new Set<string>();
  for (const m of humanos) {
    const { data, error } = await db.auth.admin.getUserById(m.user_id);
    if (error)
      throw new ErroDaCotaDeEquipe(
        "billing_unavailable",
        503,
        "Não foi possível conferir os membros. Tente novamente.",
      );
    if (data.user?.email) emailsAtivos.add(data.user.email.trim().toLowerCase());
  }
  const reservas = new Set(
    (convites.data ?? [])
      .map((c) => c.email.trim().toLowerCase())
      .filter((e) => !emailsAtivos.has(e)),
  );
  return {
    billing: leitura.billing,
    ocupados: humanos.length,
    reservados: reservas.size,
    reservas,
    emailsAtivos,
  };
}

/** Reserva e aceite disputam a mesma trava de organização em todos os processos. */
export async function comCotaDeEquipe<T>(
  db: SupabaseClient,
  orgId: string,
  alvo: { userId?: string; email?: string },
  operacao: () => Promise<T>,
): Promise<T> {
  return comReservaDeCota(orgId, "atendentes", async () => {
    if (alvo.userId) {
      const { data, error } = await db
        .from("user_organizations")
        .select("id")
        .eq("organization_id", orgId)
        .eq("user_id", alvo.userId)
        .is("revoked_at", null)
        .maybeSingle();
      if (error)
        throw new ErroDaCotaDeEquipe(
          "billing_unavailable",
          503,
          "Não foi possível conferir o vínculo.",
        );
      if (data) return operacao(); // Replay de quem já ocupa a vaga, inclusive no downgrade.
    }
    if (!assinaturaExigida()) return operacao(); // Sem planos à venda, sem limite de atendentes.
    const cota = await consultarCotaDaEquipe(db, orgId);
    if (!cota.billing?.is_active)
      throw new ErroDaCotaDeEquipe(
        "billing_inactive",
        403,
        "Confira a assinatura em Plano e cobrança antes de ampliar a equipe.",
      );
    const email = alvo.email?.trim().toLowerCase();
    const jaReservado = Boolean(
      email && (cota.reservas.has(email) || cota.emailsAtivos.has(email)),
    );
    // Reserva própria não conta duas vezes. Redução de plano não apaga pessoas.
    const vagas = vagasDaEquipe(cota.billing);
    if (!jaReservado && vagas !== -1 && cota.ocupados + cota.reservados >= vagas) {
      throw new ErroDaCotaDeEquipe(
        "billing_limit",
        403,
        `O plano ${cota.billing.plan_name} permite ${vagas} usuários e as vagas estão ocupadas ou reservadas. Revogue um convite ou mude de plano em Plano e cobrança.`,
      );
    }
    if (vagas !== -1 && cota.ocupados >= vagas && alvo.userId) {
      throw new ErroDaCotaDeEquipe(
        "billing_limit",
        403,
        "Não há vaga para outro membro. Peça ao administrador para conferir Plano e cobrança.",
      );
    }
    return operacao();
  });
}
