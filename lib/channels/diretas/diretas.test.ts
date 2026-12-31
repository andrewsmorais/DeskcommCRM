import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { IDEIAS_DE_BOT, montarIdeia } from "@/lib/chatbot/ideias";
import { continuarFluxo, fatosVazios, iniciarFluxo, inicioPelaRede } from "@/lib/chatbot/motor";
import { grafoSchema, type Grafo } from "@/lib/chatbot/passos";
import { contatoVazio } from "@/lib/chatbot/regras";
import { problemasDoGrafo } from "@/lib/chatbot/validar";

import { assinaturaDaMeta, assinaturaDoTikTok, segredoDoTelegram } from "./assinatura";
import { isPublicPath } from "@/lib/auth/public-paths";

import { DADOS_DA_REDE, linkDoPerfil, partirTexto, REDES_DIRETAS, separarBotao } from "./catalogo";
import { fluxoDaRede, inicioDaRede, respostaPublica } from "./gatilhos";
import { FalhaDaRede, pedir } from "./http";
import {
  assinarEventosDoInstagram,
  enviarNoInstagram,
  linkDeAutorizacaoDoInstagram,
  trocarCodigoUnificado,
  urlDaContaDoInstagram,
} from "./instagram-api";
import { enviarNoMessenger, paginasAutorizadas, publicacoesDaPagina, urlDaPagina } from "./facebook-api";
import { gravarPerguntas, lerPerguntas, linkDoLoginDaMeta, registrarWebhookNaMeta } from "./login-da-meta";
import { lerFacebook, lerInstagram, lerTelegram, lerTikTok, MIDIA_DO_TELEGRAM } from "./leitura";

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
  it("o botão de link do chatbot é separado do texto; endereço no meio da frase não", () => {
    expect(separarBotao("Aqui está!\n\nAbrir: https://loja.com/x")).toEqual({ texto: "Aqui está!", rotulo: "Abrir", url: "https://loja.com/x" });
    for (const t of ["Veja https://loja.com", "Abrir: https://loja.com/x", "Oi\nAbrir: https://loja.com/x", "Oi\n\nAbrir: http://loja.com", "Oi\n\nUm rótulo comprido demais: https://x.com"])
      expect(separarBotao(t)).toBeNull();
  });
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
  it("\"só na próxima\" vale para a primeira publicação depois da data, e só ela", async () => {
    const desde = "2026-12-31T12:00:00.000Z";
    const g = grafo({ publicacoes: "proxima", proxima_desde: desde });
    const admin = {
      from: () => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "order"]) q[m] = () => q;
        q.limit = async () => ({ data: [{ id: "f", grafo: g }], error: null });
        return q;
      },
    } as never;
    const posts = async () => [
      { id: "p3", em: "2026-12-31T18:00:00+0000" },
      { id: "p2", em: "2026-12-31T13:00:00+0000" },
      { id: "p1", em: "2026-12-31T11:00:00+0000" },
    ];
    const conta = { organizationId: "o", sessionId: CANAL };
    expect(await fluxoDaRede(admin, conta, c("x", "p2"), posts)).toMatchObject({ flowId: "f" });
    expect(await fluxoDaRede(admin, conta, c("x", "p1"), posts)).toBeNull();
    expect(await fluxoDaRede(admin, conta, c("x", "p3"), posts)).toBeNull();
    expect(inicioDaRede(g, CANAL, c("x", "p2"))).toBeNull();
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
    expect(respostaPublica(f, "@ana", () => 0)).toBe("Oi @ana!");
    expect(respostaPublica(f, "@ana", () => 0.99)).toBe("Veja o direct");
    expect(respostaPublica({ respostasPublicas: [] }, "@ana")).toBeNull();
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

describe("Instagram pelo login unificado (app criado desde out/2026)", () => {
  const app = { id: "777", segredo: "s", linkDeAutorizacao: null, configuracaoId: "4242" };
  const chamadas: { url: string; metodo: string; corpo: string; autorizacao: string | null }[] = [];
  let paginaRecusa = false;
  const b64 = (t: string) => Buffer.from(t, "latin1").toString("base64").replace(/Z/g, "ZA").replace(/=/g, "ZD");
  const comPagina = (token: string) => {
    chamadas.length = 0;
    paginaRecusa = false;
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      const url = String(u);
      const autorizacao = new Headers(init?.headers).get("Authorization");
      chamadas.push({ url, metodo: init?.method ?? "GET", corpo: String(init?.body ?? ""), autorizacao });
      if (url.includes("/oauth/access_token")) return Response.json({ access_token: token });
      if (url.includes("assigned_instagram_accounts")) return Response.json({ data: [{ id: CONTA, username: "loja" }] });
      if (url.includes("assigned_pages"))
        return Response.json({ data: [{ id: "pg", access_token: "EApagina", instagram_business_account: { id: CONTA } }] });
      if (url.includes("/pg/messages"))
        return paginaRecusa
          ? Response.json({ error: { code: 200, message: "sem permissão" } }, { status: 403 })
          : Response.json({ message_id: b64("ig_dm_item:1:IGMessageID:9") });
      if (url.includes("/messages")) return Response.json({ message_id: "da-conta" });
      return Response.json({ success: true });
    });
  };
  afterEach(() => vi.unstubAllGlobals());

  it("autoriza pela configuração, sem lista de permissões no link; app antigo segue no login do Instagram", () => {
    const novo = new URL(linkDeAutorizacaoDoInstagram(app, "https://x/volta", "e"));
    expect(novo.host).toBe("www.facebook.com");
    expect(novo.searchParams.get("config_id")).toBe("4242");
    expect(novo.searchParams.get("scope")).toBeNull();
    const antigo = new URL(linkDeAutorizacaoDoInstagram({ ...app, configuracaoId: null }, "https://x/volta", "e"));
    expect(antigo.host).toBe("www.instagram.com");
  });

  it("o código vira o acesso e a lista de contas marcadas na tela da Meta", async () => {
    comPagina("EAtroca");
    const r = await trocarCodigoUnificado(app, "cod#_", "https://x/volta");
    expect(r).toEqual({ acesso: { token: "EAtroca", expiraEm: null }, contas: [{ contaId: CONTA, usuario: "loja", nome: null }] });
    expect(new URL(chamadas[0]!.url).searchParams.get("code")).toBe("cod");
  });

  it("envia pela Página, com o acesso DELA, e guarda o id no formato do webhook", async () => {
    comPagina("EAenvio");
    const id = await enviarNoInstagram("EAenvio", CONTA, { id: PESSOA }, { text: "oi" });
    expect(id).toBe(b64("new_ig_dm_item:1:IGMessageID:9"));
    const envio = chamadas.find((c) => c.url.endsWith("/pg/messages"));
    expect(envio?.autorizacao).toBe("Bearer EApagina");
    expect(chamadas.some((c) => c.url.includes("graph.instagram.com"))).toBe(false);
  });

  it("Página que recusa não perde a mensagem: sai pela conta, uma vez só", async () => {
    comPagina("EArecusa");
    paginaRecusa = true;
    expect(await enviarNoInstagram("EArecusa", CONTA, { id: PESSOA }, { text: "oi" })).toBe("da-conta");
    expect(chamadas.filter((c) => c.url.endsWith(`/${CONTA}/messages`))).toHaveLength(1);
  });

  it("acesso antigo (IG…) continua em graph.instagram.com/me", async () => {
    comPagina("IGantigo");
    await enviarNoInstagram("IGantigo", CONTA, { id: PESSOA }, { text: "oi" });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toMatch(/^https:\/\/graph\.instagram\.com\/v[\d.]+\/me\/messages$/);
  });

  it("assina os avisos da conta sem o que o login unificado não oferece", async () => {
    comPagina("EAassina");
    await assinarEventosDoInstagram("EAassina", CONTA);
    const campos = new URL(chamadas[0]!.url).searchParams.get("subscribed_fields")!.split(",");
    expect(chamadas[0]!.url).toContain(`/${CONTA}/subscribed_apps`);
    expect(campos).toContain("comments");
    expect(campos).not.toContain("message_edit");
  });

  it("lê o comentário com `comment_id` e a conversa que chega em `standby`", () => {
    const [c] = lerInstagram(instagram([], [{ field: "comments", value: { comment_id: "c9", text: "quero", from: { id: PESSOA }, media: { id: "p" } } }]));
    expect(c).toMatchObject({ tipo: "comentario", comentario: { id: "c9" } });
    const [m] = lerInstagram({ object: "instagram", entry: [{ id: CONTA, standby: [direto({ mid: "s1", text: "oi" })] }] });
    expect(m).toMatchObject({ tipo: "mensagem", msg: { text: "oi" } });
  });

  it("perguntas iniciais: grava até 4, lê de volta nos dois formatos e apaga com lista vazia", async () => {
    comPagina("EApergunta");
    const url = urlDaContaDoInstagram("EApergunta", CONTA);
    await gravarPerguntas("instagram", url, "EApergunta", ["Preço?", "Horário?"]);
    expect(JSON.parse(chamadas[0]!.corpo).ice_breakers[0].call_to_actions).toHaveLength(2);
    await gravarPerguntas("instagram", url, "EApergunta", []);
    expect(chamadas[1]!.metodo).toBe("DELETE");
    for (const ice_breakers of [[{ question: "Preço?", payload: "x" }], [{ call_to_actions: [{ question: "Preço?" }], locale: "default" }]]) {
      vi.stubGlobal("fetch", async () => Response.json({ data: [{ ice_breakers }] }));
      expect(await lerPerguntas("instagram", url, "EApergunta")).toEqual(["Preço?"]);
    }
  });
});

describe("TikTok: o que o exemplo de produção ensinou", () => {
  const evento = (event: string, content: Record<string, unknown>) => ({
    client_key: "app", event, create_time: 1_767_150_000, user_openid: "conta",
    content: JSON.stringify({ conversation_id: "c1", from: "ana", from_user: { id: "p1" }, timestamp: 1_767_150_000_000, ...content }),
  });
  it("guarda se a pessoa segue a conta e mostra o vídeo compartilhado", () => {
    expect(lerTikTok(evento("im_receive_msg", { message_id: "m", type: "text", text: { body: "oi" }, is_follower: true }))[0])
      .toMatchObject({ msg: { extras: { segue: true } } });
    expect(lerTikTok(evento("im_receive_msg", { message_id: "m", type: "share_post", share_post: { video_id: "76" } }))[0])
      .toMatchObject({ msg: { text: "Compartilhou um vídeo: 76" } });
  });
  it("link tiktok.me com código começa o fluxo do código", () => {
    expect(lerTikTok(evento("im_referral_msg", { referral: { source: "short_link", short_link: { ref: "promo" } } }))[0])
      .toMatchObject({ gatilho: { tipo: "link", codigo: "promo" } });
    expect(lerTikTok(evento("im_referral_msg", { referral: { source: "ad", ad: { ad_id: "1" } } }))).toEqual([]);
  });
});

describe("a volta da autorização", () => {
  it("toda rede que autoriza numa janela volta sem sessão: o proxy tem de deixar passar", () => {
    for (const rede of REDES_DIRETAS.filter((r) => DADOS_DA_REDE[r].porAutorizacao))
      expect(isPublicPath(`/api/v1/channels/redes/${rede}/callback`), rede).toBe(true);
    expect(isPublicPath("/api/v1/channels/redes/outra/callback")).toBe(false);
  });
});

describe("Messenger: a Página do Facebook", () => {
  const PAGINA = "555";
  const app = { id: "777", segredo: "s", linkDeAutorizacao: null, configuracaoId: "99" };
  const pagina = (messaging: unknown[], changes: unknown[] = []) => ({
    object: "page",
    entry: [{ id: PAGINA, time: 1_767_150_000_000, messaging, changes }],
  });
  const fala = (extra: Record<string, unknown>) => ({
    sender: { id: PESSOA }, recipient: { id: PAGINA }, timestamp: 1_767_150_000_000, ...extra,
  });
  const comentario = (v: Record<string, unknown>) => ({
    field: "feed",
    value: { item: "comment", verb: "add", comment_id: "p_c1", post_id: "555_1", message: "quero", from: { id: PESSOA, name: "Ana Lima" }, created_time: 1_767_150_000, ...v },
  });
  afterEach(() => vi.unstubAllGlobals());

  it("mensagem, eco, toque sem id e link com código", () => {
    expect(lerFacebook(pagina([fala({ message: { mid: "m1", text: "oi" } })]))[0]).toMatchObject({
      contaId: PAGINA, msg: { platform: "facebook", text: "oi", direction: "inbound", externalId: `facebook:${PAGINA}:m1` },
    });
    const eco = { sender: { id: PAGINA }, recipient: { id: PESSOA }, timestamp: 1, message: { mid: "m2", text: "olá", is_echo: true } };
    expect(lerFacebook(pagina([eco]))[0]).toMatchObject({ msg: { direction: "outbound", conversationId: PESSOA } });
    expect(lerFacebook(pagina([fala({ postback: { title: "Começar", payload: "comecar", referral: { ref: "promo" } } })]))[0])
      .toMatchObject({ msg: { text: "Começar" }, gatilho: { tipo: "link", codigo: "promo" } });
    // Recibo de leitura vem por marca d'água, sem dizer qual mensagem: não vira nada.
    expect(lerFacebook(pagina([fala({ read: { watermark: 1 } })]))).toEqual([]);
  });

  it("só comentário NOVO de outra pessoa vira gatilho", () => {
    expect(lerFacebook(pagina([], [comentario({})]))[0]).toMatchObject({
      tipo: "comentario",
      comentario: { id: "p_c1", publicacaoId: "555_1", autorId: PESSOA, autorNome: "Ana Lima", texto: "quero" },
    });
    for (const v of [{ verb: "edited" }, { verb: "remove" }, { item: "reaction" }, { from: { id: PAGINA } }])
      expect(lerFacebook(pagina([], [comentario(v)]))).toEqual([]);
    expect(lerInstagram(pagina([], [comentario({})]))).toEqual([]);
  });

  it("no Facebook não há @: a resposta pública leva o nome", () => {
    expect(respostaPublica({ respostasPublicas: ["Te mandei, {{usuario}}!"] }, "Ana Lima", () => 0)).toBe("Te mandei, Ana Lima!");
  });

  it("autoriza pela configuração e traz as Páginas com o acesso de cada uma", async () => {
    expect(new URL(linkDoLoginDaMeta(app, "https://x/volta", "e")).searchParams.get("config_id")).toBe("99");
    vi.stubGlobal("fetch", async (u: string) =>
      Response.json(
        String(u).includes("access_token?")
          ? { access_token: "EAsistema" }
          : String(u).includes("assigned_pages")
            ? { data: [{ id: PAGINA, name: "Loja", access_token: "EApagina" }, { id: "sem-acesso", name: "X" }] }
            : {},
      ),
    );
    expect(await paginasAutorizadas(app, "c", "https://x/volta")).toEqual([
      { contaId: PAGINA, nome: "Loja", usuario: PAGINA, token: "EApagina" },
    ]);
  });

  it("envia, cadastra o webhook e lista publicações nos endereços da Página", async () => {
    const chamadas: { url: string; corpo: Record<string, unknown>; autorizacao: string | null }[] = [];
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      chamadas.push({ url: String(u), corpo: init?.body ? JSON.parse(String(init.body)) : {}, autorizacao: new Headers(init?.headers).get("Authorization") });
      return Response.json({ message_id: "m", data: [{ id: "555_1", message: "Promo", full_picture: "https://x/y.jpg" }] });
    });
    await enviarNoMessenger("EApagina", PAGINA, { comment_id: "p_c1" }, { text: "oi" });
    expect(chamadas[0]).toMatchObject({ url: `${urlDaPagina(PAGINA)}/messages`, corpo: { recipient: { comment_id: "p_c1" }, messaging_type: "RESPONSE" } });
    await registrarWebhookNaMeta("facebook", app, { url: "https://x/w", verificacao: "v", eventos: ["messages", "feed"] });
    expect(chamadas[1]).toMatchObject({ corpo: { object: "page", fields: "messages,feed" }, autorizacao: "Bearer 777|s" });
    expect(await publicacoesDaPagina("EApagina", PAGINA)).toMatchObject([{ id: "555_1", legenda: "Promo" }]);
  });
});
