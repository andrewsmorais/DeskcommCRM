/**
 * O ARQUIVO DA CAMPANHA — foto, vídeo ou áudio que vai junto da mensagem.
 *
 * Pedido do dono (09/12): a campanha em massa mandava só texto. Agora ela pode
 * levar UM arquivo, igual para todos os destinatários.
 *
 * ── Como sai ────────────────────────────────────────────────────────────────
 *
 * · Foto e vídeo: o texto da campanha vira a LEGENDA do arquivo (uma bolha só).
 *   Por isso o texto tem de caber no teto de legenda do WhatsApp (1024).
 * · Áudio: o WhatsApp não aceita legenda em nota de voz. Sai o texto primeiro
 *   (se houver) e, logo depois, o áudio — duas bolhas.
 *
 * ── Por que URL assinada, e não `media_storage_path` ────────────────────────
 *
 * O mesmo motivo da mídia da prospecção (`lib/prospecting/midia-da-abordagem.ts`):
 * o handler de envio só aceita `media_storage_path` sob `{org}/{conversa}/`, e o
 * arquivo da campanha é um só para todas as conversas. Copiar para cada conversa
 * gastaria a cota de Storage do cliente por destinatário. Assina-se a URL com a
 * service role e manda-se por `media_url`; a guarda anti-SSRF reconhece a URL
 * assinada do próprio Storage como entrega legítima.
 *
 * ── O tipo vem dos BYTES ────────────────────────────────────────────────────
 *
 * O `content-type` é do navegador; o arquivo vai para o WhatsApp de outra pessoa.
 * A lista de aceitos é fechada: "não reconheci" é recusa, nunca palpite.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { farejarTipo as farejarImagem } from "@/lib/branding/logo-arquivo";
import {
  BUCKET_DAS_MIDIAS,
  TAMANHO_MAXIMO_DA_MIDIA,
  TAMANHO_MAXIMO_DO_AUDIO,
  farejarTipoDeMidia,
} from "@/lib/templates/midias";

export const BUCKET_DA_MIDIA = BUCKET_DAS_MIDIAS;

/** 16 MB: o teto de vídeo do WhatsApp (o mesmo da mídia da prospecção). */
export const TAMANHO_MAXIMO_DO_VIDEO = 16 * 1024 * 1024;

/** O teto de legenda de foto e vídeo no WhatsApp. */
export const TETO_DA_LEGENDA = 1024;

/** A URL assinada vale um dia: a rodada assina a cada envio, então sobra folga. */
export const VALIDADE_DA_URL_S = 60 * 60 * 24;

export type TipoDaMidiaDaCampanha = "image" | "video" | "audio";

/** O que a coluna `campaigns.midia` guarda (migration 0582). */
export interface MidiaDaCampanha {
  tipo: TipoDaMidiaDaCampanha;
  storage_path: string;
  media_mime: string;
  media_size_bytes: number;
  /** Nome original do arquivo, só para a tela mostrar o que foi escolhido. */
  nome?: string | null;
}

const EXTENSAO: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/3gpp": "3gp",
  "video/quicktime": "mov",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/aac": "aac",
  "audio/amr": "amr",
  "audio/wav": "wav",
  "audio/mp4": "m4a",
};

function texto(bytes: Uint8Array, de: number, ate: number): string {
  let s = "";
  for (let i = de; i < Math.min(ate, bytes.length); i++) s += String.fromCharCode(bytes[i]!);
  return s;
}

/**
 * MP4, 3GP, MOV e M4A começam pela caixa `ftyp` no byte 4; a MARCA (bytes 8–11)
 * diz qual deles é. Marca desconhecida é recusa.
 */
function farejarFtyp(bytes: Uint8Array): string | null {
  if (texto(bytes, 4, 8) !== "ftyp") return null;
  const marca = texto(bytes, 8, 12);
  if (marca === "M4A " || marca === "M4B ") return "audio/mp4";
  if (marca === "qt  ") return "video/quicktime";
  if (marca.startsWith("3g")) return "video/3gpp";
  if (["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "MSNV", "dash"].includes(marca)) {
    return "video/mp4";
  }
  return null;
}

/** WEBP: `RIFF....WEBP`. */
function ehWebp(bytes: Uint8Array): boolean {
  return texto(bytes, 0, 4) === "RIFF" && texto(bytes, 8, 12) === "WEBP";
}

/** O mime REAL do arquivo, pelos bytes. `null` = não é nenhum dos aceitos. */
export function farejarMidiaDaCampanha(bytes: Uint8Array): string | null {
  const imagem = farejarImagem(bytes);
  if (imagem) return imagem;
  if (ehWebp(bytes)) return "image/webp";
  const ftyp = farejarFtyp(bytes);
  if (ftyp) return ftyp;
  const outra = farejarTipoDeMidia(bytes);
  if (outra && outra.startsWith("audio/")) return outra;
  return null;
}

export function tipoDoMime(mime: string): TipoDaMidiaDaCampanha | null {
  if (!EXTENSAO[mime]) return null;
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return null;
}

export function extensaoDoMime(mime: string): string {
  return EXTENSAO[mime] ?? "bin";
}

export function tetoDoTipo(tipo: TipoDaMidiaDaCampanha): number {
  if (tipo === "image") return TAMANHO_MAXIMO_DA_MIDIA;
  if (tipo === "video") return TAMANHO_MAXIMO_DO_VIDEO;
  return TAMANHO_MAXIMO_DO_AUDIO;
}

/** O maior teto: é o que a rota aceita ler antes de saber o tipo. */
export const MAIOR_TETO = Math.max(TAMANHO_MAXIMO_DA_MIDIA, TAMANHO_MAXIMO_DO_VIDEO, TAMANHO_MAXIMO_DO_AUDIO);

export function prefixoDaCampanha(orgId: string, campanhaId: string): string {
  return `${orgId}/campanhas/${campanhaId}/`;
}

/** O caminho é DESTA campanha e tem a forma exata que a rota gera? */
export function midiaPertenceACampanha(caminho: string, orgId: string, campanhaId: string): boolean {
  const prefixo = prefixoDaCampanha(orgId, campanhaId);
  if (!caminho.startsWith(prefixo)) return false;
  const resto = caminho.slice(prefixo.length);
  return /^[0-9a-f-]{36}\.[a-z0-9]{2,4}$/.test(resto);
}

/** Lê o que veio do banco; qualquer coisa fora do contrato vira `null`. */
export function lerMidia(bruta: unknown): MidiaDaCampanha | null {
  if (!bruta || typeof bruta !== "object") return null;
  const m = bruta as Record<string, unknown>;
  const tipo = m.tipo;
  if (tipo !== "image" && tipo !== "video" && tipo !== "audio") return null;
  if (typeof m.storage_path !== "string" || typeof m.media_mime !== "string") return null;
  return {
    tipo,
    storage_path: m.storage_path,
    media_mime: m.media_mime,
    media_size_bytes: Number(m.media_size_bytes ?? 0),
    nome: typeof m.nome === "string" ? m.nome : null,
  };
}

/** O texto cabe como legenda? Só foto e vídeo levam legenda. */
export function problemaDaLegenda(midia: MidiaDaCampanha | null, corpo: string | null): string | null {
  if (!midia || midia.tipo === "audio") return null;
  if ((corpo ?? "").length > TETO_DA_LEGENDA) {
    return "Com foto ou vídeo, o texto vira a legenda e precisa ter até 1024 caracteres.";
  }
  return null;
}

/** As bolhas que um destinatário recebe, em ordem. Puro, para o teste ler. */
export type Bolha =
  | { tipo: "text"; corpo: string }
  | { tipo: TipoDaMidiaDaCampanha; legenda: string | null };

export function planoDeEnvio(midia: MidiaDaCampanha | null, corpo: string): Bolha[] {
  if (!midia) return [{ tipo: "text", corpo }];
  if (midia.tipo === "audio") {
    return corpo.trim() ? [{ tipo: "text", corpo }, { tipo: "audio", legenda: null }] : [{ tipo: "audio", legenda: null }];
  }
  return [{ tipo: midia.tipo, legenda: corpo.trim() ? corpo : null }];
}

export async function assinarMidia(
  admin: SupabaseClient,
  midia: MidiaDaCampanha,
): Promise<string | null> {
  const { data, error } = await admin.storage
    .from(BUCKET_DA_MIDIA)
    .createSignedUrl(midia.storage_path, VALIDADE_DA_URL_S);
  const url = data?.signedUrl?.trim();
  return error || !url ? null : url;
}
