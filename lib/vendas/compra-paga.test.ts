/** Quem já pagou não recebe lembrete de pagamento (auditoria run-11, F3). */
import { describe, expect, it } from "vitest";

import { bancoEmMemoria, type Linha } from "@/tests/helpers/banco-em-memoria";

import { encerrarRecuperacaoDeQuemPagou, mesmaCompra, MOTIVO_JA_PAGOU, recuperacaoJaPaga } from "./compra-paga";

const ORG = "org-1";
const lead = (id: string, evento: string, em: string, extra: Linha = {}): Linha => ({
  id,
  organization_id: ORG,
  contact_id: "ana",
  status: "open",
  stage_changed_at: em,
  custom_fields: { plataforma: "kiwify", produto: "Curso de Bolos", evento_da_venda: evento },
  ...extra,
});
const INSCRICAO = { id: "insc-1", pointer_id: "fluxo-pix" };

function banco(leads: Linha[], etapa = "Aguardando pagamento") {
  return bancoEmMemoria({
    followup_flow_pointers: [
      { id: "fluxo-pix", organization_id: ORG, trigger_config: { kind: "stage_change", params: { stage_id: "et" } } },
    ],
    crm_stages: [{ id: "et", organization_id: ORG, name: etapa }],
    followup_enrollment_events: [
      { organization_id: ORG, enrollment_id: "insc-1", event_type: "enrolled_by_stage_change", payload: { lead_id: "A" } },
    ],
    followup_enrollments: [{ ...INSCRICAO, organization_id: ORG, contact_id: "ana", status: "active" }],
    crm_leads: leads,
  });
}
const paga = (leads: Linha[], etapa?: string) => recuperacaoJaPaga(banco(leads, etapa).client, ORG, INSCRICAO);
const PIX = lead("A", "aguardando_pagamento", "2026-12-30T10:00:00Z");

describe("recuperacaoJaPaga", () => {
  it("Pix no pedido A, pago no cartão pelo pedido B: não cobra", async () => {
    expect(await paga([PIX, lead("B", "compra_aprovada", "2026-12-30T10:05:00Z")])).toBe(true);
  });

  it("controle: ninguém pagou, o lembrete segue", async () => {
    expect(await paga([PIX])).toBe(false);
  });

  it("o aviso do Pix chegou atrasado, depois do pagamento: não cobra", async () => {
    expect(await paga([PIX, lead("B", "compra_aprovada", "2026-12-30T09:50:00Z")])).toBe(true);
  });

  it("a compra paga é do mês passado: é compra nova, o lembrete segue", async () => {
    expect(await paga([PIX, lead("B", "compra_aprovada", "2026-11-30T10:00:00Z")])).toBe(false);
  });

  it("pagou OUTRO curso: o lembrete deste segue", async () => {
    const outro = lead("B", "compra_aprovada", "2026-12-30T10:05:00Z", {
      custom_fields: { plataforma: "kiwify", produto: "Curso de Pães", evento_da_venda: "compra_aprovada" },
    });
    expect(await paga([PIX, outro])).toBe(false);
  });

  it("outra pessoa ou outra empresa pagou: não conta", async () => {
    expect(
      await paga([
        PIX,
        lead("B", "compra_aprovada", "2026-12-30T10:05:00Z", { contact_id: "bia" }),
        lead("C", "compra_aprovada", "2026-12-30T10:05:00Z", { organization_id: "org-2" }),
      ]),
    ).toBe(false);
  });

  it("o próprio negócio já diz que foi pago (a mudança de etapa falhou): não cobra", async () => {
    expect(await paga([lead("A", "compra_aprovada", "2026-12-30T10:00:00Z")])).toBe(true);
  });

  it("o fluxo de “Pago” e o card movido à mão não entram na régua", async () => {
    const pago = lead("B", "compra_aprovada", "2026-12-30T10:05:00Z");
    expect(await paga([PIX, pago], "Pago")).toBe(false);
    expect(await paga([{ ...PIX, custom_fields: {} }, pago])).toBe(false);
  });
});

describe("mesmaCompra", () => {
  const c = (plataforma: string, produto: string | null) => ({ plataforma, produto });
  it("na loja a cesta paga substitui a abandonada; em curso, cada produto é uma venda", () => {
    expect(mesmaCompra(c("shopify", "Mochila"), c("shopify", "Garrafa e mais 1"))).toBe(true);
    expect(mesmaCompra(c("hotmart", "Curso A"), c("hotmart", "Curso B"))).toBe(false);
    expect(mesmaCompra(c("hotmart", "Curso A"), c("hotmart", "curso a e mais 2"))).toBe(true);
    expect(mesmaCompra(c("hotmart", null), c("hotmart", "Curso B"))).toBe(true);
  });
});

describe("encerrarRecuperacaoDeQuemPagou", () => {
  const compra = { plataforma: "kiwify", produto: "Curso de Bolos" };
  const pedir = (b: ReturnType<typeof banco>, negocioId?: string) =>
    encerrarRecuperacaoDeQuemPagou(b.client, { organizationId: ORG, contactId: "ana", compra, negocioId });

  it("encerra o lembrete vivo e libera a vaga do contato", async () => {
    const b = banco([PIX]);
    expect(await pedir(b)).toBe(1);
    expect(b.tabelas.followup_enrollments![0]).toMatchObject({
      status: "cancelled",
      cancel_reason: MOTIVO_JA_PAGOU,
      next_eval_at: null,
    });
  });

  it("aviso repetido de um pedido que JÁ estava pago não cala o carrinho novo", async () => {
    const b = banco([PIX, lead("B", "compra_aprovada", "2026-12-01T10:00:00Z")]);
    expect(await pedir(b, "B")).toBe(0);
    expect(b.tabelas.followup_enrollments![0]!.status).toBe("active");
  });
});
