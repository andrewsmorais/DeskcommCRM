/**
 * Conectar e desligar a conta de uma rede.
 *
 * A ordem é a mesma nas três: conferir o acesso, ligar o recebimento e só então dizer
 * "conectada". Conta que aparece ligada e não recebe é o pior desfecho.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { env } from "@/lib/env";

import { appDaRede, tokenDeVerificacao, type AppDaRede } from "./apps";
import { DADOS_DA_REDE, ehRedeDireta, type RedeDireta } from "./catalogo";
import { acessoDaConta, ErroDaRede, guardarConta, ligadaEmOutraEmpresa, nomeDaConta, type Acesso } from "./conta";
import {
  assinarEventosDaPagina,
  desligarEventosDaPagina,
  EVENTOS_DO_FACEBOOK,
  ligarBotaoComecar,
  paginasAutorizadas,
} from "./facebook-api";
import { FalhaDaRede } from "./http";
import {
  assinarEventosDoInstagram,
  desligarEventosDoInstagram,
  EVENTOS_DO_UNIFICADO,
  linkDeAutorizacaoDoInstagram,
  minhaContaDoInstagram,
  paginaDaConta,
  PERMISSOES_DO_INSTAGRAM,
  trocarCodigoDoInstagram,
  trocarCodigoUnificado,
} from "./instagram-api";
import { linkDoLoginDaMeta, registrarWebhookNaMeta } from "./login-da-meta";
import { FORMATO_DO_TOKEN, meuRobo, registrarWebhookDoTelegram, telegram } from "./telegram-api";
import {
  linkDeAutorizacaoDoTikTok,
  minhaContaDoTikTok,
  registrarWebhookDoTikTok,
  trocarCodigoDoTikTok,
} from "./tiktok-api";

export type RedePorAutorizacao = "instagram" | "facebook" | "tiktok";
export const ehRedePorAutorizacao = (v: string): v is RedePorAutorizacao =>
  v === "instagram" || v === "facebook" || v === "tiktok";

/** O endereço público da instalação. As redes só aceitam https. */
export function enderecoPublico(): string {
  const url = new URL(env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");
  if (url.protocol !== "https:" || url.hostname === "placeholder.invalid")
    throw new ErroDaRede("O endereço público da instalação (com https) ainda não foi configurado.");
  return url.origin;
}
export const caminhoDaVolta = (rede: RedePorAutorizacao) => `/api/v1/channels/redes/${rede}/callback`;
export const enderecoDaVolta = (rede: RedePorAutorizacao) => `${enderecoPublico()}${caminhoDaVolta(rede)}`;
export const enderecoDoWebhook = (rede: RedePorAutorizacao) => `${enderecoPublico()}/api/v1/webhooks/${rede}`;

export async function linkParaAutorizar(rede: RedePorAutorizacao, estado: string): Promise<string> {
  const app = await appDaRede(rede);
  if (!app)
    throw new ErroDaRede(`O ${DADOS_DA_REDE[rede].nome} ainda não foi liberado nesta plataforma. Fale com o suporte.`);
  const volta = enderecoDaVolta(rede);
  if (rede === "facebook") return linkDoLoginDaMeta(app, volta, estado);
  return rede === "instagram"
    ? linkDeAutorizacaoDoInstagram(app, volta, estado)
    : linkDeAutorizacaoDoTikTok(app, volta, estado);
}

interface Quem {
  organizationId: string;
  userId: string;
  requestId: string;
}

export interface Conectada {
  id: string;
  /** O Instagram tem de vir com a Página dele, se tiver uma: sem ela os directs não chegam. */
  semPagina: boolean;
}

export async function conectarPorAutorizacao(
  admin: SupabaseClient,
  rede: RedePorAutorizacao,
  codigo: string,
  quem: Quem,
): Promise<Conectada> {
  const app = await appDaRede(rede);
  if (!app) throw new ErroDaRede("rede_nao_configurada");
  if (rede === "facebook") return conectarPaginas(admin, app, codigo, quem);
  if (rede === "instagram" && app.configuracaoId) return conectarUnificado(admin, app, codigo, quem);
  let contaId: string;
  let acesso: Acesso;
  let perfil: { usuario: string | null; nome: string | null };
  if (rede === "instagram") {
    const troca = await trocarCodigoDoInstagram(app, codigo, enderecoDaVolta(rede));
    // A pessoa pode desmarcar permissões na tela da Meta. Sem mensagens não há canal.
    if (troca.permissoes.length > 0 && PERMISSOES_DO_INSTAGRAM.some((p) => !troca.permissoes.includes(p)))
      throw new ErroDaRede("permissao_incompleta");
    acesso = troca.acesso;
    const conta = await minhaContaDoInstagram(acesso.token);
    contaId = conta.contaId;
    perfil = conta;
  } else {
    const troca = await trocarCodigoDoTikTok(app, codigo, enderecoDaVolta(rede));
    ({ acesso, contaId } = troca);
    perfil = await minhaContaDoTikTok(acesso.token, contaId);
  }
  // Antes de assinar os eventos: a conta de outra empresa não pode ser tocada.
  if (await ligadaEmOutraEmpresa(admin, rede, contaId, quem.organizationId))
    throw new ErroDaRede("conta_de_outra_empresa", 409);
  if (rede === "instagram") await assinarEventosDoInstagram(acesso.token, contaId);
  else await registrarWebhookDoTikTok(app, enderecoDoWebhook(rede));
  const id = await guardarConta(admin, {
    ...quem,
    rede,
    contaId,
    acesso,
    usuario: perfil.usuario,
    nome: nomeDaConta(rede, perfil.usuario, perfil.nome),
  });
  return { id, semPagina: false };
}

/**
 * Login unificado: a pessoa marca, na tela da Meta, uma ou mais contas. Todas as marcadas
 * são ligadas; a que já é de outra empresa fica de fora.
 */
async function conectarUnificado(
  admin: SupabaseClient,
  app: AppDaRede,
  codigo: string,
  quem: Quem,
): Promise<Conectada> {
  const { acesso, contas } = await trocarCodigoUnificado(app, codigo, enderecoDaVolta("instagram"));
  if (contas.length === 0) throw new ErroDaRede("nenhuma_conta");
  const minhas = await soAsLivres(admin, "instagram", contas, quem.organizationId);
  await registrarWebhookNaMeta("instagram", app, {
    url: enderecoDoWebhook("instagram"),
    verificacao: tokenDeVerificacao(),
    eventos: EVENTOS_DO_UNIFICADO,
  });
  let id = "";
  let semPagina = false;
  for (const c of minhas) {
    await comPermissao(() => assinarEventosDoInstagram(acesso.token, c.contaId));
    if (!(await paginaDaConta(acesso.token, c.contaId))) semPagina = true;
    id = await guardarConta(admin, {
      ...quem,
      rede: "instagram",
      contaId: c.contaId,
      acesso,
      usuario: c.usuario,
      nome: nomeDaConta("instagram", c.usuario, c.nome),
    });
  }
  return { id, semPagina };
}

/** Tira as contas que já são de outra empresa; se não sobra nenhuma, diz por quê. */
async function soAsLivres<T extends { contaId: string }>(
  admin: SupabaseClient,
  rede: "instagram" | "facebook",
  contas: T[],
  organizationId: string,
): Promise<T[]> {
  const livres: T[] = [];
  for (const c of contas)
    if (!(await ligadaEmOutraEmpresa(admin, rede, c.contaId, organizationId))) livres.push(c);
  if (livres.length === 0) throw new ErroDaRede("conta_de_outra_empresa", 409);
  return livres;
}

/** 10 e 200 são "falta permissão" na Meta: a configuração do app não tem todas as marcadas. */
async function comPermissao(fazer: () => Promise<void>): Promise<void> {
  try {
    await fazer();
  } catch (err) {
    if (err instanceof FalhaDaRede && (err.codigo === 10 || err.codigo === 200))
      throw new ErroDaRede("permissao_incompleta");
    throw err;
  }
}

/** Messenger: cada Página marcada na tela da Meta vira uma conexão, com o acesso dela. */
async function conectarPaginas(
  admin: SupabaseClient,
  app: AppDaRede,
  codigo: string,
  quem: Quem,
): Promise<Conectada> {
  const paginas = await paginasAutorizadas(app, codigo, enderecoDaVolta("facebook"));
  if (paginas.length === 0) throw new ErroDaRede("nenhuma_pagina");
  const minhas = await soAsLivres(admin, "facebook", paginas, quem.organizationId);
  await registrarWebhookNaMeta("facebook", app, {
    url: enderecoDoWebhook("facebook"),
    verificacao: tokenDeVerificacao(),
    eventos: EVENTOS_DO_FACEBOOK,
  });
  let id = "";
  for (const p of minhas) {
    await comPermissao(() => assinarEventosDaPagina(p.token, p.contaId));
    // Só melhora o link m.me: sem ele a conversa funciona igual.
    await ligarBotaoComecar(p.token, p.contaId).catch(() => {});
    id = await guardarConta(admin, {
      ...quem,
      rede: "facebook",
      contaId: p.contaId,
      acesso: { token: p.token, expiraEm: null },
      usuario: p.usuario,
      nome: nomeDaConta("facebook", null, p.nome),
    });
  }
  return { id, semPagina: false };
}

export async function conectarTelegram(admin: SupabaseClient, token: string, quem: Quem): Promise<string> {
  const limpo = token.trim();
  if (!FORMATO_DO_TOKEN.test(limpo))
    throw new ErroDaRede("Isto não parece um token de robô. Copie de novo o código que o @BotFather mandou.");
  let robo: Awaited<ReturnType<typeof meuRobo>>;
  try {
    robo = await meuRobo(limpo);
  } catch (err) {
    if (err instanceof FalhaDaRede && err.acessoPerdido)
      throw new ErroDaRede("O Telegram recusou este token. Copie de novo o código que o @BotFather mandou.");
    throw new ErroDaRede("Não foi possível falar com o Telegram agora. Tente de novo.", 502);
  }
  if (await ligadaEmOutraEmpresa(admin, "telegram", robo.contaId, quem.organizationId))
    throw new ErroDaRede("Este robô já está conectado em outra empresa. Desconecte lá ou crie outro no @BotFather.", 409);

  const segredo = randomBytes(32).toString("hex");
  const caminho = randomBytes(24).toString("hex");
  try {
    await registrarWebhookDoTelegram(limpo, `${enderecoPublico()}/api/v1/webhooks/channel/${caminho}`, segredo);
  } catch (err) {
    if (err instanceof ErroDaRede) throw err;
    throw new ErroDaRede("O Telegram não aceitou o endereço desta instalação. Tente de novo.", 502);
  }
  return guardarConta(admin, {
    ...quem,
    rede: "telegram",
    contaId: robo.contaId,
    acesso: { token: limpo },
    usuario: robo.usuario,
    nome: nomeDaConta("telegram", robo.usuario, robo.nome),
    webhook: { segredo, caminho },
  });
}

/**
 * Para de receber, antes de a conexão ser excluída. Best-effort: a exclusão que a
 * pessoa pediu não pode depender de a rede responder.
 */
export async function desligarDaRede(
  admin: SupabaseClient,
  c: { organizationId: string; sessionId: string; provider: string | null },
): Promise<Record<string, unknown>> {
  if (!ehRedeDireta(c.provider)) return {};
  const rede: RedeDireta = c.provider;
  try {
    const { data } = await admin
      .from("channel_sessions")
      .select("rede_conta_id")
      .eq("organization_id", c.organizationId)
      .eq("id", c.sessionId)
      .maybeSingle();
    const contaId = (data as { rede_conta_id: string | null } | null)?.rede_conta_id;
    const acesso = contaId ? await acessoDaConta(admin, { organizationId: c.organizationId, rede, contaId }) : null;
    if (acesso && rede === "instagram") await desligarEventosDoInstagram(acesso.token, contaId!);
    if (acesso && rede === "facebook") await desligarEventosDaPagina(acesso.token, contaId!);
    if (acesso && rede === "telegram") await telegram(acesso.token, "deleteWebhook");
    // No TikTok o recebimento é do app inteiro: desligar aqui calaria as outras empresas.
  } catch (err) {
    logger.warn("[redes] a rede não confirmou o desligamento", {
      rede,
      channel_session_id: c.sessionId,
      motivo: err instanceof Error ? err.message.slice(0, 160) : "desconhecido",
    });
  }
  return { rede_token_encrypted: null, rede_renovacao_encrypted: null, rede_token_expira_em: null };
}
