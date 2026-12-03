/**
 * Passo 14 do caminho até a VPS do ChatAI Online: as telas novas que vieram do
 * produto original em novembro, abertas e usadas PELA TELA por um admin de
 * empresa, numa instalação fresca (o banco do CI nasce do `baseline.sql`).
 *
 *   1. Contatos — marcar um contato na lista abre a barra "N marcado(s)".
 *   2. Desempenho — o quadro "Por etiqueta" aparece.
 *   3. Agenda — marcar compromisso mostra "Equipe no compromisso".
 *   4. Follow-up — a paleta do construtor oferece "Atualizar o card".
 *   5. Automações — o editor tem "Rodar no máximo uma vez por contato".
 *
 * Fora daqui, e por quê: a "Agenda do celular" lê os contatos de um WhatsApp
 * PAREADO, e pareamento pede um celular de verdade lendo o QR code.
 *
 * Fotos em `evidence/telas-novas-pela-tela/` (sobem como artefato da parte 6).
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";
import { expect, test } from "./helpers/test";

const EVIDENCIA = path.join(process.cwd(), "evidence", "telas-novas-pela-tela");
let creds: CredsE2E;

test.use({ viewport: { width: 1600, height: 900 } });

test.beforeAll(() => {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  // Tipo de agendamento, horário de atendimento e responsável: sem eles o painel
  // de marcação não abre. Idempotente — outras specs da parte também o chamam.
  execFileSync("npx", ["tsx", "scripts/seed-e2e-agenda.ts"], { stdio: "inherit" });
  creds = lerCreds();
});

test("[P1] as telas novas abrem e respondem pela tela", async ({ page }) => {
  test.setTimeout(240_000);
  creds = await loginComoAdmin(page, creds);
  const foto = (nome: string) =>
    page.screenshot({ path: path.join(EVIDENCIA, nome), fullPage: true });

  await test.step("Contatos: marcar um contato abre a barra de marcados", async () => {
    const nome = `Cliente Lote ${Date.now().toString().slice(-6)}`;
    const criou = await page.request.post("/api/v1/contacts", { data: { name: nome } });
    expect(criou.ok(), await criou.text()).toBe(true);

    await page.goto("/app/contacts");
    await page.getByRole("checkbox", { name: `Marcar ${nome}` }).check();
    const barra = page.getByRole("region", { name: "Contatos marcados" });
    await expect(barra).toBeVisible();
    await expect(barra).toContainText("1 marcado");
    await foto("1-contatos-selecao-em-lote.png");
  });

  await test.step("Desempenho: o quadro Por etiqueta aparece", async () => {
    await page.goto("/app/metrics");
    await expect(page.getByText(/^Por etiqueta/).first()).toBeVisible({ timeout: 20_000 });
    await foto("2-desempenho-por-etiqueta.png");
  });

  await test.step("Agenda: marcar compromisso mostra a equipe", async () => {
    await page.goto("/app/agenda");
    await expect(page.getByTestId("tela-agenda")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /novo agendamento/i }).click();
    const painel = page.getByTestId("painel-de-marcacao");
    await expect(painel).toBeVisible({ timeout: 10_000 });
    // A equipe mora no formulário do Sheet, acima do painel de horários.
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText("Equipe no compromisso")).toBeVisible();
    await expect(sheet.getByTestId("convidados-da-equipe")).toBeVisible();
    await foto("3-agenda-equipe-no-compromisso.png");
    await page.keyboard.press("Escape");
  });

  await test.step("Follow-up: a paleta oferece Atualizar o card", async () => {
    await page.goto("/app/ai/followups");
    const nomeDoFluxo = `Telas novas ${Date.now()}`;
    await page.getByRole("button", { name: "Novo fluxo" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nome").fill(nomeDoFluxo);
    await dialog.getByRole("button", { name: "Criar fluxo" }).click();
    await expect(dialog).not.toBeVisible();
    await page.locator("li", { hasText: nomeDoFluxo }).getByRole("link").click();
    await page.waitForURL(/\/app\/ai\/followups\/[0-9a-f-]+$/);
    const paleta = page.getByTestId("node-palette");
    await expect(paleta).toBeVisible();
    await expect(paleta.getByText("Atualizar o card")).toBeVisible();
    await foto("4-followup-atualizar-o-card.png");
  });

  await test.step("Automações: o editor limita por contato", async () => {
    await page.goto("/app/webhooks");
    await page.getByRole("tab", { name: "Automações" }).click();
    await page.getByRole("button", { name: /Nova automação/ }).click();
    const editor = page.getByRole("dialog");
    const limite = editor.getByTestId("limite-por-contato");
    await expect(limite).toBeVisible();
    await expect(limite.getByText("Rodar no máximo uma vez por contato")).toBeVisible();
    await foto("5-automacao-uma-vez-por-contato.png");
  });
});
