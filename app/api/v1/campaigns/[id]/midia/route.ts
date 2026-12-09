/**
 * POST   /api/v1/campaigns/:id/midia — sobe o ARQUIVO da campanha (multipart
 *        `file`): uma foto, um vídeo ou um áudio, igual para todos.
 * DELETE /api/v1/campaigns/:id/midia — tira o arquivo; a campanha volta a ser só texto.
 *
 * Mesmo desenho de `POST /message-templates/:id/midias`: o caminho é gerado
 * AQUI (`<org>/campanhas/<campanha>/<uuid>.<ext>`), nunca aceito do cliente, e o
 * tipo sai dos BYTES (`farejarMidiaDaCampanha`), não do `content-type`.
 *
 * Muda em rascunho e em campanha PAUSADA: a pausa por arquivo ausente
 * (`midia_indisponivel`) só se resolve trocando o arquivo, e o arquivo não é
 * congelado por destinatário como o texto é — a rodada o lê a cada envio.
 *
 * Editar rascunho não audita (a mesma régua do PATCH da campanha): nada saiu
 * dele ainda.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { lerCorpoComTeto } from "@/lib/api/corpo-com-teto";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { exigirExtra } from "@/lib/billing/extras";
import { carregarCampanha } from "@/lib/campanhas/acoes";
import {
  BUCKET_DA_MIDIA,
  MAIOR_TETO,
  extensaoDoMime,
  farejarMidiaDaCampanha,
  lerMidia,
  midiaPertenceACampanha,
  prefixoDaCampanha,
  problemaDaLegenda,
  tetoDoTipo,
  tipoDoMime,
  type MidiaDaCampanha,
} from "@/lib/campanhas/midia";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seDisparoEmMassaDesligado } from "@/lib/instalacao/disparo-em-massa";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const ESTADOS_QUE_ACEITAM = ["draft", "paused"];

interface RouteParams {
  params: Promise<{ id: string }>;
}

type Autorizado = Extract<Awaited<ReturnType<typeof requireRole>>, { ok: true }>;

/** Depois da autenticação e do extra: a campanha, e se ela aceita mudar o arquivo. */
async function carregar(
  admin: ReturnType<typeof createAdminClient>,
  authz: Autorizado,
  requestId: string,
  params: RouteParams["params"],
) {
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;
  const carregada = await carregarCampanha(admin, authz.org.orgId, id);
  if (!carregada.ok) {
    return {
      ok: false as const,
      response: fail(carregada.codigo, t(carregada.mensagem), carregada.status, { requestId }),
    };
  }
  const { data: linha } = await admin
    .from("campaigns")
    .select("status, message_body, midia")
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .maybeSingle();
  const atual = linha as { status: string; message_body: string | null; midia: unknown } | null;
  if (!atual) return { ok: false as const, response: fail("not_found", t("Campanha não encontrada."), 404, { requestId }) };
  if (!ESTADOS_QUE_ACEITAM.includes(atual.status)) {
    return {
      ok: false as const,
      response: fail(
        "campanha_nao_editavel",
        t("O arquivo só muda com a campanha em rascunho ou pausada."),
        409,
        { requestId },
      ),
    };
  }
  return { ok: true as const, t, id, atual };
}

/** Apaga o arquivo antigo DEPOIS de a linha apontar para o novo (ou para nada). */
async function apagarAntigo(
  admin: ReturnType<typeof createAdminClient>,
  antiga: MidiaDaCampanha | null,
  orgId: string,
  campanhaId: string,
  requestId: string,
) {
  if (!antiga || !midiaPertenceACampanha(antiga.storage_path, orgId, campanhaId)) return;
  const { error } = await admin.storage.from(BUCKET_DA_MIDIA).remove([antiga.storage_path]);
  if (error) logger.warn("[campaigns/midia] arquivo antigo ficou no bucket", { requestId });
}

export async function POST(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;
  const requestId = randomUUID();
  const desligado = await seDisparoEmMassaDesligado(requestId);
  if (desligado) return desligado;
  const authz = await requireRole("manager", { requestId, resource: "campaigns" });
  if (!authz.ok) return authz.response;
  // Campanhas só na empresa com o extra (o mesmo da prospecção).
  const semOExtra = await exigirExtra(authz.org.orgId, "prospeccao", { requestId });
  if (semOExtra) return semOExtra;
  // Client ADMIN: o papel `authenticated` só lê `campaigns` (migration 0375).
  const admin = createAdminClient();
  const p = await carregar(admin, authz, requestId, params);
  if (!p.ok) return p.response;
  const { t, id, atual } = p;

  const corpo = await lerCorpoComTeto(req, MAIOR_TETO + 1_048_576, {
    requestId,
    idioma: authz.user.idioma,
    acimaDoTeto: t("O arquivo passou do tamanho máximo aceito."),
  });
  if (!corpo.ok) return corpo.response;
  const form = await corpo.corpo.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return fail("validation_failed", t("Campo 'file' (multipart) obrigatório."), 422, { requestId });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = farejarMidiaDaCampanha(bytes);
  const tipo = mime ? tipoDoMime(mime) : null;
  if (!mime || !tipo) {
    return fail(
      "unsupported_media_type",
      t("O arquivo precisa ser foto (JPG, PNG ou WEBP), vídeo (MP4, 3GP ou MOV) ou áudio (OGG, MP3, M4A, AAC, AMR ou WAV)."),
      415,
      { requestId, details: { content_type_declarado: file.type || null } },
    );
  }
  if (bytes.length > tetoDoTipo(tipo)) {
    return fail(
      "payload_too_large",
      tipo === "image" ? t("A foto precisa ter até 5 MB.") : t("O vídeo ou o áudio precisa ter até 16 MB."),
      413,
      { requestId },
    );
  }

  const nova: MidiaDaCampanha = {
    tipo,
    storage_path: `${prefixoDaCampanha(authz.org.orgId, id)}${randomUUID()}.${extensaoDoMime(mime)}`,
    media_mime: mime,
    media_size_bytes: bytes.length,
    nome: file.name ? file.name.slice(0, 120) : null,
  };
  const legenda = problemaDaLegenda(nova, atual.message_body);
  if (legenda) return fail("validation_failed", t(legenda), 422, { requestId });

  const { error: erroUp } = await admin.storage
    .from(BUCKET_DA_MIDIA)
    .upload(nova.storage_path, bytes, { contentType: mime, upsert: false })
    .catch(() => ({ error: { message: "upload_failed" } }));
  if (erroUp) {
    logger.error("[campaigns/midia] upload falhou", { requestId });
    return fail("internal_error", t("Não foi possível guardar o arquivo. Tente de novo."), 500, { requestId });
  }

  const { data: gravada } = await admin
    .from("campaigns")
    .update({ midia: nova })
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .eq("status", atual.status)
    .select("id")
    .maybeSingle();
  if (!gravada) {
    await admin.storage.from(BUCKET_DA_MIDIA).remove([nova.storage_path]);
    return fail(
      "campanha_nao_editavel",
      t("O estado da campanha mudou enquanto o arquivo subia. Recarregue a tela."),
      409,
      { requestId },
    );
  }
  await apagarAntigo(admin, lerMidia(atual.midia), authz.org.orgId, id, requestId);
  return ok({ midia: nova }, { requestId });
}

export async function DELETE(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;
  const requestId = randomUUID();
  const desligado = await seDisparoEmMassaDesligado(requestId);
  if (desligado) return desligado;
  const authz = await requireRole("manager", { requestId, resource: "campaigns" });
  if (!authz.ok) return authz.response;
  // Campanhas só na empresa com o extra (o mesmo da prospecção).
  const semOExtra = await exigirExtra(authz.org.orgId, "prospeccao", { requestId });
  if (semOExtra) return semOExtra;
  // Client ADMIN: o papel `authenticated` só lê `campaigns` (migration 0375).
  const admin = createAdminClient();
  const p = await carregar(admin, authz, requestId, params);
  if (!p.ok) return p.response;
  const { t, id, atual } = p;

  const { data: gravada } = await admin
    .from("campaigns")
    .update({ midia: null })
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .eq("status", atual.status)
    .select("id")
    .maybeSingle();
  if (!gravada) {
    return fail(
      "campanha_nao_editavel",
      t("O estado da campanha mudou enquanto esta edição era salva. Recarregue a tela."),
      409,
      { requestId },
    );
  }
  await apagarAntigo(admin, lerMidia(atual.midia), authz.org.orgId, id, requestId);
  return ok({ midia: null }, { requestId });
}
