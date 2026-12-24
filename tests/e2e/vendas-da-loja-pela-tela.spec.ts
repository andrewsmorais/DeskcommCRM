/**
 * E2E — painel "Vendas da loja", pela TELA, com avisos de verdade entrando pela
 * rota pública de captação.
 *
 *   1. quem abandonou, quem gerou Pix e quem pagou aparecem cada um na sua situação;
 *   2. quando o Pix é pago, a MESMA pessoa muda de situação (não vira outra linha);
 *   3. o cartão filtra a lista;
 *   4. o viewer não abre a tela — ela tem nome e telefone de comprador.
 *
 * O banco é compartilhado com as outras specs: nada aqui afirma contagem
 * absoluta, só as linhas desta spec (sufixo de timestamp).
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { expect, test, type Page } from "./helpers/test";

const APP_URL = `http://localhost:${process.env.E2E_PORT ?? "3001"}`;
const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");
const EVIDENCIA = path.join(process.cwd(), "evidence", "vendas-da-loja-pela-tela");

interface Creds {
  password: string;
  users: Record<string, { email: string }>;
}

function loadCreds(): Creds {
  const ler = () => JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
  if (!fs.existsSync(CREDS_PATH) || !ler().users?.manager || !ler().users?.viewer) {
    execFileSync("npx", ["tsx", "scripts/seed-e2e-credentials.ts"], { stdio: "inherit" });
  }
  return ler();
}

const creds = loadCreds();
const ts = Date.now();
const FINAL = String(ts).slice(-6);
const CARRINHO = `Ana Carrinho ${ts}`;
const PIX = `Bruno Pix ${ts}`;
const PAGOU = `Carla Pagou ${ts}`;

async function login(page: Page, email: string): Promise<void> {
  await page.goto(`${APP_URL}/login`);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/app\//);
}

test.describe("painel Vendas da loja", () => {
  test.setTimeout(180_000);
  test.use({ actionTimeout: 15_000 });

  test("mostra quem abandonou, quem gerou Pix e quem pagou, e acompanha a mudança", async ({
    page,
    request,
  }) => {
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    let sourceId: string | undefined;
    try {
      await login(page, creds.users.manager!.email);
      await page.goto(`${APP_URL}/app/webhooks`);
      await page.getByRole("button", { name: /Nova fonte|Criar primeira fonte/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await page.locator("#src-name").fill(`E2E Loja ${ts}`);
      for (const i of [0, 1]) {
        await dialog.getByRole("combobox").nth(i).click();
        await page.getByRole("option").first().click();
      }
      const [criacao] = await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes("/api/v1/webhook-sources") && r.request().method() === "POST",
        ),
        page.getByRole("button", { name: "Criar fonte" }).click(),
      ]);
      expect(criacao.ok()).toBeTruthy();
      const { data } = (await criacao.json()) as { data: { id: string; path_token: string } };
      sourceId = data.id;

      const aviso = async (evento: string, nome: string, n: number, pedido?: string) => {
        const r = await request.post(`${APP_URL}/api/v1/webhooks/in/${data.path_token}`, {
          data: {
            evento_da_venda: evento,
            nome,
            telefone: `119${n}8${FINAL}`,
            produto: "Kit de skincare",
            valor: "197.90",
            ...(pedido ? { id_do_pedido: `${pedido}-${ts}` } : {}),
          },
        });
        expect(r.status()).toBe(200);
      };
      await aviso("carrinho_abandonado", CARRINHO, 1);
      await aviso("aguardando_pagamento", PIX, 2, "pix");
      await aviso("aguardando_pagamento", PAGOU, 3, "pago");

      await page.goto(`${APP_URL}/app/vendas-da-loja`);
      const linha = (nome: string) => page.getByRole("row", { name: new RegExp(nome) });
      await expect(linha(CARRINHO)).toContainText("Abandonou o carrinho");
      await expect(linha(PIX)).toContainText("Gerou Pix ou boleto e não pagou");
      await expect(linha(PIX)).toContainText("Kit de skincare");
      await expect(linha(PIX)).toContainText("197,90");
      await expect(linha(PAGOU)).toContainText("Gerou Pix ou boleto e não pagou");

      await aviso("compra_aprovada", PAGOU, 3, "pago");
      await page.reload();
      await expect(linha(PAGOU)).toHaveCount(1);
      await expect(linha(PAGOU)).toContainText("Pagou");
      // Pagou logo em seguida e sem abandonar: não é recuperação.
      await expect(linha(PAGOU)).not.toContainText("Recuperado");
      await page.screenshot({ path: path.join(EVIDENCIA, "1-painel.png"), fullPage: true });

      await page.getByTestId("cartao-aguardando").click();
      await page.waitForURL(/situacao=aguardando/);
      await expect(linha(PIX)).toBeVisible();
      await expect(linha(PAGOU)).toHaveCount(0);
      await expect(linha(CARRINHO)).toHaveCount(0);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: path.join(EVIDENCIA, "2-celular-filtrado.png"), fullPage: true });
      await page.setViewportSize({ width: 1280, height: 900 });

      // A porta: o hub de Análise leva até aqui.
      await page.goto(`${APP_URL}/app/analise`);
      await page.getByRole("link", { name: /Vendas da loja/ }).first().click();
      await page.waitForURL(/\/app\/vendas-da-loja/);
    } finally {
      if (sourceId) {
        await page.request
          .delete(`${APP_URL}/api/v1/webhook-sources/${sourceId}`)
          .catch(() => undefined);
      }
    }
  });

  test("o viewer não abre a tela", async ({ page }) => {
    await login(page, creds.users.viewer!.email);
    await page.goto(`${APP_URL}/app/vendas-da-loja`);
    await expect(page.getByRole("heading", { name: "Vendas da loja" })).toHaveCount(0);
    expect(page.url()).not.toMatch(/vendas-da-loja/);
  });
});
