import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { IDEIAS_DE_BOT, montarIdeia } from "@/lib/chatbot/ideias";
import { continuarFluxo, fatosVazios, iniciarFluxo, inicioPelaRede } from "@/lib/chatbot/motor";
import { grafoSchema, type Grafo } from "@/lib/chatbot/passos";
import { contatoVazio } from "@/lib/chatbot/regras";
import { problemasDoGrafo } from "@/lib/chatbot/validar";

import { assinaturaDaMeta, assinaturaDoTikTok, segredoDoTelegram } from "./assinatura";
import { linkDoPerfil, partirTexto } from "./catalogo";
import { inicioDaRede, respostaPublica } from "./gatilhos";
import { FalhaDaRede, pedir } from "./http";
import { lerInstagram, lerTelegram, lerTikTok, MIDIA_DO_TELEGRAM } from "./leitura";

const CONTA = "17841400000000001";
const PESSOA = "9988776655";
const instagram = (messaging: unknown[], changes: unknown[] = []) => ({
  object: "instagram",
  entry: [{ id: CONTA, time: 1_767_150_000, messaging, changes }],
});
const direto = (message: unknown, extra: Record<string, unknown> = {}) => ({
  sender: { id: PESSOA },
  recipient: { id: CONTA },
  timestamp: 1_767_150_000_000,
  message,
  ...extra,
});

describe("Instagram: o que chega", () => {
  it("mensagem comum: a conversa é a pessoa, e não há telefone", () => {
    const [e] = lerInstagram(instagram([direto({ mid: "m1", text: "oi" })]));
    expect(e).toMatchObject({
      tipo: "mensagem",
      contaId: CONTA,
      msg: { direction: "inbound", text: "oi", conversationId: PESSOA, externalId: `instagram:${CONTA}:m1` },
    });
    expect(e && "gatilho" in e ? e.gatilho : undefined).toBeUndefined();
  });

  it("o eco do que a conta mandou é SAÍDA, na conversa da pessoa", () => {
    const [e] = lerInstagram(
      instagram([{ sender: { id: CONTA }, recipient: { id: PESSOA }, timestamp: 1, message: { mid: "m2", text: "ola", is_echo: true } }]),
    );
    expect(e).toMatchObject({ msg: { direction: "outbound", conversationId: PESSOA } });
  });

  it("story respondido, story com menção e link com código viram gatilho", () => {
    const g = (m: unknown, x = {}) => {
      const [e] = lerInstagram(instagram([direto(m, x)]));
      return e?.tipo === "mensagem" ? e.gatilho : null;
    };
    expect(g({ mid: "a", text: "amei", reply_to: { story: { id: "s", url: "https://x/y" } } })).toEqual({ tipo: "resposta_story" });
    expect(g({ mid: "b", attachments: [{ type: "story_mention", payload: { url: "https://x/y" } }] })).toEqual({ tipo: "mencao_story" });
    expect(g({ mid: "c", text: "oi" }, { referral: { ref: "promo", source: "SHORTLINK" } })).toEqual({ tipo: "link", codigo: "promo" });
  });

  it("comentário vira evento; o da própria conta NÃO (seria um laço em público)", () => {
    const c = (from: unknown) =>
      lerInstagram(instagram([], [{ field: "comments", value: { id: "c1", text: "quero", from, media: { id: "p1" } } }]));
    expect(c({ id: PESSOA, username: "ana" })[0]).toMatchObject({
      tipo: "comentario",
      comentario: { id: "c1", publicacaoId: "p1", autorId: PESSOA, autorUsuario: "ana", texto: "quero", aoVivo: false },
    });
    expect(c({ id: CONTA, username: "loja" })).toEqual([]);
  });

  it("apagada, editada e lida mexem na mensagem que já existe", () => {
    expect(lerInstagram(instagram([direto({ mid: "m9", is_deleted: true })]))[0]).toMatchObject({ tipo: "edicao", apagada: true });
    expect(lerInstagram(instagram([direto(undefined, { message_edit: { mid: "m9", text: "novo" } })]))[0]).toMatchObject({ tipo: "edicao", body: "novo" });
    expect(lerInstagram(instagram([direto(undefined, { read: { mid: "m9" } })]))[0]).toMatchObject({ msg: { kind: "status", status: "read" } });
  });

  it("corpo de outro produto ou lixo não gera nada", () => {
    for (const x of [null, [], "x", { object: "page", entry: [{ id: CONTA, messaging: [direto({ mid: "m", text: "oi" })] }] }])
      expect(lerInstagram(x)).toEqual([]);
  });
});

describe("Telegram: o que chega", () => {
  const m = (x: Record<string, unknown>) => ({
    message: { message_id: 7, date: 1_767_150_000, chat: { id: 55, type: "private" }, from: { id: 55, first_name: "Ana", username: "ana" }, ...x },
  });
  it("texto, foto com legenda e /start com código", () => {
    expect(lerTelegram(m({ text: "oi" }), "123")[0]).toMatchObject({
      msg: { text: "oi", conversationId: "55", externalId: "telegram:123:55:7", identity: { displayName: "Ana", username: "ana" } },
    });
    const [foto] = lerTelegram(m({ caption: "olha", photo: [{ file_id: "p" }, { file_id: "G" }] }), "123");
    expect(foto).toMatchObject({ msg: { text: "olha", attachments: [{ type: "image", url: `${MIDIA_DO_TELEGRAM}G` }] } });
    expect(lerTelegram(m({ text: "/start promo" }), "123")[0]).toMatchObject({ gatilho: { tipo: "link", codigo: "promo" } });
  });
  it("grupo e outro robô ficam de fora", () => {
    expect(lerTelegram(m({ text: "oi", chat: { id: 1, type: "group" } }), "123")).toEqual([]);
    expect(lerTelegram(m({ text: "oi", from: { id: 9, is_bot: true } }), "123")).toEqual([]);
  });
});

describe("TikTok: o que chega", () => {
  it("o conteúdo é um JSON dentro de um texto", () => {
    const corpo = {
      client_key: "app", event: "im_receive_msg", create_time: 1_767_150_000, user_openid: "conta",
      content: JSON.stringify({ message_id: "m1", conversation_id: "c/1", timestamp: 1_767_150_000_000, type: "text", text: { body: "oi" }, from_user: { id: "p1" } }),
    };
    expect(lerTikTok(corpo)[0]).toMatchObject({ contaId: "conta", msg: { text: "oi", conversationId: "c/1", participantId: "p1", direction: "inbound" } });
    expect(lerTikTok({ ...corpo, content: "{" })).toEqual([]);
    expect(lerTikTok({ ...corpo, event: "im_receive_msg_eu" })).toEqual([]);
  });
});

describe("prova de origem", () => {
  const hmac = (s: string, k = "segredo") => createHmac("sha256", k).update(s).digest("hex");
  it("Meta: corpo mexido, segredo errado e cabeçalho ausente são recusados", () => {
    expect(assinaturaDaMeta("{}", `sha256=${hmac("{}")}`, "segredo")).toBe(true);
    expect(assinaturaDaMeta("{ }", `sha256=${hmac("{}")}`, "segredo")).toBe(false);
    expect(assinaturaDaMeta("{}", `sha256=${hmac("{}", "outro")}`, "segredo")).toBe(false);
    expect(assinaturaDaMeta("{}", null, "segredo")).toBe(false);
    expect(assinaturaDaMeta("{}", `sha256=${hmac("{}", "")}`, "")).toBe(false);
  });
  it("TikTok: entrega velha reapresentada não vale", () => {
    const agora = 1_767_150_000_000;
    const cab = `t=1767150000,s=${hmac("1767150000.{}")}`;
    expect(assinaturaDoTikTok("{}", cab, "segredo", agora)).toBe(true);
    expect(assinaturaDoTikTok("{}", cab, "segredo", agora + 6 * 60_000)).toBe(false);
    expect(assinaturaDoTikTok("{}", "t=1767150000", "segredo", agora)).toBe(false);
  });
  it("Telegram: só o segredo que nós demos", () => {
    const s = "a".repeat(64);
    expect(segredoDoTelegram(s, s)).toBe(true);
    expect(segredoDoTelegram("b".repeat(64), s)).toBe(false);
    expect(segredoDoTelegram(null, s)).toBe(false);
    expect(segredoDoTelegram("", "")).toBe(false);
  });
});

describe("erro da rede", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("nunca leva o endereço, que no Telegram contém o token", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed https://api.telegram.org/bot123:SEGREDO/x")));
    const err = await pedir("telegram", "https://api.telegram.org/bot123:SEGREDO/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FalhaDaRede);
    expect(String(err)).not.toContain("SEGREDO");
  });
});

describe("texto e perfil", () => {
  it("no Instagram o limite é em bytes, e nada se perde", () => {
    const texto = "ação ".repeat(400).trim();
    const partes = partirTexto("instagram", texto);
    expect(partes.length).toBeGreaterThan(1);
    for (const p of partes) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(1000);
    expect(partes.join(" ")).toBe(texto);
    expect(partirTexto("telegram", "oi")).toEqual(["oi"]);
    expect(partirTexto("telegram", "  ")).toEqual([]);
  });
  it("usuário estranho não vira link", () => {
    expect(linkDoPerfil("instagram", "@loja.legal")).toBe("https://instagram.com/loja.legal");
    expect(linkDoPerfil("instagram", "x/../y")).toBeNull();
  });
});

const no = (id: string, type: string, data: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, data });
const liga = (source: string, target: string, sourceHandle = "proximo") => ({ id: `${source}-${target}`, source, target, sourceHandle });
const CANAL = "11111111-1111-4111-8111-111111111111";

describe("qual fluxo o acontecimento começa", () => {
  const grafo = (data: Record<string, unknown>): Grafo =>
    grafoSchema.parse({ nodes: [no("i", "inicio_rede", data)], edges: [] });
  const c = (texto: string, publicacaoId = "p1") => ({ tipo: "comentario" as const, texto, publicacaoId });

  it("palavra INTEIRA, sem ligar para acento e maiúscula", () => {
    const g = grafo({ palavras: ["eu", "promoção", "🔥"] });
    expect(inicioDaRede(g, CANAL, c("EU!"))).not.toBeNull();
    expect(inicioDaRede(g, CANAL, c("quero a PROMOCAO"))).not.toBeNull();
    expect(inicioDaRede(g, CANAL, c("🔥🔥"))).not.toBeNull();
    expect(inicioDaRede(g, CANAL, c("meu"))).toBeNull();
  });
  it("publicação escolhida, conta e tipo filtram", () => {
    const g = grafo({ publicacoes: "escolhidas", publicacao_ids: ["p1"] });
    expect(inicioDaRede(g, CANAL, c("x"))).not.toBeNull();
    expect(inicioDaRede(g, CANAL, c("x", "p2"))).toBeNull();
    expect(inicioDaRede(g, CANAL, { tipo: "ao_vivo", texto: "x" })).toBeNull();
    expect(inicioDaRede(grafo({ channel_session_id: "22222222-2222-4222-8222-222222222222" }), CANAL, c("x"))).toBeNull();
  });
  it("o mais específico vence o geral", () => {
    const geral = inicioDaRede(grafo({}), CANAL, c("quero"))!;
    const comPalavra = inicioDaRede(grafo({ palavras: ["quero"] }), CANAL, c("quero"))!;
    const daPublicacao = inicioDaRede(grafo({ publicacoes: "escolhidas", publicacao_ids: ["p1"] }), CANAL, c("quero"))!;
    expect(daPublicacao.peso).toBeGreaterThan(comPalavra.peso);
    expect(comPalavra.peso).toBeGreaterThan(geral.peso);
  });
  it("a resposta pública troca {{usuario}} e sai uma só", () => {
    const f = { respostasPublicas: ["Oi {{usuario}}!", "Veja o direct"] };
    expect(respostaPublica(f, "ana", () => 0)).toBe("Oi @ana!");
    expect(respostaPublica(f, "ana", () => 0.99)).toBe("Veja o direct");
    expect(respostaPublica({ respostasPublicas: [] }, "ana")).toBeNull();
  });
});

describe("o fluxo no chatbot", () => {
  const fluxo = (nos: ReturnType<typeof no>[], ligs: ReturnType<typeof liga>[]) => grafoSchema.parse({ nodes: nos, edges: ligs });
  const msg = (t = "oi") => ({ texto: t });

  it("duas mensagens antes da resposta impedem ligar: a Meta só entrega a primeira", () => {
    const duas = fluxo(
      [no("i", "inicio_rede"), no("a", "enviar_mensagem", msg()), no("b", "enviar_mensagem", msg())],
      [liga("i", "a"), liga("a", "b")],
    );
    expect(problemasDoGrafo(duas).join()).toContain("uma mensagem só");
    const story = fluxo(
      [no("i", "inicio_rede", { gatilho: "resposta_story" }), no("a", "enviar_mensagem", msg()), no("b", "enviar_mensagem", msg())],
      [liga("i", "a"), liga("a", "b")],
    );
    expect(problemasDoGrafo(story)).toEqual([]);
  });

  it("as ideias prontas só precisam do endereço da oferta para ligar", () => {
    for (const id of ["comentou_recebe_link", "link_so_para_seguidor"]) {
      let n = 0;
      const g = grafoSchema.parse(montarIdeia(IDEIAS_DE_BOT.find((i) => i.id === id)!, () => `n${++n}`));
      expect(problemasDoGrafo(g).filter((p) => !p.includes("link")), id).toEqual([]);
    }
  });

  it("quem não segue é chamado a seguir; quando segue, recebe", () => {
    let n = 0;
    const g = grafoSchema.parse(montarIdeia(IDEIAS_DE_BOT.find((i) => i.id === "link_so_para_seguidor")!, () => `n${++n}`));
    const inicio = inicioPelaRede(g, g.nodes.find((x) => x.type === "inicio_rede")!.id)!;
    const ctx = (mensagem: string | null, segue: boolean | null) => ({
      mensagem, agora: new Date("2026-12-31T12:00:00Z"), fuso: "America/Sao_Paulo",
      contato: contatoVazio(), conversa: { ...fatosVazios(), segue_perfil: segue },
    });
    const textos = (r: { efeitos: unknown[] }) => JSON.stringify(r.efeitos);
    const um = iniciarFluxo(g, inicio, ctx(null, null));
    expect(textos(um)).toContain("Quero receber");
    const dois = continuarFluxo(g, um.sessao, ctx("Quero receber", false));
    expect(textos(dois)).toContain("siga o nosso perfil");
    const tres = continuarFluxo(g, dois.sessao, ctx("Já segui", true));
    expect(textos(tres)).toContain("Obrigado por seguir");
    // Sem resposta da Meta, passa: cobrar de quem já segue seria pior.
    expect(textos(continuarFluxo(g, um.sessao, ctx("Quero receber", null)))).toContain("Obrigado por seguir");
  });
});
