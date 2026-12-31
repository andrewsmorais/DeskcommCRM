/**
 * As perguntas iniciais do Instagram e do Messenger: até 4 botões para quem abre a conversa pela primeira
 * vez. Quem guarda é a própria rede; aqui só se lê e se troca a lista.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { contaDaMetaNaTela } from "@/lib/channels/diretas/conta-da-tela";
import { urlDaPagina } from "@/lib/channels/diretas/facebook-api";
import { urlDaContaDoInstagram } from "@/lib/channels/diretas/instagram-api";
import { gravarPerguntas, lerPerguntas } from "@/lib/channels/diretas/login-da-meta";
import { requireSupportWrite } from "@/lib/impersonate/support";

export const dynamic = "force-dynamic";

const corpoSchema = z.object({
  canal: z.string().uuid(),
  perguntas: z.array(z.string().trim().min(1).max(80)).max(4),
});

type Conta = Exclude<Awaited<ReturnType<typeof contaDaMetaNaTela>>, string>;
const urlDa = (c: Conta) =>
  c.rede === "facebook" ? urlDaPagina(c.contaId) : urlDaContaDoInstagram(c.token, c.contaId);

async function comConta(
  canal: string,
  orgId: string,
  requestId: string,
  fazer: (conta: Conta) => Promise<Response>,
): Promise<Response> {
  try {
    const conta = await contaDaMetaNaTela(orgId, canal);
    if (conta === "nao_encontrada")
      return fail("not_found", "Conta não encontrada.", 404, { requestId });
    if (conta === "sem_acesso")
      return fail("social_unavailable", "Reconecte a conta em Conexões.", 422, { requestId });
    return await fazer(conta);
  } catch {
    return fail("social_unavailable", "A rede não respondeu agora. Tente de novo.", 502, { requestId });
  }
}

export async function GET(req: Request): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "channel_sessions" });
  if (!auth.ok) return auth.response;
  const canal = z.string().uuid().safeParse(new URL(req.url).searchParams.get("canal"));
  if (!canal.success) return fail("validation_error", "Escolha a conta.", 400, { requestId });
  return comConta(canal.data, auth.org.orgId, requestId, async (c) =>
    ok({ perguntas: await lerPerguntas(c.rede, urlDa(c), c.token) }, { requestId }),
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
    await gravarPerguntas(c.rede, urlDa(c), c.token, perguntas);
    void audit({
      action: "channel.social_configured",
      organizationId: auth.org.orgId,
      actorUserId: auth.user.id,
      resourceType: "channel_session",
      resourceId: canalId,
      requestId,
      metadata: { rede: c.rede, perguntas: perguntas.length },
    });
    return ok({ perguntas }, { requestId });
  });
}
