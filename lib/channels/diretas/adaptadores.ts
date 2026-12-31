/**
 * O envio nas três redes. Quem endereça é a conversa (`providerConversationId`), nunca
 * um telefone: nenhuma delas informa o número de quem escreve.
 */
import { createAdminClient } from "@/lib/supabase/admin";

import type { Escolhas } from "../escolhas";
import type { ChannelAdapter, ChannelTenantScope, OutboundEnvelope } from "../types";
import { DADOS_DA_REDE, idDaMensagem, partirTexto, separarBotao, type RedeDireta } from "./catalogo";
import { acessoDaConta } from "./conta";
import { destinoNaMeta } from "./direto";
import { enviarNoMessenger, minhaPagina } from "./facebook-api";
import { FalhaDaRede } from "./http";
import { enviarNoInstagram, minhaContaDoInstagram } from "./instagram-api";
import { MIDIA_DO_TELEGRAM, MIDIA_DO_TIKTOK } from "./leitura";
import { baixar } from "./midia";
import { enderecoDoArquivo, meuRobo, telegram } from "./telegram-api";
import {
  enderecoDaImagemDoTikTok,
  enviarNoTikTok,
  minhaContaDoTikTok,
  subirImagemNoTikTok,
} from "./tiktok-api";

async function abrir(rede: RedeDireta, e: ChannelTenantScope & { sessionRef: string }) {
  const admin = createAdminClient();
  const acesso = await acessoDaConta(admin, {
    organizationId: e.organizationId,
    rede,
    contaId: e.sessionRef,
  });
  if (!acesso)
    throw new Error(`Reconecte o ${DADOS_DA_REDE[rede].nome} em Conexões › Redes sociais.`);
  return { admin, ...acesso };
}

function conversa(rede: RedeDireta, e: OutboundEnvelope): string {
  if (e.providerConversationId) return e.providerConversationId;
  throw new Error(`Aguarde a pessoa escrever primeiro: o ${DADOS_DA_REDE[rede].nome} não deixa começar a conversa.`);
}

/** Erro da plataforma em português, quando dá para dizer o que fazer. */
function explicar(rede: RedeDireta, err: unknown): Error {
  if (!(err instanceof FalhaDaRede)) return err instanceof Error ? err : new Error("falha desconhecida");
  const nome = DADOS_DA_REDE[rede].nome;
  if (err.acessoPerdido)
    return new Error(`O acesso ao ${nome} caiu. Reconecte em Conexões › Redes sociais. (${err.codigo})`);
  if (rede === "telegram" && err.codigo === 403)
    return new Error("A pessoa bloqueou o robô no Telegram: não dá para mandar mensagem a ela.");
  if (rede === "instagram" && err.codigo === 200)
    return new Error(
      "O Instagram desta conta não deixa outros sistemas mandarem mensagem. No aplicativo do Instagram, ligue “Permitir acesso às mensagens” em Configurações › Mensagens e respostas a stories › Controles de mensagens.",
    );
  if ((rede === "instagram" || rede === "facebook") && err.codigo === 10)
    return new Error(`Passaram 24 horas desde a última mensagem da pessoa: o ${nome} não deixa mandar agora.`);
  return new Error(err.message);
}

function base(rede: RedeDireta, sonda: (token: string, conta: string) => Promise<unknown>) {
  return {
    provider: rede,
    resolveRecipient: (input: { isGroup: boolean }) => (input.isGroup ? null : "conversa-da-rede"),
    // O acesso mora na conta; quem descobre que falta é o `send`, que lança.
    isConfigured: () => true,
    codes: {
      notConfigured: `${rede}_not_configured`,
      sendFailed: `${rede}_error`,
      unknownError: `${rede}_unknown`,
    },
    async checkHealth(input: ChannelTenantScope & { sessionRef: string }) {
      let acesso: Awaited<ReturnType<typeof acessoDaConta>>;
      try {
        acesso = await acessoDaConta(createAdminClient(), {
          organizationId: input.organizationId,
          rede,
          contaId: input.sessionRef,
        });
      } catch (err) {
        return err instanceof FalhaDaRede && err.acessoPerdido
          ? { reachable: true, status: "FAILED" as const, detail: "acesso_vencido" }
          : { reachable: false, status: null, detail: "credencial_ilegivel" };
      }
      if (!acesso) return { reachable: true, status: "FAILED" as const, detail: "sem_acesso" };
      try {
        await sonda(acesso.token, input.sessionRef);
        return { reachable: true, status: "WORKING" as const, detail: null };
      } catch (err) {
        return err instanceof FalhaDaRede && err.acessoPerdido
          ? { reachable: true, status: "FAILED" as const, detail: `acesso_recusado_${err.codigo}` }
          : { reachable: false, status: null, detail: "plataforma_indisponivel" };
      }
    },
  };
}

// ─── Instagram ──────────────────────────────────────────────────────────────

/** Respostas rápidas: até 13, com 20 letras cada. Passou disso, vale a lista numerada. */
function respostasRapidas(rede: "instagram" | "facebook", e: Escolhas | null | undefined): Record<string, unknown> | null {
  if (!e || e.opcoes.length > 13 || e.opcoes.some((o) => o.trim().length > 20)) return null;
  const text = e.pergunta.trim() || "Escolha uma opção:";
  if (partirTexto(rede, text).length > 1) return null;
  return {
    text,
    quick_replies: e.opcoes.map((o, i) => ({
      content_type: "text",
      title: o.trim(),
      payload: `opcao-${i + 1}`,
    })),
  };
}

/**
 * Quem só COMENTOU recebe nas "solicitações de mensagem", onde a resposta rápida costuma não
 * aparecer: as escolhas vão como botões DENTRO da mensagem. O toque volta como `postback`.
 * Modelo de botão: até 3 botões e 640 letras.
 */
function botoesNaMensagem(e: OutboundEnvelope): Record<string, unknown> | null {
  const esc = e.kind === "text" ? e.escolhas : null;
  if (!esc || esc.opcoes.length > 3 || esc.opcoes.some((o) => o.trim().length > 20)) return null;
  const text = esc.pergunta.trim() || "Escolha uma opção:";
  if (text.length > 640) return null;
  return {
    attachment: {
      type: "template",
      payload: {
        template_type: "button",
        text,
        buttons: esc.opcoes.map((o, i) => ({ type: "postback", title: o.trim(), payload: `opcao-${i + 1}` })),
      },
    },
  };
}

/** Texto com botão que abre um link (Instagram e Messenger: até 640 letras no texto). */
function textosDaMeta(rede: "instagram" | "facebook", t: string | null | undefined): Record<string, unknown>[] {
  const b = separarBotao(t ?? "");
  if (b && b.texto.length <= 640)
    return [
      {
        attachment: {
          type: "template",
          payload: {
            template_type: "button",
            text: b.texto,
            buttons: [{ type: "web_url", url: b.url, title: b.rotulo }],
          },
        },
      },
    ];
  return partirTexto(rede, t ?? "").map((text) => ({ text }));
}

const AUDIO_DO_INSTAGRAM = /^audio\/(aac|mp4|m4a|x-m4a|wav|x-wav|mpeg)/;

function mensagensDoInstagram(e: OutboundEnvelope): Record<string, unknown>[] {
  const textos = (t: string | null | undefined) => textosDaMeta("instagram", t);
  if (e.kind === "text") {
    const rapidas = respostasRapidas("instagram", e.escolhas);
    return rapidas ? [rapidas] : textos(e.body);
  }
  if (!e.media) throw new Error("Este tipo de mensagem não existe no Instagram.");
  if (e.kind === "audio" && !AUDIO_DO_INSTAGRAM.test(e.media.mime))
    throw new Error("O Instagram não aceita este formato de áudio. Mande em m4a, mp4 ou wav, ou escreva.");
  if (e.kind === "document" && e.media.mime !== "application/pdf")
    throw new Error("No Instagram só dá para mandar arquivo em PDF.");
  const tipo = { image: "image", video: "video", audio: "audio", document: "file" }[e.kind as string];
  if (!tipo) throw new Error("Este tipo de mensagem não existe no Instagram.");
  // A legenda não existe lá: vai como mensagem separada, depois do arquivo.
  return [{ attachment: { type: tipo, payload: { url: e.media.url } } }, ...textos(e.media.caption)];
}

/** No Messenger cabe qualquer arquivo; a legenda também vai separada. */
function mensagensDoMessenger(e: OutboundEnvelope): Record<string, unknown>[] {
  const textos = (t: string | null | undefined) => textosDaMeta("facebook", t);
  if (e.kind === "text") {
    const rapidas = respostasRapidas("facebook", e.escolhas);
    return rapidas ? [rapidas] : textos(e.body);
  }
  const tipo = { image: "image", video: "video", audio: "audio", document: "file" }[e.kind as string];
  if (!tipo || !e.media) throw new Error("Este tipo de mensagem não existe no Messenger.");
  return [{ attachment: { type: tipo, payload: { url: e.media.url } } }, ...textos(e.media.caption)];
}

/** O envio na Meta: mesma janela de 24 horas e mesma mensagem única para quem só comentou. */
async function enviarPelaMeta(
  rede: "instagram" | "facebook",
  e: OutboundEnvelope,
  prontas: Record<string, unknown>[],
  enviar: typeof enviarNoInstagram,
): Promise<{ externalId: string }> {
    const pessoaId = conversa(rede, e);
    let mensagens = prontas;
    if (mensagens.length === 0) throw new Error("Mensagem vazia.");
    const { admin, token, sessionId } = await abrir(rede, e);
    await e.beforeSend?.();
    const { destino, devolver } = await destinoNaMeta(admin, {
      rede,
      organizationId: e.organizationId,
      sessionId,
      pessoaId,
    });
    if ("comment_id" in destino && mensagens.length > 1) {
      // Quem comentou recebe UMA mensagem: a parte que não coube ficaria pelo caminho.
      if (e.kind !== "text") mensagens = mensagens.slice(0, 1);
      else {
        await devolver();
        throw new Error("A primeira mensagem para quem comentou precisa caber em " + DADOS_DA_REDE[rede].limiteDoTexto + " letras.");
      }
    }
    let ultima = "";
    try {
      const botoes = "comment_id" in destino ? botoesNaMensagem(e) : null;
      if (botoes) {
        try {
          return { externalId: idDaMensagem(rede, e.sessionRef, await enviar(token, e.sessionRef, destino, botoes)) };
        } catch (err) {
          // Recusado (4xx) não foi entregue: vale a forma comum. Outra falha pode ter chegado.
          if (!(err instanceof FalhaDaRede) || err.http < 400 || err.http >= 500 || err.acessoPerdido) throw err;
        }
      }
      for (const m of mensagens) ultima = await enviar(token, e.sessionRef, destino, m);
    } catch (err) {
      // Só devolve a vez se a Meta RECUSOU; rede caída pode ter entregue.
      if (!ultima && err instanceof FalhaDaRede && err.http >= 400) await devolver();
      throw explicar(rede, err);
    }
    return { externalId: idDaMensagem(rede, e.sessionRef, ultima) };
}

export const messengerAdapter: ChannelAdapter = {
  ...base("facebook", minhaPagina),
  send: async (e) => enviarPelaMeta("facebook", e, mensagensDoMessenger(e), enviarNoMessenger),
  fetchInboundMedia: (input) => baixar(input.url, input.hintMime),
};

export const instagramAdapter: ChannelAdapter = {
  ...base("instagram", minhaContaDoInstagram),
  send: async (e) => enviarPelaMeta("instagram", e, mensagensDoInstagram(e), enviarNoInstagram),
  fetchInboundMedia: (input) => baixar(input.url, input.hintMime),
};

// ─── Telegram ───────────────────────────────────────────────────────────────

const ENVIO_DO_TELEGRAM: Partial<Record<string, [metodo: string, campo: string]>> = {
  image: ["sendPhoto", "photo"],
  video: ["sendVideo", "video"],
  audio: ["sendVoice", "voice"],
  document: ["sendDocument", "document"],
};

/** Botões no lugar do teclado: o toque volta como texto igual ao da opção. */
function tecladoDoTelegram(e: Escolhas | null | undefined) {
  if (!e) return null;
  return {
    keyboard: e.opcoes.map((o) => [{ text: o }]),
    one_time_keyboard: true,
    resize_keyboard: true,
  };
}

export const telegramAdapter: ChannelAdapter = {
  ...base("telegram", meuRobo),
  async send(e) {
    const chat_id = conversa("telegram", e);
    const { token } = await abrir("telegram", e);
    const citada = /:(\d+)$/.exec(e.replyToExternalId ?? "")?.[1];
    const comum = {
      chat_id,
      // A mensagem citada pode ter sido apagada: a resposta sai do mesmo jeito.
      ...(citada ? { reply_parameters: { message_id: Number(citada), allow_sending_without_reply: true } } : {}),
    };
    const envios: [string, Record<string, unknown>][] = [];
    const teclado = tecladoDoTelegram(e.escolhas);
    if (e.kind === "text") {
      const botao = teclado ? null : separarBotao(e.body ?? "");
      const marcacao = botao ? { inline_keyboard: [[{ text: botao.rotulo, url: botao.url }]] } : teclado;
      const partes = partirTexto("telegram", teclado ? (e.escolhas?.pergunta || e.body) ?? "" : (botao?.texto ?? e.body ?? ""));
      partes.forEach((text, i) =>
        envios.push([
          "sendMessage",
          { ...comum, text, ...(marcacao && i === partes.length - 1 ? { reply_markup: marcacao } : {}) },
        ]),
      );
    } else {
      const [metodo, campo] = ENVIO_DO_TELEGRAM[e.kind] ?? [];
      if (!metodo || !campo || !e.media) throw new Error("Este tipo de mensagem ainda não sai pelo Telegram.");
      const legenda = e.media.caption?.trim() ?? "";
      const cabe = legenda.length <= 1024;
      envios.push([metodo, { ...comum, [campo]: e.media.url, ...(legenda && cabe ? { caption: legenda } : {}) }]);
      if (legenda && !cabe) for (const text of partirTexto("telegram", legenda)) envios.push(["sendMessage", { chat_id, text }]);
    }
    if (envios.length === 0) throw new Error("Mensagem vazia.");
    await e.beforeSend?.();
    let ultima: number | undefined;
    try {
      for (const [metodo, corpo] of envios)
        ultima = (await telegram<{ message_id?: number }>(token, metodo, corpo)).message_id;
    } catch (err) {
      throw explicar("telegram", err);
    }
    if (typeof ultima !== "number") throw new Error("O Telegram aceitou o envio sem confirmar a mensagem.");
    return { externalId: idDaMensagem("telegram", e.sessionRef, `${chat_id}:${ultima}`) };
  },
  async fetchInboundMedia(input) {
    if (!input.url.startsWith(MIDIA_DO_TELEGRAM)) throw new Error("Mídia de outra origem.");
    const { token } = await abrir("telegram", input);
    const arquivo = decodeURIComponent(input.url.slice(MIDIA_DO_TELEGRAM.length));
    return baixar(await enderecoDoArquivo(token, arquivo), input.hintMime);
  },
};

// ─── TikTok ─────────────────────────────────────────────────────────────────

export const tiktokAdapter: ChannelAdapter = {
  ...base("tiktok", minhaContaDoTikTok),
  async send(e) {
    const conversaId = conversa("tiktok", e);
    if (e.kind !== "text" && e.kind !== "image")
      throw new Error("O TikTok só deixa mandar texto e imagem.");
    const { token } = await abrir("tiktok", e);
    let ultima = "";
    try {
      const imagem = e.kind === "image" && e.media ? await baixar(e.media.url, e.media.mime) : null;
      const partes = partirTexto("tiktok", (imagem ? e.media?.caption : e.body) ?? "");
      if (!imagem && partes.length === 0) throw new Error("Mensagem vazia.");
      await e.beforeSend?.();
      if (imagem) {
        const imagemId = await subirImagemNoTikTok(
          token,
          e.sessionRef,
          new Blob([new Uint8Array(imagem.buffer)], { type: imagem.mime }),
        );
        ultima = await enviarNoTikTok(token, e.sessionRef, conversaId, { imagemId });
      }
      for (const texto of partes) ultima = await enviarNoTikTok(token, e.sessionRef, conversaId, { texto });
    } catch (err) {
      throw explicar("tiktok", err);
    }
    return { externalId: idDaMensagem("tiktok", e.sessionRef, ultima) };
  },
  async fetchInboundMedia(input) {
    const [conversaId, mensagemId, midiaId] = input.url
      .slice(MIDIA_DO_TIKTOK.length)
      .split("/")
      .map(decodeURIComponent);
    if (!input.url.startsWith(MIDIA_DO_TIKTOK) || !conversaId || !mensagemId || !midiaId)
      throw new Error("Mídia de outra origem.");
    const { token } = await abrir("tiktok", input);
    return baixar(
      await enderecoDaImagemDoTikTok(token, { contaId: input.sessionRef, conversaId, mensagemId, midiaId }),
      input.hintMime,
    );
  },
};
