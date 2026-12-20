import type { WahaClient } from "@/lib/waha/client";
import type * as WahaClientModule from "@/lib/waha/client";
import type * as WahaSendModule from "@/lib/waha/send";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O MENU DO CHATBOT COMO ENQUETE no número por QR Code (`lib/channels/enquete.ts`).
 *
 * O que estas provas seguram:
 *   - com o pedido de enquete, sai `sendPoll` com as opções inteiras, e não o texto;
 *   - sem o pedido, sai o texto numerado de sempre (fluxo antigo não muda);
 *   - o WAHA RECUSOU a enquete → sai o texto numerado (o menu nunca some);
 *   - tempo esgotado / conexão caída → o erro SOBE, porque a enquete pode ter
 *     saído e o texto por cima mandaria o menu duas vezes.
 */

const sendPoll = vi.fn();
const sendMessage = vi.fn();
vi.mock("@/lib/waha/client", async () => {
  const actual = await vi.importActual<typeof WahaClientModule>("@/lib/waha/client");
  return { ...actual, getWahaClient: () => ({ sendPoll, sendMessage }) as Partial<WahaClient> };
});
vi.mock("@/lib/waha/send", async () => {
  const actual = await vi.importActual<typeof WahaSendModule>("@/lib/waha/send");
  return { ...actual, marcarConversaComoLida: async () => {} };
});
vi.mock("@/lib/logger", () => ({ logger: { warn: () => {}, info: () => {}, error: () => {}, debug: () => {} } }));

import { wahaAdapter } from "./waha";

const envelope = (escolhas: Record<string, unknown> | null) =>
  ({
    organizationId: "org-1",
    sessionRef: "s1",
    // `@lid` não passa pela resolução de telefone — o teste não toca a rede.
    to: "1234@lid",
    kind: "text",
    body: "Com quem?\n\n1. Vinícius\n2. Pedro",
    escolhas,
  }) as unknown as Parameters<typeof wahaAdapter.send>[0];

beforeEach(() => {
  sendPoll.mockReset();
  sendMessage.mockReset();
  sendMessage.mockResolvedValue({ id: "texto-1" });
  sendPoll.mockResolvedValue({ id: "enquete-1" });
});

describe("adapter WAHA: escolhas como enquete", () => {
  it("com o pedido, manda a enquete com a pergunta e as opções inteiras", async () => {
    const r = await wahaAdapter.send(
      envelope({ pergunta: "Com quem?", opcoes: ["Vinícius", "Pedro"], enquete: true }),
    );
    expect(sendPoll).toHaveBeenCalledWith("s1", "1234@lid", { name: "Com quem?", options: ["Vinícius", "Pedro"] });
    expect(sendMessage).not.toHaveBeenCalled();
    expect(r.externalId).toBe("enquete-1");
  });

  it("sem o pedido, sai o texto numerado de sempre", async () => {
    await wahaAdapter.send(envelope({ pergunta: "Com quem?", opcoes: ["Vinícius", "Pedro"] }));
    expect(sendPoll).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledWith("s1", "1234@lid", "Com quem?\n\n1. Vinícius\n2. Pedro", null);
  });

  it("o WAHA recusou a enquete: sai o texto numerado", async () => {
    sendPoll.mockRejectedValue(new Error("waha_poll_501"));
    const r = await wahaAdapter.send(
      envelope({ pergunta: "Com quem?", opcoes: ["Vinícius", "Pedro"], enquete: true }),
    );
    expect(sendMessage).toHaveBeenCalledWith("s1", "1234@lid", "Com quem?\n\n1. Vinícius\n2. Pedro", null);
    expect(r.externalId).toBe("texto-1");
  });

  it("tempo esgotado: o erro sobe e o texto NÃO sai por cima", async () => {
    sendPoll.mockRejectedValue(new Error("The operation was aborted due to timeout"));
    await expect(
      wahaAdapter.send(envelope({ pergunta: "Com quem?", opcoes: ["Vinícius", "Pedro"], enquete: true })),
    ).rejects.toThrow(/timeout/);
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
