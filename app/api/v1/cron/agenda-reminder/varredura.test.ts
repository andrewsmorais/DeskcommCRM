/**
 * A varredura do lembrete, pela rota (auditoria run-11): alcança todas as
 * empresas (F6), sai pelo número da conversa do cliente (F7) e não repete quando
 * duas rodadas se cruzam.
 */
import { DEFAULT_CHANNEL_PROVIDER } from "@/lib/channels/capabilities";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bancoEmMemoria, type Linha } from "@/tests/helpers/banco-em-memoria";

const e = vi.hoisted(() => ({
  banco: null as unknown as ReturnType<typeof bancoEmMemoria>,
  envios: [] as string[],
  aoEnviar: null as null | (() => Promise<void>),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => e.banco.client }));
vi.mock("@/lib/auth/cron-auth", () => ({ autorizaCron: () => true }));
vi.mock("@/lib/cron/piso-ocioso", () => ({ recursoOcioso: async () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/automation/janela-do-canal", () => ({ adiarAteAJanelaAbrir: async () => null }));
vi.mock("@/lib/automation/throttle", () => ({ espacarEnvio: async () => undefined }));
vi.mock("@/lib/automation/start-conversation", () => ({
  ensureConversation: async (_a: unknown, _o: string, contato: string, canal: string) => `${contato}@${canal}`,
}));
vi.mock("@/app/api/v1/messages/_handler", () => ({
  sendMessageHandler: async (_a: unknown, _c: unknown, m: { conversation_id: string }) => {
    await e.aoEnviar?.();
    e.envios.push(m.conversation_id);
  },
}));

import { GET } from "./route";

const HORA = 3_600_000;
const em = (ms: number) => new Date(Date.now() + ms).toISOString();
const TIPO = { name: "Consulta", reminder_enabled: true, reminder_minutes_before: 1440, reminder_extra_offsets_minutes: null };
const compromisso = (id: string, over: Linha = {}): Linha => ({
  id, organization_id: "org", contact_id: "ana", title: "Consulta", status: "confirmed",
  starts_at: em(20 * HORA), reminder_sent_offsets_minutes: [], calendar_event_types: TIPO, ...over,
});
const canal = (id: string, over: Linha = {}): Linha => ({
  id, organization_id: "org", provider: DEFAULT_CHANNEL_PROVIDER, status: "WORKING", archived_at: null, created_at: "2026-01-01T00:00:00Z", ...over,
});
const rodar = () => GET(new NextRequest("http://localhost/api/v1/cron/agenda-reminder"));

function montar(compromissos: Linha[], canais: Linha[], conversas: Linha[] = []) {
  e.banco = bancoEmMemoria({
    calendar_appointments: compromissos,
    channel_sessions: canais,
    conversations: conversas.map((c) => ({ organization_id: "org", contact_id: "ana", is_group: false, last_inbound_at: null, ...c })),
    contacts: [{ id: "ana", organization_id: "org", name: "Ana", phone_number: "+5511999990000", is_blocked: false }],
    organizations: [{ id: "org", timezone: "America/Sao_Paulo", locale: "pt-BR" }],
  });
}

beforeEach(() => {
  e.envios = [];
  e.aoEnviar = null;
});

describe("qual número manda", () => {
  it("o da conversa mais recente do cliente, e não o primeiro da empresa", async () => {
    montar([compromisso("c1")], [canal("vendas"), canal("clinica", { created_at: "2026-02-01T00:00:00Z" })], [
      { last_message_at: em(-HORA), channel_sessions: canal("clinica") },
      { last_message_at: em(-90 * HORA), channel_sessions: canal("vendas") },
    ]);
    await rodar();
    expect(e.envios).toEqual(["ana@clinica"]);
  });

  it("o dela caiu: vai pelo número conectado mais antigo; canal de site nunca", async () => {
    montar(
      [compromisso("c1")],
      [canal("site", { provider: "webchat" }), canal("vendas", { created_at: "2026-02-01T00:00:00Z" })],
      [{ last_message_at: em(-HORA), channel_sessions: canal("clinica", { status: "FAILED" }) }],
    );
    await rodar();
    expect(e.envios).toEqual(["ana@vendas"]);
  });
});

describe("a varredura", () => {
  it("passa do corte: o compromisso atrás de 1.200 já avisados recebe o dele", async () => {
    const avisados = Array.from({ length: 1200 }, (_, i) =>
      compromisso(`a${String(i).padStart(4, "0")}`, { starts_at: em(HORA + i), reminder_sent_offsets_minutes: [1440] }),
    );
    montar([...avisados, compromisso("ultimo")], [canal("n1")]);
    await rodar();
    expect(e.envios).toHaveLength(1);
    expect(e.banco.tabelas.calendar_appointments!.at(-1)!.reminder_sent_offsets_minutes).toEqual([1440]);
  });

  it("outra rodada começa enquanto esta envia: um aviso só", async () => {
    montar([compromisso("c1")], [canal("n1")]);
    let dentro = false;
    e.aoEnviar = async () => {
      if (dentro) return;
      dentro = true;
      await rodar();
    };
    await rodar();
    expect(e.envios).toHaveLength(1);
  });

  it("o envio falhou: a reserva volta, e a próxima rodada tenta de novo", async () => {
    montar([compromisso("c1")], [canal("n1")]);
    e.aoEnviar = async () => {
      throw new Error("canal fora");
    };
    await rodar();
    expect(e.envios).toEqual([]);
    e.aoEnviar = null;
    await rodar();
    expect(e.envios).toHaveLength(1);
  });
});
