/** Imprime o SQL da empresa de exemplo do manual (nomes e telefones inventados). */
import { randomUUID as id } from "node:crypto";
import { MODELOS_POR_NEGOCIO, montarIdeia } from "@/lib/chatbot/ideias";

const q = (v: unknown): string =>
  v === null || v === undefined ? "null" : typeof v === "number" || typeof v === "boolean" ? String(v)
  : Array.isArray(v) ? `array[${v.map(q).join(",")}]::text[]`
  : typeof v === "object" ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`
  : String(v).startsWith("sql:") ? String(v).slice(4) : `'${String(v).replace(/'/g, "''")}'`;
const out: string[] = [];
const ins = (t: string, o: Record<string, unknown>) => {
  out.push(`insert into public.${t} (${Object.keys(o).join(",")}) values (${Object.values(o).map(q).join(",")});`);
  return o.id as string;
};
const ORG = "sql:(select id from public.organizations order by created_at limit 1)";
const DONA = "sql:(select user_id from public.user_organizations order by created_at limit 1)";
const min = (n: number) => `sql:now() - interval '${n} minutes'`;
const dia = (d: number, h: number, m = 0) =>
  `sql:((date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '${d} days ${h} hours ${m} minutes') at time zone 'America/Sao_Paulo')`;

out.push(`update public.organizations set onboarded_at = now(), display_name='Salão Bella', legal_name='Salão Bella (exemplo)';`);
out.push(`delete from public.platform_admins;`);
out.push(`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"full_name":"Bia Souza","name":"Bia Souza"}'::jsonb;`);

const canal = ins("channel_sessions", { id: id(), organization_id: ORG, provider: "waha", waha_session_name: "exemplo", display_name: "WhatsApp do salão", phone_number: "+5511900000000", status: "WORKING", webhook_secret_encrypted: "sql:'\\x00'::bytea", last_status_change_at: min(9000) });

const funil = ins("crm_pipelines", { id: id(), organization_id: ORG, name: "Atendimento do salão", slug: "salao", is_default: false, position: 0 });
const etapas = [["Novo", "#6366f1", "new"], ["Quer marcar", "#0ea5e9", "qualifying"], ["Agendado", "#8b5cf6", "qualified"], ["Atendido", "#16a34a", "won"], ["Voltar em 30 dias", "#f59e0b", null], ["Não fechou", "#ef4444", "lost"]].map(([nome, cor, dica], i) =>
  ins("crm_stages", { id: id(), organization_id: ORG, pipeline_id: funil, name: nome, slug: `etapa_${i}`, position: (i + 1) * 1000, color: cor, agent_stage_hint: dica, is_won: dica === "won", is_lost: dica === "lost" }));

const agente = ins("ai_agents", { id: id(), organization_id: ORG, name: "Bela, atendente do salão", kind: "mcp_agent", model: "gpt-5-mini", description: "Atende, tira dúvidas e marca horário", system_prompt: "x" });
const PROMPT = `# Quem você é
Você é a Bela, atendente do Salão Bella. Fale de um jeito leve e direto.

# O que você faz primeiro
Entenda, uma pergunta por vez: qual serviço, com qual profissional e para quando.

# Como você decide o próximo passo
- Quer marcar: ofereça dois horários livres da agenda.
- Pergunta de preço: consulte os materiais. Se não estiver lá, diga que uma pessoa confirma.
- Química: pergunte se fez algum procedimento nos últimos três meses e chame a equipe.

# Limites
Não prometa resultado nem desconto.`;
const versao = ins("ai_agent_versions", { id: id(), organization_id: ORG, agent_id: agente, channel_session_id: canal, version_number: 1, provider: "openai", model: "gpt-5-mini", system_prompt: PROMPT, status: "published", published_at: min(8000) });
out.push(`update public.ai_agents set published_version_id='${versao}', system_prompt=${q(PROMPT)} where id='${agente}';`);

const materiais = ["Tabela de preços", "Horário, endereço e estacionamento", "Cuidados depois da química", "Perguntas frequentes"].map((nome) =>
  ins("ai_knowledge_sources", { id: id(), organization_id: ORG, name: nome, source_type: "manual", status: "ready", last_index_status: "success", last_indexed_at: min(7000), chunks_count: 6 }));
out.push(`update public.ai_agent_versions set knowledge_source_ids = array[${materiais.map((m) => `'${m}'`).join(",")}]::uuid[] where id='${versao}';`);

const servicos = ([["Corte feminino", 60, 8000], ["Escova", 45, 6000], ["Coloração", 120, 18000], ["Hidratação", 50, 9000]] as const).map(([name, d, preco], i) =>
  ins("calendar_event_types", { id: id(), organization_id: ORG, name, slug: `servico-${i}`, category: "procedimento", duration_minutes: d, location_kind: "in_person", default_owner_user_id: DONA, default_price_cents: preco, minimum_notice_minutes: 0 }));
ins("attendant_availability", { id: id(), organization_id: ORG, user_id: DONA, is_available: true, schedule: { timezone: "America/Sao_Paulo", windows: [1, 2, 3, 4, 5, 6].map((dow) => ({ dow, start: "09:00", end: dow === 6 ? "17:00" : "19:00" })) } });

type Fala = [de: "C" | "IA" | "EU", texto: string];
const pessoas: Array<{ nome: string; etapa: number; valor: number; titulo: string; tags: string[]; quando: number; dono?: "eu" | "ia"; naoLidas?: number; falas: Fala[] }> = [
  { nome: "Júlia Andrade", etapa: 1, valor: 8000, titulo: "Corte feminino", tags: ["Instagram"], quando: 4, dono: "ia", naoLidas: 1, falas: [["C", "Oi! Vocês têm horário pra corte essa semana?"], ["IA", "Oi, Júlia! Tenho na quinta às 14h ou na sexta às 10h30. Qual fica melhor para você?"], ["C", "Quinta 14h. Quanto fica?"], ["IA", "O corte feminino é R$ 80,00, com lavagem. Posso confirmar quinta às 14h?"], ["C", "Pode sim!"]] },
  { nome: "Marina Lopes", etapa: 2, valor: 18000, titulo: "Coloração", tags: ["Indicação"], quando: 26, dono: "eu", falas: [["C", "Queria fazer uma coloração, mas fiz progressiva mês passado"], ["IA", "Obrigada por avisar, Marina! Como você fez química há pouco tempo, vou chamar a nossa equipe para avaliar com você."], ["EU", "Oi, Marina! Aqui é a Bia. Consegue mandar uma foto do cabelo na luz do dia?"], ["C", "Mando já já"]] },
  { nome: "Patrícia Gomes", etapa: 0, valor: 0, titulo: "Primeiro contato", tags: ["Anúncio"], quando: 41, naoLidas: 2, falas: [["C", "Boa tarde, vi o anúncio de vocês"], ["C", "Onde fica o salão?"]] },
  { nome: "Renata Dias", etapa: 2, valor: 9000, titulo: "Hidratação", tags: [], quando: 180, falas: [["C", "Marquei hidratação pra sábado, tá certo?"], ["IA", "Está sim, Renata: sábado às 11h. Te esperamos!"]] },
  { nome: "Carla Mendes", etapa: 3, valor: 14000, titulo: "Corte e escova", tags: ["Cliente fiel"], quando: 1500, falas: [["C", "Amei o resultado, obrigada!"], ["EU", "Que bom, Carla! Até a próxima 💜"]] },
  { nome: "Simone Prado", etapa: 4, valor: 6000, titulo: "Escova", tags: ["Cliente fiel"], quando: 2900, falas: [["IA", "Oi, Simone! Já faz 30 dias da sua última escova. Quer garantir um horário esta semana?"]] },
  { nome: "Aline Costa", etapa: 1, valor: 18000, titulo: "Coloração", tags: ["Instagram"], quando: 65, dono: "ia", falas: [["C", "Quanto custa pra pintar?"], ["IA", "A coloração é R$ 180,00, Aline. Você já fez alguma química nos últimos três meses?"]] },
  { nome: "Fernanda Reis", etapa: 0, valor: 0, titulo: "Primeiro contato", tags: [], quando: 300, falas: [["C", "Vocês abrem domingo?"], ["IA", "Domingo não abrimos, Fernanda. Atendemos de segunda a sábado. Quer que eu veja um horário?"]] },
];
pessoas.forEach((p, i) => {
  const contato = ins("contacts", { id: id(), organization_id: ORG, name: p.nome, display_name: p.nome, phone_number: `+551190000${String(1001 + i)}`, tags: p.tags, source: "whatsapp", last_activity_at: min(p.quando) });
  const conversa = ins("conversations", { id: id(), organization_id: ORG, contact_id: contato, channel_session_id: canal, channel: "whatsapp", status: p.dono === "eu" ? "claimed" : p.dono === "ia" ? "ai_handling" : "open", assignee_kind: p.dono === "eu" ? "user" : p.dono === "ia" ? "ai" : null, assigned_to_user_id: p.dono === "eu" ? DONA : null, active_ai_agent_id: p.dono === "ia" ? agente : null, last_message_at: min(p.quando), last_inbound_at: min(p.quando), last_message_preview: p.falas.at(-1)![1].slice(0, 90), unread_count_for_assignee: p.naoLidas ?? 0 });
  p.falas.forEach(([de, body], k) => {
    const t = min(p.quando + (p.falas.length - 1 - k) * 2);
    ins("messages", { id: id(), organization_id: ORG, conversation_id: conversa, contact_id: contato, channel_session_id: canal, direction: de === "C" ? "inbound" : "outbound", type: "text", body, status: de === "C" ? "received" : "read", sent_via: de === "C" ? "external_device" : de === "IA" ? "ai" : "crm", sent_by_user_id: de === "EU" ? DONA : null, external_id: id(), sent_at: t, created_at: t });
  });
  // A mensagem gravada mexe na conversa por gatilho: o estado do exemplo entra por cima.
  out.push(`update public.conversations set status='${p.dono === "eu" ? "claimed" : p.dono === "ia" ? "ai_handling" : "open"}', unread_count_for_assignee=${p.naoLidas ?? 0}, last_message_preview=${q(p.falas.at(-1)![1].slice(0, 90))}, last_message_at=${q(min(p.quando))} where id='${conversa}';`);
  const ganho = p.etapa === 3;
  ins("crm_leads", { id: id(), organization_id: ORG, pipeline_id: funil, stage_id: etapas[p.etapa], contact_id: contato, title: `${p.nome.split(" ")[0]}: ${p.titulo}`, value_cents: p.valor || null, currency: "BRL", position_in_stage: (i + 1) * 1000, status: ganho ? "won" : "open", closed_at: ganho ? min(p.quando) : null, tags: p.tags, stage_changed_at: min(p.quando), owner_kind: p.dono === "eu" ? "user" : p.dono === "ia" ? "ai" : null, owner_user_id: p.dono === "eu" ? DONA : null, owner_agent_id: p.dono === "ia" ? agente : null });
});
([["Renata: Hidratação", 3, 0, 11, 50], ["Júlia: Corte feminino", 0, 1, 14, 60], ["Marina: Coloração", 2, 2, 9, 120], ["Carla: Escova", 1, 0, 15, 45], ["Simone: Escova", 1, 3, 10, 45], ["Aline: Coloração", 2, 4, 13, 120]] as const).forEach(([title, s, d, h, dur]) =>
  ins("calendar_appointments", { id: id(), organization_id: ORG, event_type_id: servicos[s], owner_user_id: DONA, title, starts_at: dia(d, h), ends_at: `${dia(d, h)} + interval '${dur} minutes'`, status: "confirmed", location_kind: "in_person", source: "ui", created_by_kind: "user" }));

for (const [title, shortcut, body] of [["Endereço", "endereco", "Estamos na Rua das Flores, 100. Tem estacionamento ao lado."], ["Pedir foto", "foto", "Consegue mandar uma foto do cabelo na luz do dia? Assim eu avalio melhor."], ["Confirmar horário", "confirmar", "Passando para confirmar o seu horário de amanhã. Posso contar com você?"]])
  ins("message_templates", { id: id(), organization_id: ORG, title, shortcut, body });
for (const [codigo, nome, preco, qtd] of [["SH01", "Shampoo pós-química 300 ml", 5490, 12], ["MA01", "Máscara de hidratação 250 g", 7990, 8], ["OL01", "Óleo finalizador 60 ml", 4590, 15]])
  ins("catalog_products", { id: id(), organization_id: ORG, codigo, nome, categoria: "Revenda", preco_cents: preco, quantidade: qtd });
for (const [nome, descricao] of [["Recepção", "Marcação e dúvidas gerais"], ["Química e cor", "Avaliação de procedimento"], ["Financeiro", "Pagamentos e notas"]])
  ins("setores", { id: id(), organization_id: ORG, nome, descricao });
for (const [title, priority] of [["Ligar para a Marina sobre a coloração", "high"], ["Repor máscara de hidratação", "medium"], ["Postar o antes e depois da Carla", "low"]])
  ins("crm_tasks", { id: id(), organization_id: ORG, title, priority });
ins("webhook_sources", { id: id(), organization_id: ORG, name: "Formulário do site", path_token: id(), default_pipeline_id: funil, default_stage_id: etapas[0], last_received_at: min(600) });

const modelo = MODELOS_POR_NEGOCIO.find((m) => /cabele|sal[aã]o/i.test(`${m.id} ${m.nome}`)) ?? MODELOS_POR_NEGOCIO[0]!;
const grafo = montarIdeia(modelo, id);
const fluxo = ins("chatbot_flows", { id: "00000000-0000-4000-8000-00000000cb01", organization_id: ORG, name: "Menu do salão", description: "Recebe, mostra serviços e marca horário", is_active: true, status: "active" });
for (const n of grafo.nodes) ins("chatbot_nodes", { id: n.id, organization_id: ORG, flow_id: fluxo, node_type: n.type, pos_x: n.position.x, pos_y: n.position.y, data: n.data });
for (const e of grafo.edges) ins("chatbot_edges", { id: e.id, organization_id: ORG, flow_id: fluxo, source_node_id: e.source, target_node_id: e.target, source_handle: e.sourceHandle ?? null });

process.stdout.write(`begin;\n${out.join("\n")}\ncommit;\n`);
