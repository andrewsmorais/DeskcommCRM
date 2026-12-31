/**
 * O caminho inteiro do "comentou, recebe no direct", com o banco em memória e a Meta
 * trocada por um dublê de `fetch`: comentário → conversa → fluxo → a ÚNICA mensagem que
 * a Meta permite → a segunda só depois da resposta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bancoEmMemoria, type Linha } from "@/tests/helpers/banco-em-memoria";

import { bancoDoTeste, efeitos } from "./dubles.testutil";

vi.mock("@/lib/webhooks/secrets", () => ({
  decryptWebhookSecret: async (_: unknown, v: string) => v.replace("cifrado:", ""),
  encryptWebhookSecret: async (_: unknown, v: string) => `cifrado:${v}`,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => bancoDoTeste.atual }));
vi.mock("../pos-entrada", () => ({ aplicarEfeitosPosEntrada: async (_: unknown, e: unknown) => void efeitos.push(e) }));
vi.mock("@/lib/atendimento/origem", () => ({
  beginServiceAtOrigin: async (_a: unknown, org: string) => ({ organization_id: org, conversation_id: "conv" }),
}));

import { instagramAdapter } from "./adaptadores";
import { receberEvento } from "./entrada";
import { lerInstagram } from "./leitura";

const ORG = "org-a";
const CONTA = "1784";
const PESSOA = "998";
const conta = { sessionId: "canal", organizationId: ORG, contaId: CONTA, nome: "Instagram · @loja" };
const chamadas: { url: string; corpo: Record<string, unknown> }[] = [];
let recusar: { url: string; status: number; code: number } | null = null;
let tabelas: Record<string, Linha[]>;
let rpcs: { nome: string; args: Linha }[];

function comentario(id: string, texto = "quero"): unknown {
  return {
    object: "instagram",
    entry: [{ id: CONTA, time: Math.floor(Date.now() / 1000), changes: [{ field: "comments", value: { id, text: texto, from: { id: PESSOA, username: "ana" }, media: { id: "p1" } } }] }],
  };
}
const direto = (mid: string, text: string, saida = false) => ({
  object: "instagram",
  entry: [{ id: CONTA, messaging: [{ sender: { id: saida ? CONTA : PESSOA }, recipient: { id: saida ? PESSOA : CONTA }, timestamp: Date.now(), message: { mid, text } }] }],
});
const receber = async (payload: unknown) => {
  const r: string[] = [];
  for (const e of lerInstagram(payload)) r.push(await receberEvento(bancoDoTeste.atual!, "instagram", conta, e));
  return r;
};
const enviar = (body: string) =>
  instagramAdapter.send({ organizationId: ORG, sessionRef: CONTA, to: "x", kind: "text", body, providerConversationId: PESSOA });

beforeEach(() => {
  chamadas.length = 0;
  efeitos.length = 0;
  recusar = null;
  const b = bancoEmMemoria({
    channel_sessions: [{ id: "canal", organization_id: ORG, provider: "instagram", rede_conta_id: CONTA, rede_token_encrypted: "cifrado:TOKEN", archived_at: null, rede_token_expira_em: null }],
    chatbot_flows: [{
      id: "fluxo", organization_id: ORG, is_active: true, updated_at: "2026-12-31",
      grafo: { nodes: [{ id: "i", type: "inicio_rede", position: { x: 0, y: 0 }, data: { palavras: ["quero"], respostas_publicas: ["Olha o direct, {{usuario}}!"] } }], edges: [] },
    }],
    contacts: [], conversations: [], messages: [], rede_comentarios: [],
  });
  ({ tabelas, rpcs } = b);
  // O dublê do PostgREST não conhece índice único nem a RPC da conversa: acrescenta os dois.
  const de = b.client.from.bind(b.client) as unknown as (t: string) => Record<string, unknown>;
  const UNICOS: Record<string, string[][]> = {
    messages: [["organization_id", "external_id"]],
    rede_comentarios: [["organization_id", "comentario_id"], ["organization_id", "flow_id", "publicacao_id", "autor_id"]],
  };
  bancoDoTeste.atual = {
    from: (t: string) => {
      const q = de(t) as { insert: (v: Linha) => unknown };
      const inserir = q.insert.bind(q);
      q.insert = (v: Linha) => {
        const repetida = UNICOS[t]?.some((cols) => tabelas[t]!.some((l) => cols.every((c) => l[c] === v[c])));
        // As colunas que o banco preenche sozinho.
        const agora = new Date().toISOString();
        if (!repetida) return inserir({ created_at: agora, direto_enviado_em: null, ...v });
        const erro = { data: null, error: { code: "23505", message: "duplicate" } };
        return { select: () => ({ maybeSingle: async () => erro, single: async () => erro }) };
      };
      return q;
    },
    rpc: async (nome: string, args: Linha) => {
      rpcs.push({ nome, args });
      if (nome !== "fn_upsert_wa_conversation") return { data: null, error: null };
      if (!tabelas.conversations!.some((c) => c.id === "conv"))
        tabelas.conversations!.push({ id: "conv", organization_id: args.p_org, contact_id: args.p_contact, channel_session_id: args.p_session, channel: "whatsapp", provider_conversation_id: null });
      return { data: "conv", error: null };
    },
  } as never;
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    chamadas.push({ url: u, corpo: init?.body ? JSON.parse(String(init.body)) : {} });
    if (recusar && u.includes(recusar.url))
      return Response.json({ error: { message: "recusado", code: recusar.code } }, { status: recusar.status });
    if (u.endsWith("/me/messages")) return Response.json({ recipient_id: PESSOA, message_id: `mid-${chamadas.length}` });
    if (u.includes("fields=name")) return Response.json({ error: { message: "sem permissão", code: 230 } }, { status: 403 });
    return Response.json({ id: "ok" });
  });
});
afterEach(() => vi.unstubAllGlobals());

const inicios = () => rpcs.filter((r) => r.args.p_event_type === "chatbot.inicio_requested");

describe("comentou na publicação", () => {
  it("vira contato, conversa do Instagram e fluxo; responde em público; e NÃO acorda a IA", async () => {
    expect(await receber(comentario("c1"))).toEqual(["comentario_iniciou_fluxo"]);
    expect(tabelas.contacts![0]).toMatchObject({
      source: "instagram", name: "@ana", social_identity: `instagram:${CONTA}:${PESSOA}`,
      custom_fields: { link_instagram: "https://instagram.com/ana" },
    });
    expect(tabelas.conversations![0]).toMatchObject({ channel: "instagram", provider_conversation_id: PESSOA });
    expect(tabelas.messages![0]).toMatchObject({ direction: "inbound", body: "Comentou na sua publicação: quero" });
    expect(efeitos[0]).toMatchObject({ canal: "instagram", semDespacho: true });
    expect(inicios()).toHaveLength(1);
    expect(inicios()[0]!.args.p_payload).toMatchObject({ flow_id: "fluxo", pela_rede: "i", variaveis: { comentario: "quero" } });
    expect(chamadas.find((c) => c.url.endsWith("/c1/replies"))?.corpo).toEqual({ message: "Olha o direct, @ana!" });
  });

  it("reentrega e segundo comentário na MESMA publicação não repetem nada", async () => {
    await receber(comentario("c1"));
    expect(await receber(comentario("c1"))).toEqual(["comentario_repetido"]);
    expect(await receber(comentario("c2"))).toEqual(["comentario_repetido"]);
    expect(inicios()).toHaveLength(1);
  });

  it("comentário que não aciona fluxo não entra no atendimento", async () => {
    expect(await receber(comentario("c1", "que lindo"))).toEqual(["comentario_sem_fluxo"]);
    expect(tabelas.messages).toHaveLength(0);
    expect(chamadas).toHaveLength(0);
  });

  it("falhou no meio: a reserva volta, e a reentrega da Meta completa", async () => {
    const rpc = bancoDoTeste.atual!.rpc;
    bancoDoTeste.atual!.rpc = (async (n: string, a: Linha) =>
      a.p_event_type === "chatbot.inicio_requested" ? { data: null, error: { message: "caiu" } } : (rpc as never as (n: string, a: Linha) => unknown)(n, a)) as never;
    await expect(receber(comentario("c1"))).rejects.toThrow("rede_fluxo_nao_iniciado");
    expect(tabelas.rede_comentarios).toHaveLength(0);
    bancoDoTeste.atual!.rpc = rpc;
    expect(await receber(comentario("c1"))).toEqual(["comentario_iniciou_fluxo"]);
    expect(tabelas.messages).toHaveLength(1);
  });
});

describe("a única mensagem para quem comentou", () => {
  it("a 1ª vai pelo comentário; a 2ª é barrada; depois da resposta, vai pela pessoa", async () => {
    await receber(comentario("c1"));
    await enviar("Toque no botão");
    const envio = () => chamadas.filter((c) => c.url.endsWith("/me/messages")).at(-1)!.corpo;
    expect(envio()).toMatchObject({ recipient: { comment_id: "c1" }, message: { text: "Toque no botão" } });
    await expect(enviar("de novo")).rejects.toThrow(/uma mensagem só/);
    await receber(direto("m1", "Quero o link"));
    await enviar("Aqui está");
    expect(envio()).toMatchObject({ recipient: { id: PESSOA } });
  });

  it("a Meta recusou: a vez volta; rede caída NÃO devolve (pode ter chegado)", async () => {
    await receber(comentario("c1"));
    recusar = { url: "/me/messages", status: 400, code: 100 };
    await expect(enviar("oi")).rejects.toThrow();
    expect(tabelas.rede_comentarios![0]!.direto_enviado_em).toBeNull();
    recusar = null;
    vi.stubGlobal("fetch", async () => { throw new TypeError("caiu"); });
    await expect(enviar("oi")).rejects.toThrow();
    expect(tabelas.rede_comentarios![0]!.direto_enviado_em).not.toBeNull();
  });

  it("acesso revogado diz o que fazer, sem vazar o token", async () => {
    await receber(direto("m1", "oi"));
    recusar = { url: "/me/messages", status: 401, code: 190 };
    const erro = await enviar("oi").catch((e: Error) => e);
    expect(String(erro)).toContain("Reconecte em Conexões");
    expect(String(erro)).not.toContain("TOKEN");
  });
});

describe("eco do que a conta mandou", () => {
  it("o nosso envio não volta em dobro; o do celular entra como saída", async () => {
    await receber(direto("m1", "oi"));
    tabelas.messages!.push({ id: "nossa", organization_id: ORG, conversation_id: "conv", direction: "outbound", sent_via: "crm", type: "text", body: "Aqui  está o link", external_id: null, created_at: new Date().toISOString(), metadata: {} });
    expect(await receber(direto("m2", "Aqui está o link", true))).toEqual(["eco"]);
    expect(tabelas.messages).toHaveLength(2);
    await receber(direto("m3", "respondi pelo celular", true));
    expect(tabelas.messages!.at(-1)).toMatchObject({ direction: "outbound", sent_via: "external_device" });
  });
});

describe("escolhas para quem comentou", () => {
  const perguntar = () =>
    instagramAdapter.send({
      organizationId: ORG, sessionRef: CONTA, to: "x", kind: "text", body: "Toque no botão\n1. Quero", providerConversationId: PESSOA,
      escolhas: { pergunta: "Toque no botão", opcoes: ["Quero receber"] },
    });

  it("o botão vai DENTRO da mensagem (resposta rápida não aparece nas solicitações)", async () => {
    await receber(comentario("c1"));
    await perguntar();
    expect(chamadas.at(-1)?.corpo).toMatchObject({
      recipient: { comment_id: "c1" },
      message: { attachment: { payload: { template_type: "button", text: "Toque no botão", buttons: [{ type: "postback", title: "Quero receber", payload: "opcao-1" }] } } },
    });
  });

  it("a Meta recusou o modelo: sai a resposta rápida, na mesma vez do comentário", async () => {
    await receber(comentario("c1"));
    const antes = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) =>
      String(init?.body ?? "").includes('"template"')
        ? Response.json({ error: { message: "recusado", code: 100 } }, { status: 400 })
        : antes(url, init));
    await perguntar();
    expect(chamadas.at(-1)?.corpo).toMatchObject({ recipient: { comment_id: "c1" }, message: { quick_replies: [{ title: "Quero receber" }] } });
    expect(tabelas.rede_comentarios![0]!.direto_enviado_em).not.toBeNull();
  });
});

describe("resposta curta pelo celular", () => {
  it("um \"ok\" digitado não é confundido com pedaço da nossa mensagem", async () => {
    await receber(direto("m1", "oi"));
    tabelas.messages!.push({ id: "nossa", organization_id: ORG, conversation_id: "conv", direction: "outbound", sent_via: "crm", type: "text", body: "Está tudo ok por aqui, pode pedir", external_id: null, created_at: new Date().toISOString(), metadata: {} });
    expect(await receber(direto("m2", "ok", true))).not.toEqual(["eco"]);
    expect(tabelas.messages!.at(-1)).toMatchObject({ body: "ok", sent_via: "external_device" });
  });
});

describe("botão de link", () => {
  it("vira botão de verdade no direct, também na mensagem única de quem comentou", async () => {
    await receber(comentario("c-botao"));
    await enviar("Aqui está!\n\nAbrir: https://loja.com/x");
    expect(chamadas.at(-1)?.corpo).toMatchObject({
      recipient: { comment_id: "c-botao" },
      message: { attachment: { type: "template", payload: { template_type: "button", text: "Aqui está!", buttons: [{ type: "web_url", url: "https://loja.com/x", title: "Abrir" }] } } },
    });
  });
});
