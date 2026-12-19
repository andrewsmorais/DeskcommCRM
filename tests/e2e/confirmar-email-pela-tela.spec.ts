/**
 * Conta criada pela página de vendas: só entra no CRM depois de abrir o link do
 * e-mail (decisão do dono em 03/12/2026; regra em `lib/auth/email-a-confirmar.ts`).
 *
 * A conta é criada aqui como o `create-payment` da página a cria: confirmada no
 * provedor de login, com `app_metadata.email_a_confirmar = true`, admin da
 * própria organização. Pela tela:
 *
 *   1. o login leva a "Confirme seu e-mail", e o CRM fica fechado;
 *   2. abrir o link assinado libera a entrada.
 *
 * O envio do e-mail em si depende da Resend/SMTP da instalação, que o CI não
 * tem: a tela mostra o aviso de envio desligado, e o link é montado aqui com a
 * mesma chave derivada do servidor (`lib/auth/chave-de-assinatura.ts`, rótulo
 * `confirmar-email`; raiz `LINK_SIGNING_SECRET` ou a service role).
 *
 * Fotos em `evidence/confirmar-email-pela-tela/` (sobem como artefato da parte 6).
 */
import { createHmac, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { expect, test } from "./helpers/test";

const EVIDENCIA = path.join(process.cwd(), "evidence", "confirmar-email-pela-tela");
const { url, serviceRole } = credenciaisSupabaseDeTeste();
const db = createClient(url, serviceRole, { auth: { persistSession: false } });

const EMAIL = `checkout-${Date.now()}@example.test`;
const SENHA = `Senha-${randomUUID().slice(0, 12)}`;
const ORG = randomUUID();
let userId = "";

/** O mesmo formato de `gerarToken` em `lib/auth/confirmacao-de-email.ts`. */
function linkDeConfirmacao(id: string, email: string): string {
  const dedicada = (process.env.LINK_SIGNING_SECRET ?? "").trim();
  const raiz = dedicada.length >= 32 ? dedicada : serviceRole.trim();
  expect(raiz.length, "raiz da chave de assinatura ausente no ambiente da suíte").toBeGreaterThanOrEqual(32);
  const segredo = createHmac("sha256", raiz).update("crm:assinatura:confirmar-email", "utf8").digest("hex");
  const expira = Date.now() + 60 * 60 * 1000;
  const sig = createHmac("sha256", segredo)
    .update(`confirmar-email|${id}|${email.toLowerCase()}|${expira}`)
    .digest("base64url");
  return `/auth/confirmar-email?t=${id}.${expira}.${sig}`;
}

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeAll(async () => {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  const { data, error } = await db.auth.admin.createUser({
    email: EMAIL,
    password: SENHA,
    email_confirm: true,
    app_metadata: { email_a_confirmar: true },
    user_metadata: { name: "Cliente do Checkout", full_name: "Cliente do Checkout" },
  });
  if (error || !data.user) throw new Error(`criar a conta: ${error?.message}`);
  userId = data.user.id;
  const { error: orgErro } = await db.from("organizations").insert({
    id: ORG,
    slug: `checkout-${ORG.slice(0, 8)}`,
    legal_name: "Loja do Checkout",
    display_name: "Loja do Checkout",
  });
  if (orgErro) throw new Error(`criar a organização: ${orgErro.message}`);
  const { error: vinculoErro } = await db.from("user_organizations").insert({
    organization_id: ORG,
    user_id: userId,
    role: "admin",
    accepted_at: new Date().toISOString(),
  });
  if (vinculoErro) throw new Error(`vincular: ${vinculoErro.message}`);
});

test.afterAll(async () => {
  await db.from("user_organizations").delete().eq("organization_id", ORG);
  await db.from("organizations").delete().eq("id", ORG);
  if (userId) await db.auth.admin.deleteUser(userId);
});

test("[P0] conta do checkout confirma o e-mail antes de entrar", async ({ page }) => {
  test.setTimeout(120_000);

  await test.step("o login leva a Confirme seu e-mail, e o CRM fica fechado", async () => {
    await page.goto("/login");
    await page.locator("#email").fill(EMAIL);
    await page.locator("#password").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/confirmar-email$/, { timeout: 30_000 });
    const cartao = page.getByTestId("confirmar-email");
    await expect(cartao.getByRole("heading", { name: "Confirme seu e-mail" })).toBeVisible();
    await expect(cartao).toContainText(EMAIL);
    // Na primeira abertura o link sai sozinho; sem e-mail no CI, o aviso diz isso.
    await expect(page.getByTestId("confirmar-email-estado")).toBeVisible({ timeout: 20_000 });
    await page.screenshot({
      path: path.join(EVIDENCIA, "1-confirme-seu-email.png"),
      fullPage: true,
    });

    await page.goto("/app/inbox");
    await expect(page).toHaveURL(/\/confirmar-email$/);
    const api = await page.request.get("/api/v1/ai/agents");
    expect(api.status()).toBe(403);
    expect(((await api.json()) as { error: { code: string } }).error.code).toBe(
      "email_nao_confirmado",
    );
  });

  await test.step("abrir o link SÓ mostra o botão; filtro de e-mail que abre o link não confirma", async () => {
    await page.goto(linkDeConfirmacao(userId, EMAIL));
    await expect(page.getByTestId("confirmar-email-botao")).toBeVisible({ timeout: 30_000 });
    const { data } = await db.auth.admin.getUserById(userId);
    expect(data.user?.app_metadata?.email_a_confirmar).toBe(true);
    await page.screenshot({ path: path.join(EVIDENCIA, "2a-link-mostra-o-botao.png"), fullPage: true });
  });

  await test.step("clicar no botão do link libera a entrada", async () => {
    await page.getByTestId("confirmar-email-botao").click();
    await expect(page).not.toHaveURL(/\/confirmar-email|\/login/, { timeout: 30_000 });
    await page.screenshot({
      path: path.join(EVIDENCIA, "2-email-confirmado-entrou.png"),
      fullPage: true,
    });
    const { data } = await db.auth.admin.getUserById(userId);
    expect(data.user?.app_metadata?.email_a_confirmar).toBe(false);
  });

  await test.step("link mexido não vale", async () => {
    const r = await page.request.get(
      `/auth/confirmar-email?t=${userId}.9999999999999.${"A".repeat(43)}`,
      { maxRedirects: 0 },
    );
    expect(r.status()).toBe(307);
    expect(r.headers()["location"]).toContain("/login?error=link_invalido");
  });
});
