/**
 * O VIGIA DE CONEXÃO ALCANÇA TODAS AS CONEXÕES DA INSTALAÇÃO (auditoria run-11, WA-8).
 *
 * O cron lia `limit(50)` SEM ordem: o banco devolvia sempre as mesmas 50, e da 51ª
 * em diante a queda da conexão nunca virava aviso. O banco falso APLICA a ordem, o
 * teto e o carimbo — sem os três, a segunda rodada repetiria a primeira.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { INTERNAL_CRON_SECRET: "s", INTERNAL_SECRET: "" } }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock("@/lib/cron/piso-ocioso", () => ({ recursoOcioso: async () => false }));
vi.mock("@/lib/channels/health", () => ({ sincronizarSaudeDaConexao: async () => "sem_mudanca" }));

type Linha = Record<string, unknown> & { id: string; last_health_check_at: string | null };
const mundo = vi.hoisted(() => ({ linhas: [] as Linha[], perguntadas: [] as string[], muda: null as string | null, relogio: 0 }));

vi.mock("@/lib/channels", () => ({
  CHANNEL_SESSION_REF_COLUMNS: "provider, waha_session_name",
  DEFAULT_CHANNEL_PROVIDER: "waha",
  canalConhecidoSemMensagem: (p: string) => p === "wacalls",
  resolveSessionRef: (s: { waha_session_name: string }) => s.waha_session_name,
  getAdapter: () => ({
    checkHealth: async ({ sessionRef }: { sessionRef: string }) => {
      mundo.perguntadas.push(sessionRef);
      if (sessionRef === mundo.muda) throw new Error("não respondeu");
      return { reachable: true, status: "WORKING", detail: null };
    },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      let ordem: string | null = null;
      let patch: Record<string, unknown> | null = null;
      const iguais: Array<[string, unknown]> = [];
      const q = {
        select: () => q,
        is: () => q,
        order: (c: string) => { ordem = c; return q; },
        eq: (c: string, v: unknown) => { iguais.push([c, v]); return q; },
        update: (p: Record<string, unknown>) => { patch = p; return q; },
        limit: async (n: number) => {
          const copia = [...mundo.linhas];
          if (ordem === "last_health_check_at")
            copia.sort((a, b) => (a.last_health_check_at ?? "").localeCompare(b.last_health_check_at ?? ""));
          return { data: copia.slice(0, n).map((l) => ({ ...l })), error: null };
        },
        then: (ok: (v: unknown) => unknown) => {
          for (const l of mundo.linhas)
            if (iguais.every(([c, v]) => l[c] === v))
              Object.assign(l, patch, patch && "last_health_check_at" in patch
                ? { last_health_check_at: String(++mundo.relogio).padStart(6, "0") } : {});
          return Promise.resolve({ data: null, error: null }).then(ok);
        },
      };
      return q;
    },
  }),
}));

const rodar = async () => {
  const { GET } = await import("@/app/api/v1/cron/channel-health/route");
  mundo.perguntadas = [];
  await GET({ headers: new Headers({ authorization: "Bearer s" }) } as never);
  return mundo.perguntadas;
};
const conexoes = (n: number, provider = "waha", prefixo = "c"): Linha[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${prefixo}${i}`, organization_id: `org-${i}`, provider, status: "WORKING", display_name: null,
    phone_number: null, archived_at: null, waha_session_name: `${prefixo}${i}`, last_health_check_at: null,
  }));

beforeEach(() => { mundo.linhas = []; mundo.muda = null; mundo.relogio = 0; });

describe("rodízio do vigia de conexão", () => {
  it("120 conexões: em três rodadas todas foram perguntadas, e nenhuma rodada passa de 50", async () => {
    mundo.linhas = conexoes(120);
    const vistas = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const r = await rodar();
      expect(r.length).toBeLessThanOrEqual(50);
      r.forEach((x) => vistas.add(x));
    }
    expect(vistas.size).toBe(120);
  });

  it("a que não responde também cede a vez", async () => {
    mundo.linhas = conexoes(51);
    mundo.muda = "c0";
    await rodar();
    expect((await rodar())[0]).toBe("c50");
  });

  it("linha de voz não gasta a vaga de quem transporta mensagem", async () => {
    mundo.linhas = [...conexoes(60, "wacalls", "voz"), ...conexoes(10)];
    expect(await rodar()).toHaveLength(10);
  });
});
