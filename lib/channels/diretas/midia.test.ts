import { beforeEach, describe, expect, it, vi } from "vitest";

const respostas: Response[] = [];
const pedidos: string[] = [];
vi.mock("@/lib/net/fetch-com-ip-fixo", () => ({
  fetchComIpFixo: async (u: URL) => {
    pedidos.push(String(u));
    const r = respostas.shift();
    if (!r) throw new TypeError(`fetch failed ${u}`);
    return r;
  },
}));

import { baixar } from "./midia";

const salto = (location: string) => new Response(null, { status: 302, headers: { location } });
beforeEach(() => {
  respostas.length = 0;
  pedidos.length = 0;
});

describe("baixar a foto que a pessoa mandou", () => {
  it("segue o redirecionamento da CDN e fica com o tipo declarado", async () => {
    respostas.push(salto("https://cdn.exemplo.com/f.jpg"), new Response("abc", { headers: { "content-type": "image/jpeg" } }));
    const r = await baixar("https://lookaside.exemplo.com/x");
    expect(r).toMatchObject({ mime: "image/jpeg" });
    expect(r.buffer.toString()).toBe("abc");
    expect(pedidos).toHaveLength(2);
  });
  it("não segue para dentro da rede da VPS nem para sempre", async () => {
    respostas.push(salto("http://169.254.169.254/latest"));
    await expect(baixar("https://cdn.exemplo.com/x")).rejects.toThrow();
    expect(pedidos).toHaveLength(1);
    respostas.push(...Array.from({ length: 5 }, () => salto("https://cdn.exemplo.com/y")));
    await expect(baixar("https://cdn.exemplo.com/x")).rejects.toThrow("vezes demais");
  });
  it("o erro de rede não leva o endereço", async () => {
    await expect(baixar("https://api.exemplo.com/botSEGREDO/x")).rejects.toThrow(/^Falha de rede ao baixar a mídia\.$/);
  });
});
