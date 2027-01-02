import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import { conexaoSchema, type ConexaoNaTela, type ConexaoValida } from "@/lib/agenda/externa/schema";
import { conexaoDoBanco } from "@/lib/agenda/externa/sincronizar";
import { basePublicaDaInstalacao } from "@/lib/webhooks/url-publica";

export const COLUNAS_DA_TELA =
  "id, nome, owner_user_id, ativa, leitura_modo, leitura, escrita, chave_enc, chave_cabecalho, aviso_token, situacao, ultimo_erro, last_sync_at";

export const novoToken = () => randomBytes(24).toString("hex");

export async function lerCorpo(req: NextRequest): Promise<{ ok: true; c: ConexaoValida } | { ok: false; mensagem: string }> {
  const p = conexaoSchema.safeParse(await req.json().catch(() => null));
  return p.success ? { ok: true, c: p.data } : { ok: false, mensagem: p.error.issues[0]?.message ?? "Campos inválidos." };
}

/** O profissional escolhido é desta empresa? */
export async function donoValido(admin: SupabaseClient, org: string, dono: string | null): Promise<boolean> {
  if (!dono) return true;
  const { data } = await admin
    .from("user_organizations")
    .select("user_id")
    .eq("organization_id", org)
    .eq("user_id", dono)
    .is("revoked_at", null)
    .maybeSingle();
  return Boolean(data);
}

export function naTela(linha: Record<string, unknown>, falhas: number, req: NextRequest): ConexaoNaTela | null {
  const c = conexaoDoBanco(linha);
  if (!c) return null;
  return {
    id: c.id,
    nome: c.nome,
    owner_user_id: c.owner_user_id,
    ativa: linha.ativa === true,
    leitura_modo: c.leitura_modo,
    leitura: c.leitura,
    escrita: c.escrita,
    tem_chave: Boolean(c.chave_enc),
    chave_cabecalho: c.chave_cabecalho as ConexaoNaTela["chave_cabecalho"],
    endereco_do_aviso: `${basePublicaDaInstalacao(req)}/api/v1/webhooks/agenda-externa/${String(linha.aviso_token)}`,
    situacao: linha.situacao as ConexaoNaTela["situacao"],
    ultimo_erro: (linha.ultimo_erro as string | null) ?? null,
    last_sync_at: (linha.last_sync_at as string | null) ?? null,
    envios_com_falha: falhas,
  };
}
