/**
 * A chamada do passo "WebHook" do chatbot — o único ponto do chatbot que fala
 * com a rede de fora. O motor (motor.ts) para no passo com `pendente`; o
 * executor chama `chamarWebhookDoChatbot` e devolve a resposta ao motor.
 *
 * Guardas, as mesmas das automações (lib/automation/actions/call-webhook.ts):
 *   - anti-SSRF em duas camadas: o texto da URL (`assertSafeOutboundUrl`:
 *     esquema, https em produção, IP literal, faixa privada) e o IP resolvido
 *     (`assertDestinoResolvidoSeguro`), para um nome que aponta para dentro da
 *     VPS não virar porta de entrada;
 *   - redirect nunca seguido (`redirect: "manual"`): o destino aprovado é o
 *     que foi validado, não o que ele mandar seguir;
 *   - UMA tentativa, com teto de 8 s: o contato está esperando no WhatsApp, e
 *     repetir só atrasaria a resposta; a falha segue pela saída "Falhou";
 *   - resposta lida até 64 KB.
 *
 * O corpo enviado é uma PROJEÇÃO fixa (nunca a linha do banco): ids, nome,
 * telefone e e-mail do contato, a última mensagem e as respostas guardadas
 * no fluxo. Com segredo, sai a assinatura no mesmo formato das automações
 * (`X-Webhook-Signature: t=<ts>,v1=<hmac>`), documentado em
 * docs/integracao/webhooks-de-saida.md.
 */
import { createHmac, randomUUID } from "node:crypto";

import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import type { ConfigDe } from "./passos";
import { reVariavel } from "@/lib/empresa/variaveis";
import { cabecalhoReservado, corpoPersonalizado, textoComVariaveis } from "./webhook-corpo";
import type { RespostaDoWebhook } from "./motor";

export const TEMPO_DO_WEBHOOK_MS = 8_000;
export const TETO_DA_RESPOSTA = 64 * 1024;

export type EnvioDoWebhook = {
  fluxoId: string;
  passoId: string;
  conversationId: string;
  contato: { id: string; nome: string | null; telefone: string | null; email: string | null };
  mensagem: string | null;
  respostas: Record<string, string>;
  /**
   * As variáveis da empresa (`empresa.chave`), para a URL, os cabeçalhos e o
   * corpo personalizado. Ficam FORA do corpo padrão: ali vão só as respostas.
   */
  variaveisDaEmpresa?: Record<string, string>;
};

/** `{{variavel}}` na URL, codificada (a resposta do contato nunca muda a estrutura da URL). */
export function urlComVariaveis(url: string, dados: Record<string, string>): string {
  return url.replace(reVariavel(), (_, nome: string) =>
    encodeURIComponent(dados[nome] ?? ""),
  );
}

/**
 * A resposta do contato mexeu no CAMINHO da URL? `encodeURIComponent` não escapa
 * o ponto, e um trecho que vira "." ou ".." faz a URL subir de pasta:
 * `/pedidos/{{n}}` com ".." chamaria `/`. Só o trecho com variável conta — o que
 * quem montou o fluxo escreveu fica como está.
 */
export function mudaOCaminho(url: string, dados: Record<string, string>): boolean {
  // Nome de variável não tem "/" nem "?" (`reVariavel`): dá para cortar antes de preencher.
  const caminho = url.replace(/^https?:\/\/[^/?#]*/i, "").split(/[?#]/)[0]!;
  return caminho
    .split("/")
    .some((trecho) => trecho.includes("{{") && /^\.{1,2}$/.test(urlComVariaveis(trecho, dados)));
}

export function corpoDoWebhook(envio: EnvioDoWebhook, agora: Date): Record<string, unknown> {
  return {
    evento: "chatbot.webhook",
    enviado_em: agora.toISOString(),
    fluxo: { id: envio.fluxoId, passo: envio.passoId },
    conversa: { id: envio.conversationId },
    contato: envio.contato,
    mensagem: envio.mensagem,
    respostas: envio.respostas,
  };
}

/**
 * Lê a resposta SÓ até o teto, em bytes, e larga o resto.
 *
 * `(await res.text()).slice(...)` cortava DEPOIS de guardar o corpo inteiro
 * (já descomprimido) na memória do worker, que é um só para todas as empresas:
 * um servidor devolvendo centenas de MB derrubava o worker (auditoria de
 * 14/11/2026). Aqui a leitura para no teto e a conexão é cancelada.
 */
export async function lerAteOTeto(res: Response, teto: number): Promise<string> {
  const leitor = res.body?.getReader();
  if (!leitor) return "";
  const partes: Uint8Array[] = [];
  let lidos = 0;
  try {
    while (lidos < teto) {
      const { done, value } = await leitor.read();
      if (done || !value) break;
      const cabe = teto - lidos;
      partes.push(value.byteLength > cabe ? value.subarray(0, cabe) : value);
      lidos += Math.min(value.byteLength, cabe);
      if (value.byteLength >= cabe) break;
    }
  } finally {
    await leitor.cancel().catch(() => {});
  }
  return new TextDecoder().decode(Buffer.concat(partes)).slice(0, teto);
}

export async function chamarWebhookDoChatbot(
  c: ConfigDe<"webhook">,
  envio: EnvioDoWebhook,
  segredos: { segredo: string | null; autorizacao: string | null },
  opts: { fetch?: typeof fetch; agora?: Date; pularChecagemDeRede?: boolean } = {},
): Promise<RespostaDoWebhook & { erro?: string }> {
  const agora = opts.agora ?? new Date();
  // A ficha do contato entra como {{contato_nome}}, {{contato_telefone}} e
  // {{contato_email}} — por baixo das respostas, que continuam valendo.
  const vars = {
    contato_nome: envio.contato.nome ?? "",
    contato_telefone: envio.contato.telefone ?? "",
    contato_email: envio.contato.email ?? "",
    ...envio.respostas,
    ...(envio.variaveisDaEmpresa ?? {}),
  };
  const url = urlComVariaveis(c.url, vars);
  if (mudaOCaminho(c.url, vars))
    return { ok: false, status: null, corpo: null, erro: "variavel_muda_o_caminho" };
  try {
    assertSafeOutboundUrl(url);
    if (!opts.pularChecagemDeRede) await assertDestinoResolvidoSeguro(new URL(url).hostname);
  } catch (err) {
    return {
      ok: false,
      status: null,
      corpo: null,
      erro: err instanceof Error ? err.message : "unsafe_url",
    };
  }

  const entrega = randomUUID();
  const carimbo = Math.floor(agora.getTime() / 1000);
  const comCorpo = c.metodo === "POST" || c.metodo === "PUT" || c.metodo === "PATCH";
  let corpo = "";
  if (comCorpo) {
    if (c.corpo_modo === "personalizado") {
      const montado = corpoPersonalizado(c.corpo, vars);
      if (montado === null) return { ok: false, status: null, corpo: null, erro: "corpo_invalido" };
      corpo = montado;
    } else {
      corpo = JSON.stringify(corpoDoWebhook(envio, agora));
    }
  }
  const cabecalhos: Record<string, string> = {};
  // Os do passo primeiro; os do produto por cima (e os reservados nem entram).
  for (const h of c.cabecalhos) {
    if (cabecalhoReservado(h.nome)) continue;
    const valor = textoComVariaveis(h.valor, vars);
    if (valor) cabecalhos[h.nome] = valor;
  }
  cabecalhos.Accept = "application/json";
  cabecalhos["X-Webhook-Delivery"] = entrega;
  cabecalhos["X-Webhook-Timestamp"] = String(carimbo);
  if (comCorpo) cabecalhos["Content-Type"] = "application/json";
  if (segredos.segredo) {
    const v1 = createHmac("sha256", segredos.segredo)
      .update(`${carimbo}.${entrega}.${corpo}`)
      .digest("hex");
    cabecalhos["X-Webhook-Signature"] = `t=${carimbo},v1=${v1}`;
  }
  if (segredos.autorizacao) cabecalhos[c.autorizacao_cabecalho] = segredos.autorizacao;

  try {
    const res = await (opts.fetch ?? fetch)(url, {
      method: c.metodo,
      headers: cabecalhos,
      ...(comCorpo ? { body: corpo } : {}),
      redirect: "manual",
      signal: AbortSignal.timeout(TEMPO_DO_WEBHOOK_MS),
    });
    const texto = await lerAteOTeto(res, TETO_DA_RESPOSTA);
    let json: unknown = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    const ok = res.status >= 200 && res.status < 300;
    return { ok, status: res.status, corpo: json, ...(ok ? {} : { erro: `http_${res.status}` }) };
  } catch (err) {
    const nome = err instanceof Error ? err.name : "";
    return {
      ok: false,
      status: null,
      corpo: null,
      erro: nome === "TimeoutError" ? "timeout" : "rede",
    };
  }
}
