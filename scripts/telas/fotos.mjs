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
await foto("x_conversa-aberta", () => p.getByText("Júlia Andrade").first().click().then(() => p.waitForTimeout(3500)));
await p.goto(`${BASE}/app/kanban`);
await foto("x_funil", async () => { if (!(await p.getByText("Quer marcar").first().isVisible().catch(() => false))) { await p.getByText("Atendimento do salão").first().click(); await p.waitForTimeout(3500); } });
await p.goto(`${BASE}/app/ai/chatbots/00000000-0000-4000-8000-00000000cb01`);
await foto("x_chatbot-aberto", () => p.waitForTimeout(3000));
await p.goto(`${BASE}/app/ai/agents`);
await foto("x_agente-aberto", () => p.getByText("Bela, atendente").first().click().then(() => p.waitForTimeout(4000)));
await p.goto(`${BASE}/app/inicio`);
await foto("x_ajuda", () => p.getByTestId("botao-ajuda").click().then(() => p.waitForTimeout(1500)));
await foto("x_ajuda-estrategia", () => p.getByTestId("ajuda-assunto-negocio").click());
await p.setViewportSize({ width: 390, height: 844 });
await p.goto(`${BASE}/app/inbox`);
await foto("x_celular-conversas");
fs.writeFileSync("fotos/relatorio.json", JSON.stringify(rel, null, 1));
await b.close();
