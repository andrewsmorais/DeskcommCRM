// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PlanoDoTenant } from "./PlanoDoTenant";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("preencher no máximo não grava sozinho, e ativar manda 1000 de cada sem cobrar", async () => {
  const base = { whatsapp: 6, agentes_ia: 3, chatbots: 3, pipelines: 6, usuarios: 6 };
  const buscar = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ data: { assinatura: null, ativo: false, limites: null, pacote_base_escala: base } }),
  );
  vi.stubGlobal("fetch", buscar);
  render(<PlanoDoTenant organizationId="org-1" />);
  fireEvent.click(await screen.findByTestId("preencher-no-maximo"));
  expect(buscar).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByTestId("ativar-escala"));
  await waitFor(() => expect(buscar.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true));
  const corpo = JSON.parse(String(buscar.mock.calls.find((c) => c[1]?.method === "POST")![1]!.body));
  expect(corpo.limites).toEqual({ whatsapp: 1000, agentes_ia: 1000, chatbots: 1000, pipelines: 1000, usuarios: 1000 });
  expect(corpo.valor_mensal_cents).toBe(0);
  expect(corpo.cobrar_no_asaas).toBeUndefined();
  expect(Date.parse(corpo.ate)).toBeGreaterThan(Date.now() + 3600 * 86_400_000);
});
