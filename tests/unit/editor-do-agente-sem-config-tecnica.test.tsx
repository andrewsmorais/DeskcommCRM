/**
 * O EDITOR DO AGENTE PARA O CLIENTE: SEM CONFIGURAÇÃO TÉCNICA NA PÁGINA.
 *
 * Auditoria de 14/12/2026: os cartões de provedor e modelo já sumiam da tela,
 * mas a página mandava as versões COMPLETAS para o formulário — quem abrisse
 * as ferramentas do navegador via provedor, modelo, chave e limites. Agora a
 * página tira esses campos antes de virar prop, e o formulário precisa
 * continuar salvando sem eles: manda a versão sem campos técnicos, e o servidor
 * preenche (`preencherConfigTecnica`).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { CAMPOS_TECNICOS, iaProntaParaOCliente, preencherConfigTecnica } from "@/lib/ai/agents/config-tecnica";
import { versionCreateSchema, versionSemConfigTecnicaSchema } from "@/lib/ai/agents/validation";

const ORG = "33333333-3333-4333-8333-333333333333";
const AGENTE = "44444444-4444-4444-8444-444444444444";
const CANAL = "22222222-2222-4222-8222-222222222222";

const acoes = vi.hoisted(() => ({ salvar: vi.fn(), publicar: vi.fn(), criar: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => `/app/ai/agents/${AGENTE}`,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/app/app/ai/agents/[id]/_actions", () => ({
  saveAgentDraftAction: acoes.salvar,
  publishAgentAction: acoes.publicar,
  createMcpAgentAction: acoes.criar,
}));

import { AgentForm } from "@/app/app/ai/agents/[id]/_components/AgentForm";

const AGENTE_ROW = {
  id: AGENTE,
  organization_id: ORG,
  name: "Recepção",
  description: "atende quem chega",
  priority: 3,
  model: null,
  system_prompt: "x",
  is_active: true,
  is_default: false,
  config: {},
  guardrails: [],
  active_kb_version_id: null,
  kind: "mcp_agent",
  published_version_id: "v1",
  archived_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

/** A versão como a página a manda ao cliente: sem nenhum campo técnico. */
const VERSAO_DO_CLIENTE = {
  id: "v1",
  organization_id: ORG,
  agent_id: AGENTE,
  version_number: 1,
  status: "published",
  system_prompt: "Você é a recepção da clínica. Atenda com educação.",
  tool_ids: [],
  channel_session_id: CANAL,
  handoff_keywords: [],
  handoff_tool_enabled: true,
  cases_enabled: false,
  split_messages: false,
  split_max_chars: 600,
  followup: { enabled: false, flow_pointer_ids: [] },
  operator_enabled: false,
  operator_tool_ids: [],
  pipeline_ids: [],
  knowledge_source_ids: [],
  trigger_config: null,
  published_at: "2026-01-01T00:00:00Z",
  superseded_at: null,
  created_at: "2026-01-01T00:00:00Z",
  created_by: null,
};

function abrir(iaPronta?: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AgentForm
        mode="edit"
        agent={AGENTE_ROW as never}
        credentials={[]}
        provedoresDaInstalacao={[]}
        channelSessions={[{ id: CANAL, label: "WhatsApp da clínica", status: "WORKING" }] as never}
        draft={null}
        published={VERSAO_DO_CLIENTE as never}
        base={VERSAO_DO_CLIENTE as never}
        draftObsoleto={null}
        mostrarConfigTecnica={false}
        iaPronta={iaPronta}
      />
    </QueryClientProvider>,
  );
}

describe("editor do agente para o cliente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    acoes.salvar.mockResolvedValue({ ok: true, data: { version_id: "v2", version_number: 2 } });
  });

  it("salva sem pedir modelo nem chave, e não manda nenhum campo técnico", async () => {
    abrir(true);
    fireEvent.change(document.querySelector("#name")!, { target: { value: "Recepção nova" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar rascunho/i }));
    await waitFor(() => expect(acoes.salvar).toHaveBeenCalled());
    const versao = acoes.salvar.mock.calls[0]![1] as Record<string, unknown>;
    for (const campo of CAMPOS_TECNICOS) expect(versao, campo).not.toHaveProperty(campo);
    expect(versao.system_prompt).toContain("recepção da clínica");
  });

  it("com a IA da plataforma sem chave, diz que não está pronta — sem nomear provedor — e ainda deixa SALVAR", async () => {
    abrir(false);
    expect(screen.getAllByText(/ainda não está pronta nesta conta/i).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/anthropic|openai/i);
    // Rascunho salvo não roda sozinho: a falta de IA trava o Publicar, nunca o Salvar.
    fireEvent.change(document.querySelector("#name")!, { target: { value: "Recepção nova" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar rascunho/i }));
    await waitFor(() => expect(acoes.salvar).toHaveBeenCalled());
    // ...e o Publicar continua sem passar: a dica diz o mesmo motivo.
    expect(document.body.innerHTML).toMatch(/ainda não está pronta nesta conta/i);
  });
});

describe("o servidor preenche o que o cliente não manda", () => {
  it("o schema sem configuração técnica tira exatamente CAMPOS_TECNICOS", () => {
    const chavesCompletas = Object.keys(versionCreateSchema.shape).sort();
    const chavesDoCliente = Object.keys(versionSemConfigTecnicaSchema.shape).sort();
    expect(chavesCompletas.filter((c) => !chavesDoCliente.includes(c)).sort()).toEqual(
      [...CAMPOS_TECNICOS].sort(),
    );
  });

  it("preencherConfigTecnica põe a base (ou o padrão) e o resultado passa no schema completo", () => {
    const doCliente = { system_prompt: "Você é a recepção da clínica. Atenda bem.", channel_session_id: null };
    const base = {
      provider: "openai",
      model: "gpt-5.4-nano",
      credential_id: null,
      operator_model: null,
      max_steps: 10,
      token_budget: 50_000,
      cost_budget_cents: 50,
      history_message_window: 20,
      history_token_window: 8_000,
    };
    const preenchido = preencherConfigTecnica(doCliente, { pode: false, base });
    expect(versionCreateSchema.safeParse(preenchido).success).toBe(true);
    expect(preenchido).toMatchObject({ provider: "openai", model: "gpt-5.4-nano" });
    // Campo técnico que o cliente forjar é sobrescrito.
    const forjado = preencherConfigTecnica({ ...doCliente, model: "o-mais-caro" }, { pode: false, base });
    expect(forjado).toMatchObject({ model: "gpt-5.4-nano" });
    // Para a plataforma, nada muda.
    expect(preencherConfigTecnica(doCliente, { pode: true, base })).toBe(doCliente);
  });

  it("iaProntaParaOCliente segue a base ou o padrão da plataforma", () => {
    expect(
      iaProntaParaOCliente({ base: { provider: "openai", credential_id: null }, credenciais: [], provedoresDaInstalacao: ["openai"] }),
    ).toBe(true);
    expect(
      iaProntaParaOCliente({ base: { provider: "openai", credential_id: null }, credenciais: [], provedoresDaInstalacao: [] }),
    ).toBe(false);
    expect(
      iaProntaParaOCliente({
        base: { provider: "openai", credential_id: "c1" },
        credenciais: [{ id: "c1", is_active: true, validated_at: "2026-01-01", validation_error: null }],
        provedoresDaInstalacao: [],
      }),
    ).toBe(true);
    expect(
      iaProntaParaOCliente({ base: null, credenciais: [], provedoresDaInstalacao: ["openai"], ambiente: { PLATAFORMA_IA_PROVEDOR: "openai" } }),
    ).toBe(true);
  });
});
