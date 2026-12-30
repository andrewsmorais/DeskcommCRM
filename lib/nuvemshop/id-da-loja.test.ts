import { describe, expect, it, vi } from "vitest";

import { acharIdDaLoja, idNaPagina } from "./id-da-loja";

describe("número da loja Nuvemshop", () => {
  it("lê o LS.store da vitrine, ou a pasta dos arquivos da loja", () => {
    expect(idNaPagina('<script>LS.store = { id : 1234567, url : "x" };</script>')).toBe("1234567");
    expect(idNaPagina('LS.store={"id":"98"}')).toBe("98");
    expect(idNaPagina('src="//acdn.mitiendanube.com/stores/001/234/567/themes/a.js"')).toBe("1234567");
    expect(idNaPagina("<html>outra loja</html>")).toBeNull();
  });

  it("aceita o número digitado sem ir à rede", async () => {
    const buscar = vi.fn();
    expect(await acharIdDaLoja(" 1234567 ", buscar as never)).toBe("1234567");
    expect(buscar).not.toHaveBeenCalled();
  });

  it("segue o redirecionamento da loja, mas nunca para a rede interna", async () => {
    const ida = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "https://www.loja.com.br/" } }))
      .mockResolvedValueOnce(new Response("LS.store = { id : 77 }"));
    expect(await acharIdDaLoja("loja.com.br", ida as never)).toBe("77");
    expect(ida.mock.calls.map((c) => c[0])).toEqual(["https://loja.com.br", "https://www.loja.com.br/"]);

    const presa = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    expect(await acharIdDaLoja("loja.com.br", presa as never)).toBeNull();
    expect(presa).toHaveBeenCalledTimes(1);
  });
});
