/**
 * As novidades das versões, para o assistente de ajuda responder pelo sistema de HOJE.
 *
 * PURO: tira do CHANGELOG o que foi adicionado ou alterado da 2.0.0 em diante. O corte da
 * versão (`scripts/cortar-release.ts`) grava o resultado em `novidades.gerado.ts`, então
 * ninguém precisa lembrar de ensinar o assistente. O que é só do dono da plataforma ou do
 * servidor fica de fora: quem pergunta é cliente.
 */
const SO_DO_DONO = /painel do dono|assistente do dono|dono da plataforma|Admin ›|Gerenciar organizações|update\.sh|\bVPS\b/i;

export function novidadesDoChangelog(changelog: string, maximo = 45_000): string {
  const partes: string[] = [];
  let total = 0;
  for (const bloco of changelog.split(/^## \[/m).slice(1)) {
    const versao = /^(\d+)\.\d+\.\d+/.exec(bloco);
    if (!versao) continue;
    if (Number(versao[1]) < 2) break;
    const itens = bloco
      .split(/^### /m)
      .slice(1)
      .filter((s) => /^(Adicionado|Alterado)/.test(s))
      .flatMap((s) => s.split(/^- (?=\*\*)/m).slice(1))
      .map((i) => i.replace(/\*\*/g, "").replace(/\s+/g, " ").trim())
      .filter((i) => i && !SO_DO_DONO.test(i));
    if (itens.length === 0) continue;
    const texto = `Versão ${versao[0]}:\n${itens.map((i) => `- ${i}`).join("\n")}`;
    // As mais novas primeiro: o que não cabe é o mais antigo, que já está no manual.
    if (total + texto.length > maximo) break;
    total += texto.length;
    partes.push(texto);
  }
  return partes.join("\n\n");
}

/** O arquivo inteiro que o corte da versão grava. */
export const arquivoDeNovidades = (changelog: string): string =>
  `/** GERADO de CHANGELOG.md por \`scripts/cortar-release.ts\`. Não edite à mão. */\nexport const NOVIDADES = ${JSON.stringify(novidadesDoChangelog(changelog))};\n`;
