import { notFound } from "next/navigation";

import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import { disparoEmMassaNaOrganizacao } from "@/lib/instalacao/disparo-em-massa";

/**
 * Campanhas e prospecção fria são disparo em massa: módulo opcional da
 * instalação, desligado por padrão (`lib/instalacao/disparo-em-massa.ts`).
 * Desligado, estas telas não existem para ninguém; quem liga é quem administra
 * o servidor, em `/admin/sistema`.
 */
export default async function Layout({ children }: { children: React.ReactNode }) {
  // A instalação liga o módulo; a organização precisa do extra (pedido do dono,
  // 09/12/2026). Sem organização ativa, o layout de /app já redireciona.
  const user = await loadAuthUser();
  const org = user ? await resolveActiveOrg(user) : null;
  if (!org || !(await disparoEmMassaNaOrganizacao(org.orgId))) notFound();
  return children;
}
