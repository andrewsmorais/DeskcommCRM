import { beforeEach, describe, expect, it, vi } from "vitest";

import { passoQueFalta, igualarNaPlataforma } from "./enviar";
import { escritaSchema, leituraSchema, servidoresDaConexao, servidorTemVariavel } from "./schema";
import type { Conexao } from "./sincronizar";

vi.mock("@/lib/users/nome-do-atendente", () => ({ nomesDosAtendentes: async () => new Map([["dono", "Bia"]]) }));

type Linha = Record<string, unknown>;
const banco: Record<string, Linha[]> = {};
/** Um PostgREST de bolso: só o que `enviar.ts` usa. */
function admin() {
  return {
    from(tabela: string) {
      const filtros: Array<(l: Linha) => boolean> = [];
      let acao: (() => Linha[]) | null = null;
      const achadas = () => (banco[tabela] ??= []).filter((l) => filtros.every((f) => f(l)));
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
        in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), q),
        limit: () => q,
        insert: (l: Linha) => ((banco[tabela] ??= []).push(l), q),
        upsert: (l: Linha) => {
          (banco[tabela] ??= []).push({ id: "v1", external_id: null, situacao: "tentar", enviado_inicio: null, enviado_fim: null, tentativas: 0, ...l });
          return q;
        },
        update: (campos: Linha) => ((acao = () => achadas().map((l) => Object.assign(l, campos))), q),
        maybeSingle: async () => ({ data: achadas()[0] ?? null }),
        then: (ok: (r: unknown) => unknown) => ok({ data: acao ? acao() : achadas(), error: null }),
      };
      return q;
    },
  } as never;
}

const conexao = (escrita: unknown): Conexao => ({
  id: "x", organization_id: "o", owner_user_id: null, nome: "Trinta", leitura_modo: "nenhuma", leitura: leituraSchema.parse({}),
  escrita: escritaSchema.parse(escrita), chave_enc: null, chave_cabecalho: "Authorization", falhas: 0, created_at: "2027-01-01T00:00:00Z",
});
const marcado = {
  id: "c1", organization_id: "o", owner_user_id: "dono", starts_at: "2027-01-04T12:00:00+00:00", ends_at: "2027-01-04T13:00:00+00:00",
  time_zone: "America/Sao_Paulo", status: "confirmed", created_at: "2027-01-02T00:00:00Z", event_type_id: "t", contact_id: "k",
};
const COMPLETA = {
  marcar: { url: "https://api.x.com/ag", corpo: '{"quando":"{{data}} {{hora}}","nome":"{{cliente_nome}}","com":"{{profissional}}"}' },
  id_retorno: "data.id",
  cancelar: { metodo: "DELETE", url: "https://api.x.com/ag/{{id_externo}}" },
};
let idas: Array<{ url: string; method?: string; body?: unknown }> = [];
const rede = (...respostas: Array<[number, string] | "timeout">) => ({
  pularChecagemDeRede: true,
  fetch: (async (url: string, init: RequestInit) => {
    idas.push({ url, method: init.method, body: init.body && JSON.parse(String(init.body)) });
    const r = respostas.shift()!;
    if (r === "timeout") throw Object.assign(new Error("t"), { name: "TimeoutError" });
    return new Response(r[1], { status: r[0] });
  }) as unknown as typeof fetch,
});

beforeEach(() => {
  idas = [];
  for (const k of Object.keys(banco)) delete banco[k];
  banco.calendar_event_types = [{ id: "t", organization_id: "o", name: "Corte" }];
  banco.contacts = [{ id: "k", organization_id: "o", name: 'Ana "Nina"', phone_number: "+55" }];
});
const vinculo = () => banco.agenda_externa_vinculos![0]!;

describe("mandar para a outra plataforma", () => {
  it("marca, guarda o código de lá, não repete, e cancela com ele", async () => {
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede([201, '{"data":{"id":77}}']))).toBe("enviado");
    expect(idas[0]).toEqual({ url: "https://api.x.com/ag", method: "POST", body: { quando: "2027-01-04 09:00", nome: 'Ana "Nina"', com: "Bia" } });
    expect(vinculo()).toMatchObject({ situacao: "enviado", external_id: "77" });
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede())).toBe("nada");
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), { ...marcado, status: "cancelled" }, rede([200, ""]))).toBe("enviado");
    expect(idas[1]).toMatchObject({ url: "https://api.x.com/ag/77", method: "DELETE" });
    expect(vinculo().situacao).toBe("cancelado");
  });

  it("sem endereço de remarcar, cancela o antigo e marca o novo", async () => {
    await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede([201, '{"data":{"id":77}}']));
    const novo = { ...marcado, starts_at: "2027-01-05T12:00:00Z", ends_at: "2027-01-05T13:00:00Z" };
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), novo, rede([200, ""], [201, '{"data":{"id":78}}']))).toBe("enviado");
    expect(idas.map((i) => i.method)).toEqual(["POST", "DELETE", "POST"]);
    expect(vinculo()).toMatchObject({ external_id: "78", enviado_inicio: novo.starts_at });
  });

  it("tempo esgotado ao marcar NÃO se repete (podia marcar em dobro) e avisa a equipe", async () => {
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede("timeout"))).toBe("falhou");
    expect(banco.agent_inbox_items).toHaveLength(1);
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede())).toBe("nada");
    expect(idas).toHaveLength(1);
  });

  it("plataforma ocupada (503) fica para tentar de novo, sem aviso", async () => {
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede([503, ""]))).toBe("tentar");
    expect(banco.agent_inbox_items).toBeUndefined();
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede([201, '{"data":{"id":1}}']))).toBe("enviado");
  });

  it("compromisso anterior à ligação e o que já está lá no mesmo horário não são mandados", async () => {
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), { ...marcado, created_at: "2026-12-01T00:00:00Z" }, rede())).toBe("nada");
    banco.agenda_externa_ocupacoes = [{ organization_id: "o", conexao_id: "x", external_id: "9", starts_at: marcado.starts_at, ends_at: marcado.ends_at }];
    expect(await igualarNaPlataforma(admin(), conexao(COMPLETA), marcado, rede())).toBe("enviado");
    expect(idas).toHaveLength(0);
    expect(vinculo().external_id).toBe("9");
  });

  it("decide pelo estado", () => {
    const v = { situacao: "enviado", enviado_inicio: "2027-01-04T12:00:00Z", enviado_fim: "2027-01-04T13:00:00Z" };
    expect(passoQueFalta(marcado, null)).toBe("marcar");
    expect(passoQueFalta(marcado, v)).toBe("nada");
    expect(passoQueFalta({ ...marcado, status: "cancelled" }, null)).toBe("nada");
    expect(passoQueFalta({ ...marcado, status: "no_show" }, v)).toBe("nada");
  });
});

describe("a chave só vai ao servidor configurado", () => {
  it("variável no servidor é recusada, e trocar de servidor aparece na comparação", () => {
    expect(servidorTemVariavel("https://{{cliente_nome}}.com/a")).toBe(true);
    expect(servidorTemVariavel("https://api.x.com/{{id_externo}}")).toBe(false);
    const c = conexao({ marcar: { url: "https://api.x.com/a" }, cancelar: { url: "https://OUTRO.com/b" } });
    expect([...servidoresDaConexao(c)]).toEqual(["https://api.x.com", "https://outro.com"]);
  });
});
