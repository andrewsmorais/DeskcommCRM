/**
 * DISPARO EM MASSA — campanhas e prospecção fria — é módulo opcional da
 * instalação, desligado por padrão (`lib/instalacao/modulos.ts`).
 *
 * ─── Por que desligado ──────────────────────────────────────────────────────
 *
 * Decisão do dono do ChatAI Online (22/10/2026): o WhatsApp dos clientes entra
 * por QR code, e o que derruba número conectado assim é mandar mensagem
 * para quem não pediu — lista de campanha e esteira fria de prospecção. O
 * produto vende atendimento: responder quem chamou. Follow-up continua, porque
 * fala com quem já conversou com a empresa.
 *
 * ─── O que o desligado faz ──────────────────────────────────────────────────
 *
 * - Telas `/app/campaigns` e `/app/prospecting`: `notFound()` no layout.
 * - Rotas `/api/v1/campaigns`, `/campaign-templates`, `/campaign-suppressions`
 *   e `/prospecting`: 404, a mesma resposta de rota que não existe (o padrão
 *   de `lib/crm-b2b/route-helpers.ts`). Bloquear só o menu deixaria a rota
 *   alcançável para quem digitar o caminho ou chamar a API.
 * - Crons `campaign-worker` e `prospecting`: não enviam nada. Uma campanha que
 *   estava rodando quando o módulo foi desligado PARA — falha fechada.
 * - Itens do menu somem (`lib/navigation/catalogo.ts`, campo `modulo`).
 *
 * Nada é apagado: as linhas de campanha, destinatário e supressão ficam no
 * banco, e religar em `/admin/sistema` devolve tudo como estava.
 */
import { fail } from "@/lib/api/wrappers";
import type { BillingReadResult } from "@/lib/billing";
import { extraForaDaOrganizacao } from "@/lib/billing/extras";
import { assinaturaExigida } from "@/lib/billing/exigencia";
import { moduloLigado, type ModuloOpcional } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";

/** O disparo em massa está ligado nesta instalação? Falha fechada. */
export async function disparoEmMassaLigado(): Promise<boolean> {
  return moduloLigado(createAdminClient(), "disparo_em_massa");
}

/**
 * Primeira linha de toda rota de campanha e de prospecção: com o módulo
 * desligado devolve 404; ligado, `null` e a rota segue.
 */
export async function seDisparoEmMassaDesligado(requestId: string): Promise<Response | null> {
  if (await disparoEmMassaLigado()) return null;
  return fail("not_found", "Not found.", 404, { requestId });
}

/**
 * ─── A organização, além da instalação (pedido do dono, 09/12/2026) ─────────
 *
 * Ligar o módulo na instalação não entrega campanha nem prospecção a todos os
 * clientes: na instalação que cobra assinatura, só a empresa com o EXTRA
 * "prospeccao" ligado pelo dono da plataforma (lib/billing/extras.ts) as usa.
 * Sem cobrança (self-host comum), o módulo da instalação basta — como antes.
 */
export async function disparoEmMassaNaOrganizacao(orgId: string): Promise<boolean> {
  if (!(await disparoEmMassaLigado())) return false;
  return !(await extraForaDaOrganizacao(orgId, "prospeccao"));
}

/**
 * Os módulos que o MENU desta organização mostra: tira o disparo em massa de
 * quem não tem o extra. Pura, sobre a leitura do plano que o layout já fez —
 * nenhuma consulta a mais. Leitura indisponível não esconde (falha aberta só
 * no menu: as rotas e a tela continuam conferindo).
 */
export function modulosDoMenuDaOrganizacao(
  modulos: readonly ModuloOpcional[],
  leitura: BillingReadResult | null,
  ambiente: Record<string, string | undefined> = process.env,
): ModuloOpcional[] {
  const lista = [...modulos];
  if (!lista.includes("disparo_em_massa") || !assinaturaExigida(ambiente)) return lista;
  if (!leitura || !leitura.ok) return lista;
  const temOExtra = (leitura.billing?.extras ?? []).includes("prospeccao");
  return temOExtra ? lista : lista.filter((m) => m !== "disparo_em_massa");
}
