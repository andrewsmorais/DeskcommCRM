/**
 * A chave da porta SÓ DE LEITURA do painel do dono (migration 0590).
 *
 * Para quê: o assistente do dono (Hermes, no Telegram) consulta os mesmos
 * números e o mesmo histórico de cliente que o dono vê em /admin — e nada além
 * de LER. A porta é `/api/plataforma/mcp`, e só expõe ferramentas de leitura.
 *
 * Regras:
 *   · o texto da chave (`dskp_…`) aparece UMA vez, na criação; o banco guarda só
 *     o SHA-256 (anti-pattern 13 do CLAUDE.md);
 *   · a chave vale enquanto quem a criou CONTINUA dono da plataforma: tirar a
 *     pessoa de `platform_admins` desliga as chaves dela na hora, sem precisar
 *     lembrar de revogá-las;
 *   · chave revogada não volta (não há "desrevogar"; cria-se outra).
 *
 * Prefixo `dskp_` ("plataforma") e não `dsk_`: um `dsk_` é chave de UMA
 * organização (`api_tokens`, lib/mcp/auth.ts), e as duas nunca podem ser
 * confundidas — uma chave de organização não abre a porta da plataforma, nem o
 * contrário (o formato é conferido antes de qualquer consulta).
 */
import { createHash, randomBytes } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";

export const PREFIXO_DA_CHAVE = "dskp_";
const FORMATO = /^dskp_[A-Za-z0-9_-]{43}$/;

export function hashDaChave(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

/** Uma chave nova: `dskp_` + 32 bytes aleatórios em base64url (43 caracteres). */
export function gerarChave(): { texto: string; hash: string; prefixo: string } {
  const texto = `${PREFIXO_DA_CHAVE}${randomBytes(32).toString("base64url")}`;
  return { texto, hash: hashDaChave(texto), prefixo: texto.slice(0, 12) };
}

/** Lê `Authorization: Bearer dskp_…`. Qualquer outra coisa é `null` — nunca lança. */
export function chaveDoCabecalho(authorization: string | null): string | null {
  if (!authorization) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  const chave = m?.[1];
  return chave && FORMATO.test(chave) ? chave : null;
}

export interface ChaveValida {
  id: string;
  criadaPor: string;
}

export type RecusaDaChave = "sem_chave" | "chave_invalida" | "dono_removido" | "indisponivel";

/**
 * Confere a chave contra o banco: existe, não foi revogada, e quem a criou
 * ainda é dono da plataforma. Marca o último uso (sem esperar por ele).
 */
export async function validarChaveDeLeitura(
  authorization: string | null,
): Promise<{ ok: true; chave: ChaveValida } | { ok: false; motivo: RecusaDaChave }> {
  const texto = chaveDoCabecalho(authorization);
  if (!texto) return { ok: false, motivo: authorization ? "chave_invalida" : "sem_chave" };
  try {
    const admin = createAdminClient();
    const { data: linha, error } = await admin
      .from("platform_read_tokens" as never)
      .select("id, created_by")
      .eq("token_hash", hashDaChave(texto))
      .is("revoked_at", null)
      .maybeSingle();
    if (error) return { ok: false, motivo: "indisponivel" };
    const l = linha as { id: string; created_by: string } | null;
    if (!l) return { ok: false, motivo: "chave_invalida" };

    const { data: dono, error: erroDoDono } = await admin
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", l.created_by)
      .is("revoked_at", null)
      // Só dono com escopo `full` emite a chave (`criarChaveDeLeitura`), e só ele a
      // mantém viva: rebaixado a `support_readonly`, a chave para na hora
      // (auditoria de 15/12/2026) — antes ela seguia lendo todas as empresas.
      .eq("scope", "full")
      .maybeSingle();
    if (erroDoDono) return { ok: false, motivo: "indisponivel" };
    if (!dono) return { ok: false, motivo: "dono_removido" };

    void admin
      .from("platform_read_tokens" as never)
      .update({ last_used_at: new Date().toISOString() } as never)
      .eq("id", l.id)
      .then(() => undefined, () => undefined);

    return { ok: true, chave: { id: l.id, criadaPor: l.created_by } };
  } catch {
    return { ok: false, motivo: "indisponivel" };
  }
}

export interface ChaveListada {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export async function listarChaves(): Promise<ChaveListada[] | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("platform_read_tokens" as never)
      .select("id, name, token_prefix, created_at, last_used_at, revoked_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return null;
    return (data ?? []) as unknown as ChaveListada[];
  } catch {
    return null;
  }
}
