/**
 * A ida à plataforma de fora. As mesmas guardas do WebHook do chatbot: endereço e IP
 * conferidos (nada de rede interna), sem seguir redirecionamento, com teto de tempo e de
 * tamanho. A chave só vai ao servidor escrito na configuração.
 */
import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import { lerAteOTeto, mudaOCaminho, urlComVariaveis } from "@/lib/chatbot/webhook";
import { corpoPersonalizado } from "@/lib/chatbot/webhook-corpo";
import { servidorTemVariavel } from "./schema";

export type Resposta = { ok: boolean; status: number | null; texto: string; erro?: string };
export type OpcoesDeRede = { fetch?: typeof fetch; pularChecagemDeRede?: boolean };

const TEMPO_MS = 8_000;
export const TETO_DA_AGENDA = 3 * 1024 * 1024;

export async function chamarPlataforma(
  p: {
    url: string;
    metodo?: string;
    corpo?: string;
    vars: Record<string, string>;
    chave: string | null;
    cabecalho: string;
    /** Evita marcar em dobro na plataforma que respeita a chave de repetição. */
    repeticao?: string;
  },
  opts: OpcoesDeRede = {},
): Promise<Resposta> {
  const recusa = (erro: string): Resposta => ({ ok: false, status: null, texto: "", erro });
  // `webcal://` é o link que os calendários copiam; é o mesmo endereço por https.
  const modelo = p.url.replace(/^webcal:\/\//i, "https://");
  if (servidorTemVariavel(modelo) || mudaOCaminho(modelo, p.vars)) return recusa("endereco_invalido");
  const url = urlComVariaveis(modelo, p.vars);
  try {
    assertSafeOutboundUrl(url);
    if (!opts.pularChecagemDeRede) await assertDestinoResolvidoSeguro(new URL(url).hostname);
  } catch {
    return recusa("endereco_recusado");
  }
  const metodo = p.metodo ?? "GET";
  let corpo: string | undefined;
  if (metodo !== "GET" && p.corpo?.trim()) {
    const montado = corpoPersonalizado(p.corpo, p.vars);
    if (montado === null) return recusa("corpo_invalido");
    corpo = montado;
  }
  const headers: Record<string, string> = { Accept: "application/json, text/calendar, */*" };
  if (corpo) headers["Content-Type"] = "application/json";
  if (p.repeticao) headers["Idempotency-Key"] = p.repeticao;
  if (p.chave) headers[p.cabecalho] = p.chave;
  try {
    const res = await (opts.fetch ?? fetch)(url, {
      method: metodo,
      headers,
      ...(corpo ? { body: corpo } : {}),
      redirect: "manual",
      signal: AbortSignal.timeout(TEMPO_MS),
    });
    const texto = await lerAteOTeto(res, TETO_DA_AGENDA);
    if (texto.length >= TETO_DA_AGENDA) return recusa("resposta_grande_demais");
    const ok = res.status >= 200 && res.status < 300;
    return { ok, status: res.status, texto, ...(ok ? {} : { erro: `http_${res.status}` }) };
  } catch (e) {
    return recusa(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "rede");
  }
}

/** O código do erro em português, para quem configura. */
export function explicarErro(erro: string | undefined): string {
  switch (erro) {
    case "http_401":
    case "http_403":
      return "A plataforma recusou a chave de acesso.";
    case "http_404":
      return "A plataforma respondeu que esse endereço não existe.";
    case "http_409":
    case "http_422":
      return "A plataforma recusou: o horário pode já estar ocupado lá, ou falta algum dado.";
    case "http_429":
      return "A plataforma pediu para esperar: pedidos demais.";
    case "timeout":
      return "A plataforma demorou demais para responder.";
    case "rede":
      return "Não consegui falar com a plataforma.";
    case "endereco_invalido":
    case "endereco_recusado":
      return "Esse endereço não pode ser usado. Confira se começa com https://.";
    case "corpo_invalido":
      return "O corpo do envio não virou um JSON válido.";
    case "resposta_grande_demais":
      return "A resposta é grande demais. Use um endereço que filtre pelas datas.";
    default:
      return erro?.startsWith("http_3")
        ? "O endereço redireciona para outro. Use o endereço final."
        : "A plataforma respondeu com erro.";
  }
}
