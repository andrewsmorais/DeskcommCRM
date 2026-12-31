import type { UserOrgMembership } from "@/lib/auth/types";
import { getOrganizationBilling } from "@/lib/billing";
import { assinaturaExigida, decidirAcessoPeloPlano } from "@/lib/billing/exigencia";

/**
 * Em qual empresa entra quem participa de mais de uma e não escolheu nenhuma
 * (cookie `active_org` ausente: login novo, outro aparelho, depois do "Sair").
 *
 * As que dá para USAR vêm primeiro — nem suspensas, nem sem assinatura. Antes ganhava
 * a mais antiga: quem desistiu de uma compra e depois recebeu um plano sob medida no
 * mesmo e-mail caía em "Escolha um plano" a cada login, com o plano pago na empresa ao
 * lado (auditoria run-11, LOGIN-3). A ordem original vale dentro de cada grupo, e uma
 * leitura de plano que falhou conta como utilizável (`decidirAcessoPeloPlano`).
 *
 * Só consulta o banco quando a instalação cobra assinatura e a pessoa não é isenta.
 */
export async function utilizaveisPrimeiro(
  organizacoes: UserOrgMembership[],
  opts: { isento: boolean },
): Promise<UserOrgMembership[]> {
  const conferePlano = assinaturaExigida() && !opts.isento;
  const utilizavel = await Promise.all(
    organizacoes.map(async (o) => {
      if (o.organization_status === "suspended") return false;
      if (!conferePlano) return true;
      return decidirAcessoPeloPlano(await getOrganizationBilling(o.organization_id)).liberado;
    }),
  );
  return [
    ...organizacoes.filter((_, i) => utilizavel[i]),
    ...organizacoes.filter((_, i) => !utilizavel[i]),
  ];
}
