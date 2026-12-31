/**
 * Banco em memória com a forma do client do Supabase, para testar QUEM decide
 * lendo e gravando várias tabelas. APLICA os filtros e corta em `maxRows`, como
 * o PostgREST. Relação embutida: a linha já traz o objeto aninhado, e o filtro
 * `rel.coluna` o lê. Não prova RLS, índice nem gatilho: isso é `tests/invariants`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Linha = Record<string, unknown>;

function ler(linha: Linha, coluna: string): unknown {
  const [caminho = "", texto] = coluna.split("->>");
  const valor = caminho.split(/->|\./).reduce<unknown>((v, k) => (v as Linha | null)?.[k], linha);
  if (texto === undefined) return valor;
  const v = (valor as Linha | null | undefined)?.[texto];
  return v === undefined || v === null ? null : String(v);
}

const chave = (v: unknown): unknown =>
  Array.isArray(v) ? `{${v.join(",")}}` : typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : v;

export function bancoEmMemoria(tabelas: Record<string, Linha[]>, opts: { maxRows?: number } = {}) {
  const maxRows = opts.maxRows ?? 1000;
  const rpcs: Array<{ nome: string; args: Linha }> = [];
  let proximo = 0;

  const from = (tabela: string) => {
    const filtros: Array<(l: Linha) => boolean> = [];
    const ordens: Array<{ coluna: string; asc: boolean }> = [];
    let de = 0;
    let ate = Infinity;
    let gravar: null | { tipo: "insert" | "update" | "delete"; valores: Linha } = null;

    const executar = () => {
      const linhas = (tabelas[tabela] ??= []);
      if (gravar?.tipo === "insert") {
        const nova = { id: `nova-${++proximo}`, ...gravar.valores };
        linhas.push(nova);
        return { data: [nova], error: null };
      }
      const casam = linhas.filter((l) => filtros.every((f) => f(l)));
      if (gravar?.tipo === "update") for (const l of casam) Object.assign(l, gravar.valores);
      if (gravar?.tipo === "delete") tabelas[tabela] = linhas.filter((l) => !casam.includes(l));
      if (gravar) return { data: casam.map((l) => ({ ...l })), error: null };
      const ordenadas = [...casam].sort((a, b) => {
        for (const { coluna, asc } of ordens) {
          const [x, y] = [chave(ler(a, coluna)), chave(ler(b, coluna))] as [never, never];
          if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1);
        }
        return 0;
      });
      return { data: ordenadas.slice(de, Math.min(ate, de + maxRows)).map((l) => ({ ...l })), error: null };
    };
    const comparar = (teste: (a: never, b: never) => boolean) => (coluna: string, valor: unknown) => {
      filtros.push((l) => {
        const lido = ler(l, coluna);
        return lido !== null && lido !== undefined && teste(chave(lido) as never, chave(valor) as never);
      });
      return q;
    };
    const q = {
      select: () => q,
      insert: (valores: Linha) => ((gravar = { tipo: "insert", valores }), q),
      update: (valores: Linha) => ((gravar = { tipo: "update", valores }), q),
      delete: () => ((gravar = { tipo: "delete", valores: {} }), q),
      eq: comparar((a, b) => a === b),
      neq: comparar((a, b) => a !== b),
      gt: comparar((a, b) => a > b),
      gte: comparar((a, b) => a >= b),
      lt: comparar((a, b) => a < b),
      lte: comparar((a, b) => a <= b),
      is: (c: string, v: unknown) => (filtros.push((l) => (ler(l, c) ?? null) === v), q),
      in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(ler(l, c))), q),
      not: (c: string, op: string, v: unknown) => {
        if (op === "is") filtros.push((l) => (ler(l, c) ?? null) !== v);
        // Só o `prefixo%`, que é o que o código usa. NULL não casa, como no Postgres.
        else if (op === "like") filtros.push((l) => typeof ler(l, c) === "string" && !String(ler(l, c)).startsWith(String(v).slice(0, -1)));
        else filtros.push((l) => !String(v).slice(1, -1).split(",").includes(String(ler(l, c))));
        return q;
      },
      order: (coluna: string, o?: { ascending?: boolean; referencedTable?: string }) => {
        if (!o?.referencedTable) ordens.push({ coluna, asc: o?.ascending !== false });
        return q;
      },
      limit: (n: number, o?: { referencedTable?: string }) => (o?.referencedTable || (ate = de + n), q),
      range: (a: number, b: number) => ((de = a), (ate = b + 1), q),
      maybeSingle: async () => ({ data: executar().data[0] ?? null, error: null }),
      single: async () => ({ data: executar().data[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) =>
        Promise.resolve().then(executar).then(ok, erro),
    };
    return q;
  };
  const client = {
    from,
    rpc: async (nome: string, args: Linha) => (rpcs.push({ nome, args }), { data: null, error: null }),
  } as unknown as SupabaseClient;
  return { client, tabelas, rpcs };
}
