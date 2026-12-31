/** As últimas publicações da conta do Instagram ou da Página do Facebook, para escolher no chatbot quais valem. */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { contaDaMetaNaTela } from "@/lib/channels/diretas/conta-da-tela";
import { publicacoesDaPagina } from "@/lib/channels/diretas/facebook-api";
import { publicacoesDoInstagram } from "@/lib/channels/diretas/instagram-api";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "chatbot_flows" });
  if (!auth.ok) return auth.response;
  const canal = z.string().uuid().safeParse(new URL(req.url).searchParams.get("canal"));
  if (!canal.success) return fail("validation_error", "Escolha a conta.", 400, { requestId });
  try {
    const conta = await contaDaMetaNaTela(auth.org.orgId, canal.data);
    if (conta === "nao_encontrada")
      return fail("not_found", "Conta não encontrada.", 404, { requestId });
    if (conta === "sem_acesso")
      return fail("social_unavailable", "Reconecte a conta em Conexões.", 422, { requestId });
    const buscar = conta.rede === "facebook" ? publicacoesDaPagina : publicacoesDoInstagram;
    return ok({ publicacoes: await buscar(conta.token, conta.contaId) }, { requestId });
  } catch {
    return fail("social_unavailable", "A rede não respondeu agora. Tente de novo.", 502, { requestId });
  }
}
