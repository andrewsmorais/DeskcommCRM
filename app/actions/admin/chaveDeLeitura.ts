"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { gerarChave } from "@/lib/admin/chave-de-leitura";
import { audit } from "@/lib/audit";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Criar e revogar a chave da porta só de leitura do painel do dono.
 *
 * O gate é `requirePlatformAdmin()` DENTRO da action (Server Action não passa
 * pelo layout de /admin), e só o escopo `full` mexe em chave: um dono de
 * plataforma `support_readonly` LÊ o painel, mas não emite credencial que lê
 * os dados de todas as empresas.
 */

export type ResultadoDaCriacao =
  | { ok: true; texto: string; prefixo: string }
  | { ok: false; erro: "sem_permissao" | "nome_invalido" | "falhou" };

const nomeSchema = z.string().trim().min(1).max(80);

export async function criarChaveDeLeitura(nomeBruto: string): Promise<ResultadoDaCriacao> {
  const { user, platformAdmin } = await requirePlatformAdmin();
  if (platformAdmin.scope !== "full") return { ok: false, erro: "sem_permissao" };
  const nome = nomeSchema.safeParse(nomeBruto);
  if (!nome.success) return { ok: false, erro: "nome_invalido" };

  const chave = gerarChave();
  const { data, error } = await createAdminClient()
    .from("platform_read_tokens" as never)
    .insert({
      name: nome.data,
      token_hash: chave.hash,
      token_prefix: chave.prefixo,
      created_by: user.id,
    } as never)
    .select("id")
    .single();
  if (error || !data) return { ok: false, erro: "falhou" };

  void audit({
    action: "platform_admin.chave_de_leitura_criada",
    actorUserId: user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    resourceType: "platform_read_token",
    resourceId: (data as { id: string }).id,
    requestId: randomUUID(),
    metadata: { nome: nome.data, prefixo: chave.prefixo },
  });
  revalidatePath("/admin/assistente");
  return { ok: true, texto: chave.texto, prefixo: chave.prefixo };
}

export async function revogarChaveDeLeitura(formData: FormData): Promise<void> {
  const { user, platformAdmin } = await requirePlatformAdmin();
  if (platformAdmin.scope !== "full") return;
  const lido = z.string().uuid().safeParse(formData.get("id"));
  if (!lido.success) return;
  const chaveId = lido.data;

  const { data, error } = await createAdminClient()
    .from("platform_read_tokens" as never)
    .update({ revoked_at: new Date().toISOString(), revoked_by: user.id } as never)
    .eq("id", chaveId)
    .is("revoked_at", null)
    .select("id");
  if (error || !Array.isArray(data) || data.length === 0) return;

  void audit({
    action: "platform_admin.chave_de_leitura_revogada",
    actorUserId: user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    resourceType: "platform_read_token",
    resourceId: chaveId,
    requestId: randomUUID(),
  });
  revalidatePath("/admin/assistente");
}
