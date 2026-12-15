import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACTOR_DO_INSTAGRAM,
  itemDoInstagram,
  provedorInstagram,
  telefoneDaBio,
  telefoneDoLinkDoWhatsapp,
  telefoneDoPerfil,
  termoDoInstagram,
} from "./provedor-instagram";
import { normalizeProspect } from "./schema";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("telefone do perfil do Instagram", () => {
  it("link do WhatsApp: wa.me e api.whatsapp.com", () => {
    expect(telefoneDoLinkDoWhatsapp("https://wa.me/5562988771234")).toBe("+5562988771234");
    expect(telefoneDoLinkDoWhatsapp("https://api.whatsapp.com/send?phone=5562988771234&text=oi")).toBe(
      "+5562988771234",
    );
    expect(telefoneDoLinkDoWhatsapp("https://linktr.ee/clinica")).toBeNull();
  });

  it("bio: aceita com DDD e recusa número sem DDD (não adivinha a cidade)", () => {
    expect(telefoneDaBio("Agende: (62) 98877-1234 📲")).toBe("+5562988771234");
    expect(telefoneDaBio("+55 62 3333-4444")).toBe("+556233334444");
    expect(telefoneDaBio("Ligue 98877-1234")).toBeNull();
    expect(telefoneDaBio("Desde 1998, 20 anos de sorrisos")).toBeNull();
  });

  it("ordem: contato comercial › link do WhatsApp › bio", () => {
    expect(
      telefoneDoPerfil({
        businessPhoneNumber: "62999990000",
        externalUrl: "https://wa.me/5562988771234",
        biography: "(62) 3333-4444",
      }),
    ).toBe("62999990000");
    expect(
      telefoneDoPerfil({ externalUrl: "https://wa.me/5562988771234", biography: "(62) 3333-4444" }),
    ).toBe("+5562988771234");
    expect(telefoneDoPerfil({ biography: "Fale conosco (62) 3333-4444" })).toBe("+556233334444");
    expect(telefoneDoPerfil({ biography: "sem número" })).toBeNull();
  });

  it("contato comercial com código do país separado", () => {
    expect(telefoneDoPerfil({ public_phone_number: "62988771234", public_phone_country_code: "55" })).toBe(
      "+5562988771234",
    );
  });
});

describe("perfil → candidato da prospecção", () => {
  it("vira um candidato que normalizeProspect aceita, com chave ig:, link do perfil e telefone", () => {
    const item = itemDoInstagram({
      username: "Clinica.Sorriso",
      fullName: "Clínica Sorriso Goiânia",
      biography: "Odontologia | WhatsApp (62) 98877-1234",
      externalUrls: [{ url: "https://wa.me/5562988771234" }, { url: "https://clinicasorriso.com.br" }],
      businessCategoryName: "Dentista",
      businessEmail: "contato@clinicasorriso.com.br",
    });
    const p = normalizeProspect(item);
    expect(p).toMatchObject({
      key: "ig:clinica.sorriso",
      name: "Clínica Sorriso Goiânia",
      phone: "+5562988771234",
      website: "https://clinicasorriso.com.br",
      category: "Dentista",
      maps_url: "https://www.instagram.com/Clinica.Sorriso/",
      emails: ["contato@clinicasorriso.com.br"],
    });
    expect(p?.socials).toContain("https://www.instagram.com/Clinica.Sorriso/");
  });

  it("perfil sem telefone entra SEM telefone (a esteira não aborda)", () => {
    const p = normalizeProspect(itemDoInstagram({ username: "loja_x", fullName: "Loja X", biography: "moda" }));
    expect(p).toMatchObject({ key: "ig:loja_x", phone: null });
  });

  it("sem usuário válido, o candidato é descartado", () => {
    expect(normalizeProspect(itemDoInstagram({ fullName: "Sem usuário" }))).toBeNull();
    expect(normalizeProspect(itemDoInstagram({ username: "<script>", fullName: "x" }))).toBeNull();
  });

  it("o termo junta nicho e cidade", () => {
    expect(termoDoInstagram({ niche: " dentista ", location: "Goiânia  GO" })).toBe("dentista Goiânia GO");
  });
});

describe("chamadas à Apify", () => {
  it("começa a busca no actor do Instagram, com teto de gasto, sem nova tentativa", async () => {
    const chamadas: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        chamadas.push({ url, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ data: { id: "run1", status: "RUNNING" } }), { status: 201 });
      }),
    );
    const r = await provedorInstagram.startSearch("apify_api_x", {
      niche: "dentista",
      location: "Goiânia",
      limit: 30,
      budget_usd: 2,
    } as never);
    expect(r).toEqual({ id: "run1", status: "RUNNING" });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]?.url).toContain(`acts/${ACTOR_DO_INSTAGRAM}/runs?maxItems=30&maxTotalChargeUsd=2`);
    expect(chamadas[0]?.body).toMatchObject({ search: "dentista Goiânia", searchType: "user", searchLimit: 30 });
  });

  it("lê os resultados, traduz e tira perfil repetido", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify([
            { username: "a1", fullName: "A", biography: "(62) 3333-4444" },
            { username: "A1", fullName: "A de novo" },
            { username: "b2", fullName: "B" },
          ]),
          { status: 200 },
        ),
      ),
    );
    const itens = await provedorInstagram.readResults("apify_api_x", "ds1", 50);
    expect(itens.map((i) => i.placeId)).toEqual(["ig:a1", "ig:b2"]);
  });
});
