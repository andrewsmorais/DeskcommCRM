/**
 * O MENU QUE O AGENTE ABRE, PELA TELA (decisão do dono em 20/12/2026).
 *
 * A jornada de quem monta o atendimento de uma barbearia:
 *   1. no editor do chatbot, o "+" oferece "Iniciar pelo agente de IA";
 *   2. o passo mostra "Quando o agente deve abrir" com o texto do dono;
 *   3. o "Pedir para escolher" (Vinícius ou Pedro) tem "Mostrar como enquete" ligado;
 *   4. PROVA EM PAR (`docs/doctrine/prova-em-par.md`): com o fluxo ligado, a
 *      ferramenta do agente enxerga o menu e, chamada direto, emite o pedido de
 *      início com a marca do agente — o mesmo evento que o worker consome.
 *
 * ⚠️ O que NÃO é o caminho de produção: o job do CI não sobe o worker nem tem
 * chave de modelo. O lado do agente é a MESMA função que a ferramenta
 * `open_chatbot_menu` chama no turno (`abrirMenuPeloAgente`), com o banco real.
 * A cadeia até o chatbot responder ("Pedro" segue o caminho do Pedro) está em
 * `tests/invariants/chatbot-aberto-pelo-agente.test.ts`.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";
import pg from "pg";

import { expect, test } from "./helpers/test";
import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { abrirMenuPeloAgente, menusQueOAgentePodeAbrir } from "../../lib/chatbot/aberto-pelo-agente";
import { lerCreds, loginComoAdmin } from "./helpers/login-admin";

const credenciais = credenciaisSupabaseDeTeste();
const db = createClient(credenciais.url, credenciais.serviceRole, { auth: { persistSession: false } });

const EVIDENCIA = path.join(process.cwd(), "evidence", "chatbot-menu-pelo-agente");
function evidencia(nome: string): string {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  return path.join(EVIDENCIA, nome);
}

const sufixo = randomUUID().slice(0, 6);
const QUANDO = "quando o cliente quiser marcar um horário";
const no = (id: string, type: string, x: number, y: number, data: Record<string, unknown> = {}) => ({
  id,
  type,
  position: { x, y },
  data,
});
const grafo = {
  nodes: [
    no("ini", "inicio_agente", 0, 0, { quando_usar: QUANDO }),
    no("quem", "pedir_escolher", 0, 180, {
      pergunta: "Com quem você quer cortar?",
      opcoes: ["Vinícius", "Pedro"],
      enquete: true,
    }),
    no("vini", "enviar_mensagem", -220, 380, { texto: "Ótimo, com o Vinícius!" }),
    no("pedro", "enviar_mensagem", 220, 380, { texto: "Ótimo, com o Pedro!" }),
  ],
  edges: [
    { id: "e1", source: "ini", target: "quem", sourceHandle: "proximo" },
    { id: "e2", source: "quem", target: "vini", sourceHandle: "opcao-0" },
    { id: "e3", source: "quem", target: "pedro", sourceHandle: "opcao-1" },
  ],
};

test.use({ viewport: { width: 1600, height: 900 } });
test.describe.configure({ timeout: 240_000 });

let orgId = "";
let fluxoId = "";
const limpar: Array<() => PromiseLike<unknown>> = [];

test.afterAll(async () => {
  for (const f of limpar.reverse()) {
    try {
      await f();
    } catch {
      // Limpeza é melhor-esforço: o banco do e2e é compartilhado, mas nada aqui
      // vaza para outra spec (organização própria do seed, ids novos).
    }
  }
});

test("o dono monta o menu da barbearia e o agente consegue abri-lo", async ({ page }) => {
  const creds = lerCreds();
  await loginComoAdmin(page, creds);

  const { data: org } = await db.from("organizations").select("id").eq("slug", "e2e-test-org").single();
  orgId = (org as { id: string }).id;
  const { data: fluxo, error } = await db
    .from("chatbot_flows")
    .insert({ organization_id: orgId, name: `Agendar corte ${sufixo}`, status: "draft", is_active: false, grafo } as never)
    .select("id")
    .single();
  expect(error).toBeNull();
  fluxoId = (fluxo as { id: string }).id;
  limpar.push(() => db.from("chatbot_flows").delete().eq("id", fluxoId));

  // 1. O "+" oferece o passo novo, no grupo Início.
  await page.goto(`/app/ai/chatbots/${fluxoId}`);
  await page.getByTestId("chatbot-adicionar-passo").click();
  const passoNovo = page.getByTestId("menu-passo-inicio_agente");
  await expect(passoNovo).toBeVisible();
  await expect(passoNovo).toContainText("Iniciar pelo agente de IA");
  await expect(passoNovo).not.toHaveAttribute("data-trancado", "sim");
  await page.screenshot({ path: evidencia("1-passo-novo-no-menu.png") });
  await page.getByTestId("chatbot-menu-de-passos").getByRole("button", { name: "Fechar", exact: true }).click();

  // 2. O passo mostra o "quando abrir" que o dono escreveu.
  await page.locator('.react-flow__node[data-id="ini"]').click();
  await expect(page.getByTestId("quando-usar")).toHaveValue(QUANDO);
  await page.screenshot({ path: evidencia("2-quando-o-agente-abre.png") });

  // 3. O menu de profissionais sai como enquete.
  await page.locator('.react-flow__node[data-id="quem"]').click();
  await expect(page.getByTestId("mostrar-como-enquete")).toBeChecked();
  await page.screenshot({ path: evidencia("3-menu-como-enquete.png") });

  // 4. Prova em par: o lado do agente, com o banco real.
  const pool = new pg.Pool({ connectionString: credenciais.dbUrl, max: 2 });
  limpar.push(() => pool.end());
  try {
    // Desligado, o agente não enxerga o menu.
    expect((await menusQueOAgentePodeAbrir(pool, orgId)).some((m) => m.id === fluxoId)).toBe(false);
    await db.from("chatbot_flows").update({ is_active: true, status: "active" } as never).eq("id", fluxoId);
    const menus = await menusQueOAgentePodeAbrir(pool, orgId);
    expect(menus).toContainEqual({ id: fluxoId, nome: `Agendar corte ${sufixo}`, quandoUsar: QUANDO });

    // Uma conversa 1:1 de WhatsApp, sem atendente.
    const sessao = randomUUID();
    const contato = randomUUID();
    const conversa = randomUUID();
    await pool.query(
      `insert into channel_sessions (id, organization_id, waha_session_name, status, webhook_secret_encrypted)
       values ($1, $2, $3, 'WORKING', '\\x00'::bytea)`,
      [sessao, orgId, `menu-agente-${sufixo}`],
    );
    limpar.push(() => pool.query(`delete from channel_sessions where id = $1`, [sessao]));
    await pool.query(`insert into contacts (id, organization_id, name, phone_number) values ($1, $2, 'Cliente', $3)`, [
      contato,
      orgId,
      `+55319${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
    ]);
    limpar.push(() => pool.query(`delete from contacts where id = $1`, [contato]));
    await pool.query(
      `insert into conversations (id, organization_id, contact_id, channel_session_id, status, is_group)
       values ($1, $2, $3, $4, 'open', false)`,
      [conversa, orgId, contato, sessao],
    );
    limpar.push(() => pool.query(`delete from conversations where id = $1`, [conversa]));
    limpar.push(() =>
      pool.query(`delete from event_log where organization_id = $1 and entity_id = $2`, [orgId, contato]),
    );

    const r = await abrirMenuPeloAgente(pool, {
      organizationId: orgId,
      conversationId: conversa,
      agentId: null,
      menuId: fluxoId,
      boundary: {
        organization_id: orgId,
        contact_id: contato,
        conversation_id: conversa,
        service_revision: 1,
        demanda_id: null,
        demanda_revision: null,
      },
      menusDoTurno: menus,
    });
    expect(r).toEqual({ ok: true });
    const { rows } = await pool.query<{ payload: Record<string, unknown> }>(
      `select payload from event_log where organization_id = $1 and event_type = 'chatbot.inicio_requested'
        and entity_id = $2`,
      [orgId, contato],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toMatchObject({ flow_id: fluxoId, conversation_id: conversa, pelo_agente: true });
  } finally {
    await db.from("chatbot_flows").update({ is_active: false } as never).eq("id", fluxoId);
  }
});
