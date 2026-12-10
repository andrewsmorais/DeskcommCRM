import { NAV_DESTINATIONS, type NavGroup, type NavDestination } from "./registry";

/**
 * Qual seção do menu a tela aberta pertence — a pílula escura da coluna de
 * ícones e as pílulas do topo saem desta resposta.
 *
 * Função pura e separada do componente porque a regra tem casos que só se veem
 * em teste: tela que não está no menu (só no hub, como Produtos dentro do CRM),
 * rota filha (`/app/ai/agents/123`) e prefixo que engana (`/app/ai` não pode
 * casar `/app/aiqualquer`).
 *
 * Ordem da busca, do mais específico ao mais vago:
 *   1. o destino do catálogo com o MAIOR href que é prefixo da rota — inclusive
 *      os que só vivem no hub. O grupo dele é a seção;
 *   2. o hub de um grupo (`/app/crm`, `/app/settings`);
 *   3. nenhum — quem chama decide o que mostrar (a primeira seção visível).
 *
 * Só devolve grupo que está em `grupos` (o que o papel vê): uma rota de um grupo
 * escondido não acende pílula de seção que a pessoa não tem.
 */
export function secaoDaRota(
  pathname: string,
  grupos: ReadonlyArray<{ group: NavGroup; items: NavDestination[] }>,
): NavGroup["id"] | null {
  const visiveis = new Set(grupos.map((g) => g.group.id));
  const casa = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  let melhor: { id: NavGroup["id"]; tamanho: number } | null = null;
  for (const d of NAV_DESTINATIONS) {
    if (!visiveis.has(d.group) || !casa(d.href)) continue;
    if (!melhor || d.href.length > melhor.tamanho) melhor = { id: d.group, tamanho: d.href.length };
  }
  for (const g of grupos) {
    const hub = g.group.hub?.href;
    if (hub && casa(hub) && (!melhor || hub.length > melhor.tamanho)) {
      melhor = { id: g.group.id, tamanho: hub.length };
    }
  }
  return melhor?.id ?? null;
}

/** Para onde o ícone de uma seção leva: a primeira tela dela, ou o hub. */
export function entradaDaSecao(g: { group: NavGroup; items: NavDestination[] }): string | null {
  return g.items[0]?.href ?? g.group.hub?.href ?? null;
}
