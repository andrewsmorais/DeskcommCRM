/**
 * GET /api/v1/admin/metricas/clientes — a planilha (CSV) da lista de clientes
 * das Métricas do painel do dono, com os MESMOS filtros da tela.
 *
 * Leva nome, e-mail e telefone: é dado pessoal. Por isso só o super-admin baixa
 * (`requirePlatformAdmin`), a função do banco só roda pelo `service_role`
 * (migration 0578) e todo download vira `platform_admin.clientes_exportados` na
 * auditoria, com os filtros e quantas linhas saíram — nunca os contatos.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { campoCsv } from "@/lib/admin/csv";
import {
  lerClientes,
  periodoEmDias,
  ROTULO_DA_SITUACAO,
  ROTULO_DO_PLANO,
  situacaoValida,
} from "@/lib/admin/metricas";

export const dynamic = "force-dynamic";

const filtroSchema = z.object({
  dias: z.coerce.number().int().min(1).max(1095).catch(30),
  plano: z.string().trim().max(60).optional().catch(undefined),
  situacao: z.string().trim().max(30).optional().catch(undefined),
  teste: z.enum(["1"]).optional().catch(undefined),
});

const data = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

export async function GET(req: NextRequest) {
  const requestId = randomUUID();
  let adminCtx: Awaited<ReturnType<typeof requirePlatformAdmin>>;
  try {
    adminCtx = await requirePlatformAdmin();
  } catch {
    return fail("forbidden", "Platform admin required", 403, { requestId });
  }

  const f = filtroSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  const situacao = situacaoValida(f.situacao);
  const plano = f.plano && f.plano !== "todos" ? f.plano : null;
  const { desde, ate } = periodoEmDias(f.dias);

  const leitura = await lerClientes({
    desde,
    ate,
    plano,
    situacao,
    incluirTeste: f.teste === "1",
    limite: 5000,
  });
  if (!leitura.ok) {
    return fail("internal_error", "Não consegui ler os clientes agora.", 500, { requestId });
  }

  const cabecalho = [
    "Empresa",
    "Nome",
    "E-mail",
    "Telefone",
    "Plano",
    "Situação",
    "Valor mensal (R$)",
    "Entrou em",
    "Cancelou em",
    "Reembolsado em",
    "Gasto de IA no período (US$)",
  ];
  const linhas = leitura.dados.clientes.map((c) =>
    [
      c.empresa,
      c.nome,
      c.email,
      c.telefone,
      ROTULO_DO_PLANO[c.plano] ?? c.plano,
      ROTULO_DA_SITUACAO[c.situacao] ?? c.situacao,
      (Number(c.mensal_cents) / 100).toFixed(2).replace(".", ","),
      data(c.entrou_em),
      data(c.cancelou_em),
      data(c.reembolsado_em),
      (Number(c.ia_usd_cents) / 100).toFixed(2).replace(".", ","),
    ]
      .map(campoCsv)
      .join(";"),
  );
  // BOM + ";" — é o que o Excel em português abre sem pedir importação.
  const corpo = "\uFEFF" + [cabecalho.map(campoCsv).join(";"), ...linhas].join("\r\n") + "\r\n";

  void audit({
    action: "platform_admin.clientes_exportados",
    actorUserId: adminCtx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    resourceType: "organization",
    requestId,
    metadata: { dias: f.dias, plano, situacao, linhas: linhas.length },
  });

  const nome = `clientes-${situacao ?? "todos"}-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(corpo, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${nome}"`,
      "cache-control": "no-store",
      "x-request-id": requestId,
    },
  });
}
