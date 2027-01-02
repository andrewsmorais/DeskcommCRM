import fs from "node:fs";
import { chromium } from "@playwright/test";

const BASE = process.env.BASE;
const telas = JSON.parse(fs.readFileSync("scripts/telas/telas.json", "utf8"));
fs.mkdirSync("fotos", { recursive: true });
const b = await chromium.launch();
const c = await b.newContext({ viewport: { width: 1360, height: 850 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: "light", reducedMotion: "reduce" });
const p = await c.newPage();
p.setDefaultTimeout(20_000);
for (let i = 0; i < 4 && !/\/app/.test(p.url()); i++) {
  await p.goto(`${BASE}/login`, { waitUntil: "networkidle" }).catch(() => {});
  await p.waitForTimeout(2500);
  await p.locator("#email").fill(process.env.FOTO_EMAIL);
  await p.locator("#password").fill(process.env.FOTO_SENHA);
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL(/\/app/, { timeout: 25_000, waitUntil: "commit" }).catch(() => {});
  await p.screenshot({ path: `fotos/z_login-${i}.png` });
}
if (!/\/app/.test(p.url())) { console.error("nao entrou", p.url()); await b.close(); process.exit(1); }
const rel = [];
async function foto(nome, antes) {
  try {
    await p.waitForLoadState("networkidle", { timeout: 9_000 }).catch(() => {});
    await p.waitForTimeout(1200);
    for (const txt of ["Agora não", "Entendi", "Pular", "Recusar", "Dispensar"]) {
      const x = p.getByRole("button", { name: txt, exact: true }).first();
      if (await x.isVisible().catch(() => false)) await x.click().catch(() => {});
    }
    if (antes) await antes();
    await p.waitForTimeout(500);
    await p.screenshot({ path: `fotos/${nome}.png` });
    rel.push({ nome, url: p.url().replace(BASE, ""), titulo: await p.locator("h1").first().innerText({ timeout: 1500 }).catch(() => "") });
  } catch (e) {
    rel.push({ nome, erro: String(e).slice(0, 200) });
  }
}
for (const href of telas) {
  await p.goto(BASE + href, { waitUntil: "domcontentloaded" }).catch((e) => rel.push({ nome: href, erro: String(e).slice(0, 120) }));
  await foto(href.replace(/^\/app\//, "").replace(/\//g, "_"));
}
await p.goto(`${BASE}/app/inbox`);
await foto("x_ajuda", async () => { await p.getByTestId("botao-ajuda").click(); await p.getByTestId("ajuda-assuntos").waitFor(); });
await foto("x_ajuda-estrategia", async () => { await p.getByTestId("ajuda-assunto-negocio").click(); });
await p.goto(`${BASE}/app/team?aba=atendimento`);
await foto("x_dias-de-atendimento", async () => { await p.getByRole("button", { name: /Editar horário|Horário/ }).first().click(); await p.getByTestId("atende-1").waitFor(); });
await p.goto(`${BASE}/app/settings/tenant/agenda`);
await foto("settings_tenant_agenda");
await foto("x_intervalo", async () => { await p.getByRole("button", { name: "Novo tipo de agendamento" }).click(); await p.getByTestId("novo-tipo-intervalo").fill("10"); });
await p.goto(`${BASE}/app/settings/agenda-externa`);
await foto("settings_agenda-externa");
await foto("x_agenda-externa", async () => {
  await p.getByRole("button", { name: "Ligar uma plataforma" }).click();
  await p.locator("form[data-testid=form-agenda-externa] input").first().fill("Minha agenda antiga");
  await p.locator("input[placeholder*=ics]").fill("https://raw.githubusercontent.com/andrewsmorais/DeskcommCRM/manual/telas/scripts/telas/agenda.ics");
  await p.getByRole("button", { name: "Testar leitura" }).click();
  await p.getByTestId("resultado-do-teste").waitFor();
  await p.getByTestId("resultado-do-teste").scrollIntoViewIfNeeded();
});
await foto("x_agenda-externa-ligada", async () => { await p.getByRole("button", { name: "Salvar", exact: true }).click(); await p.getByText("Funcionando").first().waitFor(); });
await p.goto(`${BASE}/app/agenda`);
await foto("x_agenda-com-outra", async () => { await p.getByRole("button", { name: /próxim|seguinte|avançar/i }).first().click(); await p.waitForTimeout(4000); await p.getByText("Ocupado").first().scrollIntoViewIfNeeded(); await p.waitForTimeout(800); });
await p.setViewportSize({ width: 390, height: 844 });
await p.goto(`${BASE}/app/settings/agenda-externa`);
await foto("z_celular-externa", async () => { await p.getByRole("button", { name: "Editar", exact: true }).first().click(); });
fs.writeFileSync("fotos/relatorio.json", JSON.stringify(rel, null, 1));
await b.close();
