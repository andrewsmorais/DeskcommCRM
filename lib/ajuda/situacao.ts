/**
 * O retrato da conta que o assistente de ajuda lê: o que está ligado, o que caiu e o que
 * falta. É o que troca "confira se o número está conectado" por "o número X caiu".
 *
 * SÓ configuração e contagem: nunca conversa, contato, telefone de cliente, texto de prompt
 * ou chave. Service role: toda consulta filtra `organization_id`, que vem da sessão. Quem
 * chama só pede para gerente e administrador, que já veem essas telas.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { channelBrand } from "@/lib/channels/presentation";
import { lerModoDeAcessoDaIa } from "@/lib/ai/elegibilidade/pre-go-live";

type Linha = Record<string, unknown>;

const MAX_ITENS = 15;
const ESTADO: Record<string, string> = {
  WORKING: "conectado",
  FAILED: "CAIU, precisa reconectar",
  STOPPED: "PARADO",
  SCAN_QR_CODE: "esperando ler o QR Code",
  STARTING: "iniciando",
};
const MODO = {
  open: "IA aberta ao público",
  pre_go_live: "IA em modo de teste (só responde aos telefones de teste)",
  allowlist: "IA só para contatos autorizados",
} as const;

/** Nome digitado pela empresa: numa linha só, curto e entre aspas, para não virar instrução. */
const nome = (v: unknown): string => `"${String(v ?? "sem nome").replace(/[\s"]+/g, " ").trim().slice(0, 60)}"`;
/** Erro de envio pode trazer telefone ou id: números compridos saem. */
const semNumeros = (v: unknown): string => String(v ?? "").replace(/\d{6,}/g, "…").replace(/\s+/g, " ").trim().slice(0, 140);

/** O nome da REDE, que é o que a pessoa conhece; nunca o do serviço que faz a ponte. */
function rede(c: Linha): string {
  const plataforma = (c.metadata as Linha | null)?.social_platform;
  const marca = channelBrand({ provider: String(c.provider), social_platform: typeof plataforma === "string" ? plataforma : null });
  return marca === "unknown" ? "outra rede" : marca;
}

function bloco(titulo: string, linhas: string[], vazio: string): string {
  if (linhas.length === 0) return `- ${titulo}: ${vazio}`;
  const resto = linhas.length > MAX_ITENS ? [`  - e mais ${linhas.length - MAX_ITENS}`] : [];
  return [`- ${titulo}:`, ...linhas.slice(0, MAX_ITENS).map((l) => `  - ${l}`), ...resto].join("\n");
}

/** `null` = não deu para ler; o assistente segue sem o retrato. */
export async function situacaoDaConta(
  admin: SupabaseClient,
  organizationId: string,
  agora = Date.now(),
): Promise<string | null> {
  const ler = (tabela: string, colunas: string) =>
    admin.from(tabela).select(colunas).eq("organization_id", organizationId);
  try {
    const respostas = await Promise.all([
      ler("channel_sessions", "provider, display_name, status, metadata").is("archived_at", null).limit(50),
      ler("ai_agents", "name, is_active, paused_at, published_version_id").is("archived_at", null).limit(50),
      ler("chatbot_flows", "name, is_active, status").neq("status", "archived").limit(50),
      ler("ai_knowledge_sources", "name, status, last_index_status").eq("is_active", true).limit(100),
      ler("crm_pipelines", "name").eq("is_archived", false).limit(50),
      ler("webhook_sources", "name, is_active, last_received_at").limit(50),
      ler("payment_connections", "provider, status").limit(20),
      ler("messages", "error_code, error_message")
        .eq("status", "failed")
        .gte("created_at", new Date(agora - 24 * 60 * 60 * 1000).toISOString())
        .limit(200),
    ]);
    // Uma tabela que falha não derruba o resto: some só o pedaço dela.
    const dados = respostas.map((r) => (r.error ? null : ((r.data ?? []) as unknown as Linha[])));
    if (dados.every((d) => d === null)) return null;
    const [canais, agentes, chatbots, materiais, funis, fontes, bancos, falhas] = dados;
    const partes: string[] = [];
    if (canais)
      partes.push(bloco(
        "Conexões",
        canais.map((c) => `${nome(c.display_name)} (${rede(c)}): ${ESTADO[String(c.status)] ?? String(c.status)}; ${MODO[lerModoDeAcessoDaIa(c.metadata)]}`),
        "nenhuma. Sem conexão nada chega nem sai",
      ));
    if (agentes)
      partes.push(bloco(
        "Agentes de IA",
        agentes.map((a) => `${nome(a.name)}: ${a.published_version_id ? "publicado" : "RASCUNHO, ainda não atende"}${a.paused_at ? ", PAUSADO" : a.is_active === false ? ", DESLIGADO" : ""}`),
        "nenhum criado",
      ));
    if (chatbots)
      partes.push(bloco("Chatbots", chatbots.map((c) => `${nome(c.name)}: ${c.is_active ? "ligado" : "desligado"}`), "nenhum criado"));
    if (materiais) {
      const comErro = materiais.filter((m) => /fail|erro/i.test(`${String(m.status)} ${String(m.last_index_status)}`));
      partes.push(
        `- Conhecimento: ${materiais.length} materiais ativos` +
          (comErro.length ? `; com ERRO no preparo: ${comErro.slice(0, 5).map((m) => nome(m.name)).join(", ")}` : ""),
      );
    }
    if (funis) partes.push(bloco("Funis", funis.map((f) => nome(f.name)), "nenhum"));
    if (fontes)
      partes.push(bloco(
        "Lojas e webhooks que mandam dados",
        fontes.map((f) => `${nome(f.name)}: ${f.is_active ? "ligada" : "desligada"}, ${f.last_received_at ? `último aviso em ${String(f.last_received_at).slice(0, 10)}` : "NUNCA recebeu nada"}`),
        "nenhuma",
      ));
    if (bancos)
      partes.push(bloco("Banco para cobrar", bancos.map((b) => `${String(b.provider)}: ${b.status === "active" ? "ligado" : "com ERRO"}`), "nenhum"));
    if (falhas) {
      const motivos = new Map<string, number>();
      for (const f of falhas) {
        const m = semNumeros(f.error_message ?? f.error_code) || "sem motivo informado";
        motivos.set(m, (motivos.get(m) ?? 0) + 1);
      }
      partes.push(bloco(
        "Mensagens que falharam nas últimas 24 horas",
        [...motivos].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([m, n]) => `${n}x: ${m}`),
        "nenhuma",
      ));
    }
    return partes.join("\n");
  } catch {
    return null;
  }
}
