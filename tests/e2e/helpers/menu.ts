import { expect, type Locator, type Page } from "@playwright/test";

/**
 * O menu do computador desde o design de 09/12/2026 (a prévia aprovada pelo
 * dono): DUAS peças em vez da lista lateral.
 *
 *   - a coluna de ícones da esquerda — `nav` "Seções do menu" — com um ícone por
 *     seção (Atendimento, CRM, Agente de IA, Canais, Análise, Configurações);
 *   - as pílulas do topo — `nav` "Navegação principal" — com as telas DA seção
 *     aberta (no CRM: Funis, Contatos, Tarefas, Ver tudo em CRM).
 *
 * Juntas, mostram as mesmas telas que a lista mostrava. No celular continua a
 * gaveta com a lista inteira, e ela também se chama "Navegação principal".
 *
 * Toda spec que chegava a uma tela "pelo menu" passa a fazer o caminho que a
 * pessoa faz: ícone da seção, depois a pílula.
 */

export const secoesDoMenu = (page: Page): Locator =>
  page.getByRole("navigation", { name: "Seções do menu" });

export const paginasDaSecao = (page: Page): Locator =>
  page.getByRole("navigation", { name: "Navegação principal" });

/** Nome do ícone de cada seção, como a coluna o anuncia. */
export type Secao = "Atendimento" | "CRM" | "Agente de IA" | "Canais" | "Análise" | "Configurações";

const ID_DA_SECAO: Record<Secao, string> = {
  Atendimento: "atendimento",
  CRM: "crm",
  "Agente de IA": "ia",
  Canais: "canais",
  Análise: "analise",
  Configurações: "organizacao",
};

/**
 * Clica no ícone da seção e espera as pílulas do topo mostrarem as telas dela.
 * Devolve a barra de pílulas, para a spec seguir clicando nela.
 */
export async function abrirSecao(page: Page, secao: Secao): Promise<Locator> {
  await secoesDoMenu(page).getByRole("link", { name: secao, exact: true }).click();
  const paginas = paginasDaSecao(page);
  await expect(paginas).toHaveAttribute("data-secao", ID_DA_SECAO[secao], { timeout: 30_000 });
  return paginas;
}

/** O caminho inteiro: ícone da seção, depois a pílula da tela. */
export async function irPeloMenu(page: Page, secao: Secao, tela: string): Promise<void> {
  const paginas = await abrirSecao(page, secao);
  await paginaNoTopo(paginas, tela).click();
}

/**
 * A pílula de uma tela, pelo NOME. O nome acessível da pílula pode trazer junto
 * o que mora dentro dela — o contador (“Fila 3”) e o aviso do ponto de saúde
 * das conexões —, então a busca ancora no COMEÇO do nome e não exige o nome
 * inteiro: “Conexões” acha “Conexões Conexão com problema”, e não acha “Ver
 * tudo em Canais”.
 */
export function paginaNoTopo(paginas: Locator, tela: string): Locator {
  const escapado = tela.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return paginas.getByRole("link", { name: new RegExp(`^${escapado}(?:\\s|$)`) });
}
