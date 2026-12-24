import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * `fn_vendas_da_loja` e `fn_vendas_da_loja_resumo` (migration 0603): a situação
 * de cada pedido, o que conta como recuperado, e o isolamento entre empresas —
 * a tela mostra nome e telefone de comprador.
 */
const ORG = "acacacac-0000-4000-8000-000000000001";
const ORG_B = "acacacac-0000-4000-8000-000000000002";
const FUNIL = "acacacac-1111-4000-8000-000000000001";
const NOVO = "acacacac-1111-4000-8000-000000000002";
const PAGO = "acacacac-1111-4000-8000-000000000003";
const FUNIL_B = "acacacac-1111-4000-8000-000000000011";
const NOVO_B = "acacacac-1111-4000-8000-000000000012";
const c = (n: number) => `acacacac-2222-4000-8000-${String(n).padStart(12, "0")}`;
const l = (n: number) => `acacacac-3333-4000-8000-${String(n).padStart(12, "0")}`;

type Linha = {
  lead_id: string;
  nome: string;
  telefone: string | null;
  situacao: string;
  recuperado: boolean;
  valor_cents: number | null;
};

const ler = <T>(corpo: string): T => JSON.parse(sql(corpo).trim() || "[]") as T;
const pedidos = (org: string, desde = "now() - interval '30 days'") =>
  ler<Linha[]>(
    `select coalesce(json_agg(t), '[]') from public.fn_vendas_da_loja('${org}', ${desde}, now() + interval '1 minute') t;`,
  );

describe("fn_vendas_da_loja", () => {
  beforeAll(() => {
    const lead = (
      n: number,
      evento: string,
      p: { status?: string; valor?: number | null; org?: string; dias?: number } = {},
    ) => {
      const org = p.org ?? ORG;
      const b = org === ORG_B;
      const status = p.status ?? "open";
      const criado = `now() - interval '${p.dias ?? 1} days'`;
      return `('${l(n)}', '${org}', '${b ? FUNIL_B : FUNIL}', '${b ? NOVO_B : status === "won" ? PAGO : NOVO}', '${c(n)}',
        'Pedido ${n}', '${status}', ${status === "open" ? "null" : criado}, ${status === "lost" ? "'other'" : "null"},
        ${p.valor === undefined ? 1000 : p.valor}, '{"evento_da_venda":"${evento}","produto":"Curso","plataforma":"shopify"}', ${criado})`;
    };
    const aviso = (n: number, evento: string, ha: string, org = ORG) =>
      `('${org}', 'Loja', '${l(n)}', 'duplicado', '{"evento_da_venda":"${evento}"}', now() - interval '${ha}')`;
    sql(`
      insert into public.organizations (id, slug, legal_name, display_name) values
        ('${ORG}', 'vendas-loja', 'Vendas Loja', 'VL'), ('${ORG_B}', 'vendas-loja-b', 'Vendas Loja B', 'VLB');
      insert into public.crm_pipelines (id, organization_id, name, slug) values
        ('${FUNIL}', '${ORG}', 'Loja', 'loja'), ('${FUNIL_B}', '${ORG_B}', 'Loja', 'loja');
      insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position, is_won) values
        ('${NOVO}', '${ORG}', '${FUNIL}', 'Novo', 'novo', 1000, false),
        ('${PAGO}', '${ORG}', '${FUNIL}', 'Pago', 'pago', 2000, true),
        ('${NOVO_B}', '${ORG_B}', '${FUNIL_B}', 'Novo', 'novo', 1000, false);
      insert into public.contacts (id, organization_id, display_name, phone_number)
        select ('acacacac-2222-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
               case when n = 20 then '${ORG_B}'::uuid else '${ORG}'::uuid end,
               'Pessoa ' || n, '+55119000000' || lpad(n::text, 2, '0')
          from unnest(array[1,2,3,4,5,6,7,8,9,10,11,20]) n;
      insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title, status,
                                    closed_at, lost_reason, value_cents, custom_fields, created_at) values
        ${[
          lead(1, "carrinho_abandonado"),
          lead(2, "aguardando_pagamento", { valor: null }),
          lead(3, "compra_aprovada", { status: "won" }),
          lead(4, "compra_aprovada", { status: "won" }),
          lead(5, "pagamento_expirado"),
          lead(6, "reembolso", { status: "won" }),
          lead(7, "assinatura_atrasada"),
          lead(8, "aguardando_pagamento", { status: "won" }),
          lead(9, "aguardando_pagamento", { status: "lost" }),
          lead(10, "qualquer_coisa"),
          lead(11, "aguardando_pagamento", { dias: 60 }),
          lead(20, "aguardando_pagamento", { org: ORG_B }),
        ].join(",\n")};
      insert into public.webhook_lead_captures (organization_id, source_name, lead_id, outcome, fields, received_at) values
        ${[
          aviso(3, "carrinho_abandonado", "5 hours"),
          aviso(3, "compra_aprovada", "2 hours"),
          aviso(4, "carrinho_abandonado", "3 hours"),
          aviso(4, "compra_aprovada", "2 hours 50 minutes"),
          aviso(20, "aguardando_pagamento", "1 hour", ORG_B),
        ].join(",\n")};
    `);
  });

  it("põe cada pedido na situação de hoje", () => {
    const por = Object.fromEntries(pedidos(ORG).map((p) => [p.lead_id, p.situacao]));
    expect(por).toEqual({
      [l(1)]: "carrinho",
      [l(2)]: "aguardando",
      [l(3)]: "pago",
      [l(4)]: "pago",
      [l(5)]: "nao_pago",
      [l(6)]: "devolvido",
      [l(7)]: "assinatura",
      // Marcado como ganho à mão: a pessoa pagou por fora do aviso.
      [l(8)]: "pago",
      [l(9)]: "nao_pago",
      // 10: evento desconhecido não é pedido; 11: parado há 60 dias, fora do período.
    });
  });

  it("recuperado é quem pagou 30 minutos ou mais depois de abandonar", () => {
    expect(pedidos(ORG).filter((p) => p.recuperado).map((p) => p.lead_id)).toEqual([l(3)]);
  });

  it("uma empresa nunca vê o pedido nem o comprador da outra", () => {
    expect(pedidos(ORG).some((p) => p.nome === "Pessoa 20")).toBe(false);
    expect(pedidos(ORG_B).map((p) => [p.lead_id, p.nome])).toEqual([[l(20), "Pessoa 20"]]);
  });

  it("aviso gravado por outra empresa apontando para o pedido não muda a conta", () => {
    sql(`insert into public.webhook_lead_captures (organization_id, source_name, lead_id, outcome, fields, received_at)
         values ('${ORG_B}', 'Loja B', '${l(4)}', 'duplicado', '{"evento_da_venda":"carrinho_abandonado"}', now() - interval '20 hours');`);
    expect(pedidos(ORG).find((p) => p.lead_id === l(4))?.recuperado).toBe(false);
  });

  it("o resumo soma o período inteiro e conta quem veio sem valor", () => {
    const r = ler<Array<Record<string, unknown>>>(
      `select json_agg(t) from public.fn_vendas_da_loja_resumo('${ORG}', now() - interval '30 days', now() + interval '1 minute') t;`,
    );
    const s = (nome: string) => r.find((x) => x.situacao === nome);
    expect(s("pago")).toMatchObject({ pedidos: 3, valor_cents: 3000, recuperados: 1, recuperado_cents: 1000 });
    expect(s("aguardando")).toMatchObject({ pedidos: 1, valor_cents: 0, sem_valor: 1 });
  });

  it("só o servidor chama: login e visitante não executam as funções", () => {
    const out = sql(`
      select string_agg(has_function_privilege(papel, f, 'execute')::text, ',')
        from unnest(array['anon','authenticated']) papel,
             unnest(array['public.fn_vendas_da_loja(uuid, timestamptz, timestamptz)',
                          'public.fn_vendas_da_loja_resumo(uuid, timestamptz, timestamptz)']) f;`);
    expect(out.trim().split("\n").at(-1)).toBe("false,false,false,false");
  });
});
