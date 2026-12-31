/**
 * Exporta as telas, os guias e os limites dos planos para o site do manual
 * (repositório `andrewsmorais/CRM-Manual-`). Uma fonte só: o mesmo texto que o assistente do
 * botão Ajuda lê. Uso: `npx tsx scripts/exportar-manual.ts <pasta do CRM-Manual->`
 */
import fs from "node:fs";
import path from "node:path";

import { GUIAS, MANUAL } from "@/lib/ajuda/manual";
import { LIMITES_DO_PLANO, PLANOS_COMERCIAIS, RECURSOS_DO_PLANO } from "@/lib/billing/catalogo";
import { NAV_CATALOG, NAV_GROUPS, type NavMetadata } from "@/lib/navigation/catalogo";

const pasta = process.argv[2];
if (!pasta || !fs.existsSync(path.join(pasta, "conteudo"))) {
  process.stderr.write("Diga a pasta do repositório do manual (a que tem `conteudo/`).\n");
  process.exit(1);
}
const versao = /^## \[(\d+\.\d+\.\d+)\]/m.exec(fs.readFileSync("CHANGELOG.md", "utf8"))?.[1] ?? "?";
const telas = NAV_GROUPS.map((g) => ({
  id: g.id,
  nome: g.label,
  telas: (NAV_CATALOG as readonly NavMetadata[])
    .filter((d) => d.group === g.id)
    .map((d) => ({ href: d.href, nome: d.label, resumo: d.description, papel: d.minRole ?? "viewer", ...MANUAL[d.href] })),
}));
const saida = {
  versao,
  grupos: telas,
  guias: GUIAS,
  planos: { planos: PLANOS_COMERCIAIS, limites: LIMITES_DO_PLANO, recursos: RECURSOS_DO_PLANO },
};
fs.writeFileSync(path.join(pasta, "conteudo", "do-sistema.json"), `${JSON.stringify(saida, null, 1)}\n`);
process.stdout.write(`Versão ${versao}: ${telas.reduce((n, g) => n + g.telas.length, 0)} telas e ${GUIAS.length} guias.\n`);
