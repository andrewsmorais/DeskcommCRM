/**
 * Webhook de evento da Nuvemshop: assinatura conferida ANTES de procurar a loja.
 *
 * Auditoria de 21/11/2026. A rota `/webhooks/nuvemshop/[event]` lia o
 * `store_id` do corpo, achava a empresa dona da loja e só então conferia a
 * assinatura — e a recusa gravava `nuvemshop.webhook_invalid_signature` na
 * auditoria DA EMPRESA ESCOLHIDA por quem mandou. Agora sem assinatura nada é
 * procurado nem gravado.
 */
import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const estado = vi.hoisted(() => ({ tabelas: [] as string[] }));

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      estado.tabelas.push(tabela);
      throw new Error("parou-no-banco");
    },
  }),
}));

import { audit } from "@/lib/audit";
import { POST } from "@/app/api/v1/webhooks/nuvemshop/[event]/route";

const SEGREDO = "segredo-do-app-no-env";

function pedido(segredo: string) {
  const corpo = JSON.stringify({ store_id: 777001, event: "order/paid", id: 1 });
  const assinatura = createHmac("sha256", segredo).update(corpo, "utf8").digest("hex");
  return POST(
    new NextRequest("http://localhost/api/v1/webhooks/nuvemshop/order-paid", {
      method: "POST",
      body: corpo,
      headers: { "content-type": "application/json", "x-linkedstore-hmac-sha256": assinatura },
    }),
    { params: Promise.resolve({ event: "order-paid" }) },
  );
}

beforeEach(() => {
  process.env.NUVEMSHOP_APP_ID = "app";
  process.env.NUVEMSHOP_CLIENT_ID = "cli";
  process.env.NUVEMSHOP_CLIENT_SECRET = SEGREDO;
  estado.tabelas = [];
  vi.mocked(audit).mockClear();
});

describe("evento da Nuvemshop", () => {
  it("assinatura errada: 401 sem tocar no banco e sem auditar", async () => {
    const res = await pedido("outro-segredo");
    expect(res.status).toBe(401);
    expect(estado.tabelas).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });

  it("controle: assinatura certa segue para a busca da loja", async () => {
    await expect(pedido(SEGREDO)).rejects.toThrow("parou-no-banco");
    expect(estado.tabelas.length).toBeGreaterThan(0);
  });
});
