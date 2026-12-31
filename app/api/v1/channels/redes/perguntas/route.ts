/**
 * As perguntas iniciais do Instagram: até 4 botões para quem abre a conversa pela primeira
 * vez. Quem guarda é o próprio Instagram; aqui só se lê e se troca a lista.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { instagramDaTela } from "@/lib/channels/diretas/conta-da-tela";
import { gravarPerguntasDoInstagram, perguntasDoInstagram } from "@/lib/channels/diretas/instagram-api";
import { requireSupportWrite } from "@/lib/impersonate/support";

export const dynamic = "force-dynamic";

const corpoSchema = z.object({
  canal: z.string().uuid(),
  perguntas: z.array(z.string().trim().min(1).max(80)).max(4),
});

async function comConta(
  canal: string,
  orgId: string,
  requestId: string,
  fazer: (conta: { contaId: string; token: string }) => Promise<Response>,
): Promise<Response> {
  try {
    const conta = await instagramDaTela(orgId, canal);
    if (conta === "nao_encontrada")
      return fail("not_found", "Conta do Instagram não encontrada.", 404, { requestId });
    if (conta === "sem_acesso")
      return fail("social_unavailable", "Reconecte o Instagram em Conexões.", 422, { requestId });
    return await fazer(conta);
  } catch {
    return fail("social_unavailable", "O Instagram não respondeu agora. Tente de novo.", 502, { requestId });
  }
}

export async function GET(req: Request): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "channel_sessions" });
  if (!auth.ok) return auth.response;
  const canal = z.string().uuid().safeParse(new URL(req.url).searchParams.get("canal"));
  if (!canal.success) return fail("validation_error", "Escolha a conta.", 400, { requestId });
  return comConta(canal.data, auth.org.orgId, requestId, async (c) =>
    ok({ perguntas: await perguntasDoInstagram(c.token, c.contaId) }, { requestId }),
  );
}

export async function PUT(req: Request): Promise<Response> {
  const suporte = await requireSupportWrite();
  if (suporte) return suporte;
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "channel_sessions" });
  if (!auth.ok) return auth.response;
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success)
    return fail("validation_error", "Escreva até 4 perguntas, com 80 letras cada.", 400, { requestId });
  const { canal: canalId, perguntas } = corpo.data;
  return comConta(canalId, auth.org.orgId, requestId, async (c) => {
    await gravarPerguntasDoInstagram(c.token, c.contaId, perguntas);
    void audit({
      action: "channel.social_configured",
      organizationId: auth.org.orgId,
      actorUserId: auth.user.id,
      resourceType: "channel_session",
      resourceId: canalId,
      requestId,
      metadata: { rede: "instagram", perguntas: perguntas.length },
    });
    return ok({ perguntas }, { requestId });
  });
}
