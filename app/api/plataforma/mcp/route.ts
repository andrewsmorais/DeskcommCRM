/**
 * MCP do assistente do dono — a porta SÓ DE LEITURA do painel do dono
 * (pedido do dono, 15/12/2026). Mesmo transporte do `/api/mcp` (Streamable
 * HTTP, sem estado), outra credencial: `Authorization: Bearer dskp_…`
 * (`platform_read_tokens`, migration 0590), conferida a cada chamada — chave
 * revogada ou dono removido de `platform_admins` param na hora.
 *
 * Está em `lib/auth/public-paths.ts` porque o proxy só enxerga cookie; a
 * autenticação de verdade é a de baixo. Nunca registramos o texto da chave.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { validarChaveDeLeitura } from "@/lib/admin/chave-de-leitura";
import { criarMcpDoDono } from "@/lib/admin/mcp-do-dono";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const INDISPONIVEL = { texto: "Não consegui conferir a chave agora.", status: 503 };
const MENSAGEM: Record<string, { texto: string; status: number }> = {
  sem_chave: { texto: "Falta a chave (Authorization: Bearer dskp_...).", status: 401 },
  chave_invalida: { texto: "Chave inválida ou revogada.", status: 401 },
  dono_removido: { texto: "Quem criou esta chave não é mais dono da plataforma.", status: 403 },
  indisponivel: { texto: "Não consegui conferir a chave agora.", status: 503 },
};

function recusa(motivo: string, requestId: string): Response {
  const m = MENSAGEM[motivo] ?? INDISPONIVEL;
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: m.texto }, id: null }), {
    status: m.status,
    headers: { "content-type": "application/json", "X-Request-Id": requestId },
  });
}

async function atender(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const conferida = await validarChaveDeLeitura(req.headers.get("authorization"));
  if (!conferida.ok) return recusa(conferida.motivo, requestId);

  const transport = new WebStandardStreamableHTTPServerTransport({});
  const server = criarMcpDoDono(conferida.chave, requestId);
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(req as unknown as Request);
    response.headers.set("X-Request-Id", requestId);
    return response;
  } catch {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "erro_interno" }, id: null }),
      { status: 500, headers: { "content-type": "application/json", "X-Request-Id": requestId } },
    );
  }
}

export const GET = atender;
export const POST = atender;
export const DELETE = atender;
