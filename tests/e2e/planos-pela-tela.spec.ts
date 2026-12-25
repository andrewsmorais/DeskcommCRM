/**
 * Os três planos do ChatAI Online, provados PELA TELA com a camada comercial
 * LIGADA — o estado da VPS que vende (`EXIGIR_ASSINATURA=true`).
 *
 * O servidor da suíte roda com a camada DESLIGADA (é o padrão do produto e as
 * outras specs dependem disso). Por isso esta spec sobe um SEGUNDO `next start`,
 * do mesmo build, com a variável ligada, numa porta própria — e o derruba no fim.
 *
 * Quem entra é o `e2e-admin`: admin de empresa, NÃO dono da plataforma (o seed
 * de atualização revoga a promoção dele). É exatamente o cliente final: o dono
 * da plataforma é isento da cobrança e veria tudo liberado.
 *
 * O que fica provado (docs/chataionline/DECISOES-DO-DONO.md):
 *   1. Essencial: a tela de cobrança mostra o plano, "Sem limite" para IA, e um
 *      recurso do Impulso aparece trancado; a cota de agentes barra o 2º agente.
 *   2. Subir para o Impulso libera o recurso trancado.
 *   3. Período vencido fecha o CRM e leva à tela de assinatura.
 *   4. O cliente não vê empresa de IA, modelo, chave nem limite no agente, e as
 *      telas Credenciais e Provedores lhe respondem 403.
 *
 * A assinatura semeada e os planos criados aqui são apagados no fim: as specs
 * seguintes da parte usam o mesmo banco, e o gatilho de cota do banco vale
 * sempre que existe assinatura (ele não conhece a variável de ambiente).
 */
import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";
import { expect, test } from "./helpers/test";

const PORTA = 3191;
const BASE = `http://localhost:${PORTA}`;
const PORTA_DA_SUITE = process.env.E2E_PORT ?? "3001";
const EVIDENCIA = path.join(process.cwd(), "evidence", "planos-pela-tela");

const { url, serviceRole } = credenciaisSupabaseDeTeste();
const db = createClient(url, serviceRole, { auth: { persistSession: false } });

const PLANOS = [
  { slug: "essencial", name: "Essencial", price_monthly: 8990 },
  { slug: "impulso", name: "Impulso", price_monthly: 14990 },
  { slug: "escala", name: "Escala", price_monthly: 34990 },
] as const;

let servidor: ChildProcess | null = null;
let creds: CredsE2E;
let orgId = "";
let assinaturaId = "";
const planosCriados: string[] = [];
const idDoPlano: Record<string, string> = {};

async function esperarOServidor(): Promise<void> {
  const limite = Date.now() + 120_000;
  while (Date.now() < limite) {
    try {
      const r = await fetch(`${BASE}/login`, { redirect: "manual" });
      if (r.status > 0) return;
    } catch {
      // ainda subindo
    }
    await new Promise((ok) => setTimeout(ok, 1_000));
  }
  throw new Error(`o segundo next start (porta ${PORTA}) não respondeu em 120 s`);
}

async function mudarAssinatura(campos: Record<string, unknown>): Promise<void> {
  const { error } = await db.from("subscriptions").update(campos).eq("id", assinaturaId);
  if (error) throw new Error(`atualizar a assinatura: ${error.message}`);
}

const diasDaqui = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

test.use({ baseURL: BASE });

test.describe.serial("os três planos pela tela, com a cobrança ligada", () => {
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    creds = lerCreds();
    orgId = (JSON.parse(fs.readFileSync(".e2e-creds.json", "utf8")) as { org_id: string }).org_id;
    expect(orgId, "o .e2e-creds.json não tem org_id").toBeTruthy();

    // Catálogo: só cria o que falta, e lembra o que criou para apagar no fim.
    for (const p of PLANOS) {
      const { data: existente } = await db
        .from("plans")
        .select("id")
        .eq("slug", p.slug)
        .maybeSingle();
      if (existente) {
        idDoPlano[p.slug] = existente.id as string;
        continue;
      }
      const { data, error } = await db
        .from("plans")
        .insert({ ...p, limits: {}, features: [] })
        .select("id")
        .single();
      if (error) throw new Error(`criar o plano ${p.slug}: ${error.message}`);
      idDoPlano[p.slug] = data.id as string;
      planosCriados.push(data.id as string);
    }

    const { data: sub, error } = await db
      .from("subscriptions")
      .insert({
        organization_id: orgId,
        plan_id: idDoPlano.essencial,
        plan_type: "essencial",
        status: "active",
        seats: 1,
        billing_cycle: "monthly",
        current_period_start: diasDaqui(-1),
        current_period_end: diasDaqui(29),
      })
      .select("id")
      .single();
    if (error) throw new Error(`semear a assinatura: ${error.message}`);
    assinaturaId = sub.id as string;

    servidor = spawn("pnpm", ["exec", "next", "start", "--port", String(PORTA)], {
      env: { ...process.env, EXIGIR_ASSINATURA: "true", PORT: String(PORTA) },
      stdio: "ignore",
    });
    await esperarOServidor();
  });

  test.afterAll(async () => {
    servidor?.kill("SIGTERM");
    if (assinaturaId) await db.from("subscriptions").delete().eq("id", assinaturaId);
    if (planosCriados.length > 0) await db.from("plans").delete().in("id", planosCriados);
  });

  test("[P0] os três planos e o agente do cliente, pela tela", async ({ page }) => {
    test.setTimeout(240_000);
    // UM login só: o código TOTP é de uso único por janela de 30 s, e cada
    // login a mais custaria uma janela inteira.
    creds = await loginComoAdmin(page, creds);

    await test.step("Essencial: o plano aparece, a IA não tem limite e o que é do Impulso fica trancado", async () => {
      await page.goto("/app/settings/billing");
      await expect(page.getByRole("heading", { name: "Plano e cobrança" })).toBeVisible();
      await expect(page.getByText("Essencial", { exact: true }).first()).toBeVisible();
      const usoDeIa = page
        .locator("div.flex")
        .filter({ has: page.getByText("Uso de IA", { exact: true }) })
        .last();
      await expect(usoDeIa).toContainText("Sem limite");
      await expect(page.locator("li").filter({ hasText: "Comandas e propostas" })).toContainText(
        "A partir de Impulso",
      );
      await page.screenshot({
        path: path.join(EVIDENCIA, "1-essencial-cobranca.png"),
        fullPage: true,
      });

      await page.goto("/app/comandas");
      await expect(page.getByTestId("fora-do-plano-comandas_e_propostas")).toBeVisible();
      await expect(page.getByText("Disponível a partir do plano Impulso")).toBeVisible();
      await page.screenshot({ path: path.join(EVIDENCIA, "2-essencial-comandas-trancada.png") });
    });

    await test.step("Essencial: a cota de agentes barra o agente a mais", async () => {
      // O Essencial tem 1 agente. A organização da suíte já nasce com o agente
      // padrão, então o próximo é recusado pelo servidor.
      const { count } = await db
        .from("ai_agents")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .is("archived_at", null);
      expect(
        count ?? 0,
        "a organização da suíte deveria ter ao menos 1 agente",
      ).toBeGreaterThanOrEqual(1);
      const resposta = await page.request.post("/api/v1/ai/agents", {
        data: { name: "Agente a mais" },
      });
      expect(resposta.status()).toBe(403);
      expect(((await resposta.json()) as { error: { code: string } }).error.code).toBe(
        "billing_limit",
      );
    });

    await test.step("subir para o Impulso libera o que estava trancado", async () => {
      await mudarAssinatura({ plan_id: idDoPlano.impulso, plan_type: "impulso" });
      await page.goto("/app/comandas");
      await expect(page.getByTestId("fora-do-plano-comandas_e_propostas")).toHaveCount(0);
      await page.goto("/app/settings/billing");
      await expect(page.getByText("Impulso", { exact: true }).first()).toBeVisible();
      await expect(page.locator("li").filter({ hasText: "Comandas e propostas" })).toContainText(
        "Incluído",
      );
      await page.screenshot({
        path: path.join(EVIDENCIA, "3-impulso-cobranca.png"),
        fullPage: true,
      });
    });

    await test.step("no dia do vencimento, quem está em dia continua dentro do CRM", async () => {
      // O Asaas cobra ao longo do dia: a folga é de 27 h (migration 0605).
      await mudarAssinatura({ current_period_end: diasDaqui(-0.25) });
      await page.goto("/app/settings/billing");
      await expect(page.getByRole("heading", { name: "Plano e cobrança" })).toBeVisible();
      await page.goto("/app/inbox");
      await expect(page).toHaveURL(/\/app\/inbox/);
      await expect(page.getByTestId("assinatura-pendente")).toHaveCount(0);
    });

    await test.step("período vencido fecha o CRM e leva para a assinatura", async () => {
      // Além da folga do dia do vencimento.
      await mudarAssinatura({ current_period_end: diasDaqui(-2) });
      await page.goto("/app/inbox");
      await expect(page).toHaveURL(/\/assinatura/);
      await expect(page.getByTestId("assinatura-pendente")).toBeVisible();
      await expect(page.getByText("Sua assinatura não está ativa")).toBeVisible();
      await page.screenshot({ path: path.join(EVIDENCIA, "4-vencido-bloqueia.png") });
    });

    await test.step("o cliente não vê empresa de IA, modelo, chave nem limite do agente", async () => {
      await mudarAssinatura({
        plan_id: idDoPlano.escala,
        plan_type: "escala",
        current_period_end: diasDaqui(29),
      });
      // No servidor da suíte (a mesma sessão: cookie de localhost não olha a
      // porta). A pergunta aqui é só o que a tela do agente mostra a um admin
      // de empresa, sem a cota do plano no caminho.
      const suite = `http://localhost:${PORTA_DA_SUITE}`;
      await page.goto(`${suite}/app/ai/agents/new`);
      await expect(page.locator("#name")).toBeVisible();
      for (const campo of ["#model", "#credential_id", "#token_budget", "#cost_budget_cents"]) {
        await expect(page.locator(campo), `${campo} não pode aparecer para o cliente`).toHaveCount(
          0,
        );
      }
      await expect(page.getByTestId("papel-seguranca")).toHaveCount(0);
      await page.screenshot({
        path: path.join(EVIDENCIA, "5-cliente-agente-sem-chave.png"),
        fullPage: true,
      });

      for (const tela of ["/app/ai/credentials", "/app/ai/providers", "/app/ai/usage"]) {
        await page.goto(`${suite}${tela}`);
        await expect(page, `${tela} tem de recusar o cliente`).toHaveURL(/\/403/);
      }
    });
  });
});
