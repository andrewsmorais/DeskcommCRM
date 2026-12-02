/**
 * O aviso de mudança de etapa é PISTA; o negócio gravado é a VERDADE.
 *
 * Reforço da auditoria de segurança de 21/11/2026 (`lib/leads/etapa-confere.ts`).
 * A 0570 fechou a porta do `emit_event` e a 0572 recusa o aviso repetido; aqui
 * se mede a terceira camada: os consumidores de `lead.stage_changed` perguntam
 * ao banco antes de agir. Os casos que importam são os dois lados da régua —
 * o aviso que nenhum momento sustenta é recusado, e o movimento rápido
 * legítimo (A→B→C antes do dreno) continua valendo.
 *
 * A conversão do Google e o aviso na Central são medidos nos arquivos deles
 * (`conversoes-qualificacao.test.ts`, `aviso-de-etapa-na-central.test.ts`).
 */
import { describe, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";
import {
  entradaNaEtapaConfere,
  saidaDaEtapaConfere,
  type EtapaDoNegocio,
} from "@/lib/leads/etapa-confere";
import {
  aplicaGatilhoDeEtapa,
  createSupabaseGatilhoEtapaDb,
  EVENTO_DE_ETAPA,
  type GatilhoEtapaDb,
} from "@/lib/followup/gatilho-etapa";
import {
  aplicaSaidaDaEtapa,
  createSupabaseSaidaDaEtapaDb,
  type SaidaDaEtapaDb,
} from "@/lib/followup/saida-da-etapa";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const ORG = "11111111-1111-4111-8111-111111111111";
const NEGOCIO = "22222222-2222-4222-8222-222222222222";
const ETAPA_A = "33333333-3333-4333-8333-333333333333";
const ETAPA_B = "44444444-4444-4444-8444-444444444444";
const ETAPA_C = "55555555-5555-4555-8555-555555555555";

const AVISO_EM = "2026-11-30T12:00:00.000Z";
const ANTES = "2026-11-30T11:00:00.000Z";
const DEPOIS = "2026-11-30T12:05:00.000Z";

const negocio = (stage_id: string, stage_changed_at: string): EtapaDoNegocio => ({
  stage_id,
  stage_changed_at,
});

describe("a régua (lib/leads/etapa-confere.ts)", () => {
  it("entrada: o negócio está na etapa do aviso → confere", () => {
    expect(entradaNaEtapaConfere(negocio(ETAPA_B, ANTES), ETAPA_B, AVISO_EM)).toBe(true);
  });

  it("entrada: noutra etapa e parado desde ANTES do aviso → não confere (aviso inventado)", () => {
    expect(entradaNaEtapaConfere(negocio(ETAPA_A, ANTES), ETAPA_B, AVISO_EM)).toBe(false);
  });

  it("entrada: noutra etapa, mas mudou DEPOIS do aviso → confere (A→B→C antes do dreno)", () => {
    expect(entradaNaEtapaConfere(negocio(ETAPA_C, DEPOIS), ETAPA_B, AVISO_EM)).toBe(true);
  });

  it("entrada: a etapa mudou SEGUNDOS antes do aviso (corrida entre duas mãos) → confere", () => {
    // O carimbo é o início da transação que moveu o card; o aviso nasce depois.
    // Se outra mão move para a etapa seguinte nessa janela, o carimbo dela fica
    // um pouco antes do aviso verdadeiro (achado da revisão independente).
    expect(entradaNaEtapaConfere(negocio(ETAPA_C, "2026-11-30T11:59:55.000Z"), ETAPA_B, AVISO_EM)).toBe(
      true,
    );
  });

  it("entrada: sem a data do aviso ou do carimbo, vale só o que o banco diz agora", () => {
    expect(entradaNaEtapaConfere(negocio(ETAPA_C, DEPOIS), ETAPA_B, undefined)).toBe(false);
    expect(entradaNaEtapaConfere({ stage_id: ETAPA_C, stage_changed_at: null }, ETAPA_B, AVISO_EM)).toBe(
      false,
    );
  });

  it("saída: o negócio já não está na etapa de origem → confere", () => {
    expect(saidaDaEtapaConfere(negocio(ETAPA_B, ANTES), ETAPA_A, AVISO_EM)).toBe(true);
  });

  it("saída: continua na etapa de origem, parado desde antes → não confere", () => {
    expect(saidaDaEtapaConfere(negocio(ETAPA_A, ANTES), ETAPA_A, AVISO_EM)).toBe(false);
  });

  it("saída: saiu e voltou depois do aviso → confere", () => {
    expect(saidaDaEtapaConfere(negocio(ETAPA_A, DEPOIS), ETAPA_A, AVISO_EM)).toBe(true);
  });
});

function evento(payload: Record<string, unknown>): EventRow {
  return {
    id: "e0000000-0000-4000-8000-000000000001",
    organization_id: ORG,
    event_type: EVENTO_DE_ETAPA,
    entity_kind: "crm_lead",
    entity_id: NEGOCIO,
    payload,
    metadata: {},
    consumed_by: [],
    attempts: 0,
    created_at: AVISO_EM,
  };
}

describe("follow-up de etapa (entrada)", () => {
  function db(etapa: EtapaDoNegocio | null): GatilhoEtapaDb & { contatoLido: number } {
    const d = {
      contatoLido: 0,
      async carregaPointersDeEtapa() {
        return [{ id: "p1", organization_id: ORG, active_version_id: "v1", stage_id: ETAPA_B }];
      },
      async carregaEtapaDoNegocio() {
        return etapa;
      },
      async carregaContatoDoNegocio() {
        d.contatoLido++;
        return null;
      },
      async carregaNoDeGatilho() {
        return null;
      },
      async insereEnrollment() {
        return { inserted: false, id: null };
      },
      async insereEventoDoEnrollment() {},
    };
    return d;
  }
  const gate = { async loadEnabledPublishedFollowupAgents() { return []; } };

  it("aviso que o banco desmente não arma nada para o cliente", async () => {
    const d = db(negocio(ETAPA_A, ANTES));
    const s = await aplicaGatilhoDeEtapa(
      { db: d, gateDb: gate, clock: () => new Date() },
      evento({ from_stage_id: ETAPA_A, to_stage_id: ETAPA_B }),
    );
    expect(s.fora_da_etapa).toBe(1);
    expect(d.contatoLido).toBe(0);
  });

  it("aviso verdadeiro segue o caminho de sempre", async () => {
    const d = db(negocio(ETAPA_B, ANTES));
    const s = await aplicaGatilhoDeEtapa(
      { db: d, gateDb: gate, clock: () => new Date() },
      evento({ from_stage_id: ETAPA_A, to_stage_id: ETAPA_B }),
    );
    expect(s.fora_da_etapa ?? 0).toBe(0);
    expect(d.contatoLido).toBe(1);
  });

  it("negócio que não existe: nada armado", async () => {
    const s = await aplicaGatilhoDeEtapa(
      { db: db(null), gateDb: gate, clock: () => new Date() },
      evento({ to_stage_id: ETAPA_B }),
    );
    expect(s.fora_da_etapa).toBe(1);
  });
});

describe("follow-up de etapa (saída)", () => {
  function db(etapa: EtapaDoNegocio | null): SaidaDaEtapaDb & { contatoLido: number } {
    const d = {
      contatoLido: 0,
      async carregaPointersDaEtapa() {
        return [{ id: "p1", stage_id: ETAPA_A }];
      },
      async carregaEtapaDoNegocio() {
        return etapa;
      },
      async carregaContatoDoNegocio() {
        d.contatoLido++;
        return null;
      },
      async carregaInscricoesVivas() {
        return [];
      },
      async insereEventoDoEnrollment() {
        return { inserted: true };
      },
      async cancelaInscricao() {
        return true;
      },
    };
    return d;
  }

  it("'saiu da etapa' com o negócio parado nela: o follow-up de ninguém é cancelado", async () => {
    const d = db(negocio(ETAPA_A, ANTES));
    const s = await aplicaSaidaDaEtapa(
      { db: d, clock: () => new Date() },
      evento({ from_stage_id: ETAPA_A, to_stage_id: ETAPA_B }),
    );
    expect(s.fora_da_etapa).toBe(1);
    expect(d.contatoLido).toBe(0);
  });

  it("saída verdadeira segue o caminho de sempre", async () => {
    const d = db(negocio(ETAPA_B, ANTES));
    const s = await aplicaSaidaDaEtapa(
      { db: d, clock: () => new Date() },
      evento({ from_stage_id: ETAPA_A, to_stage_id: ETAPA_B }),
    );
    expect(s.fora_da_etapa).toBe(0);
    expect(d.contatoLido).toBe(1);
  });
});

describe("os adapters de produção sempre conferem (o método é opcional só para dublê)", () => {
  // Um adapter que esquecesse o método faria a conferência sumir em silêncio:
  // o núcleo trata a ausência como "dublê de teste antigo".
  const admin = {} as never;
  it("entrada", () => {
    expect(typeof createSupabaseGatilhoEtapaDb(admin).carregaEtapaDoNegocio).toBe("function");
  });
  it("saída", () => {
    expect(typeof createSupabaseSaidaDaEtapaDb(admin).carregaEtapaDoNegocio).toBe("function");
  });
});
