/**
 * O que impede um fluxo de ser LIGADO. Rascunho pode ficar incompleto à
 * vontade; ligado, o motor responde a clientes de verdade — então o desenho
 * precisa ter por onde começar e cada passo precisa estar preenchido.
 * Mensagens escritas para quem monta o fluxo, não para quem programa.
 */
import { problemaDaRegex } from "./regex-segura";
import {
  ehTipoDePasso,
  lerConfig,
  lerConfigOuNada,
  metaDoPasso,
  problemaDaConfig,
  saidasDoPasso,
  type Grafo,
} from "./passos";
import { RETOMADAS_SEM_RESPOSTA_MAX } from "./motor";
import { linksDoTexto, linksQueBloqueiam } from "./links";
import { lerAgenda } from "./agenda";
import { problemaDaRegra, problemaDoValor } from "./regras";
import { ehSoUmaVariavel } from "@/lib/empresa/variaveis";
import { cabecalhoReservado, corpoPersonalizadoValido } from "./webhook-corpo";

/** Mandam mensagem e seguem em frente. */
const SO_MANDA = new Set([
  "enviar_mensagem", "enviar_oferta", "enviar_midia", "enviar_pagamento", "enviar_produto",
  "enviar_localizacao", "enviar_contato", "enviar_template",
]);
/** Mandam uma pergunta e ESPERAM: daí em diante a pessoa já respondeu. */
const PERGUNTA = new Set([
  "pedir_escolher", "pedir_digitar", "pedir_avaliacao", "pedir_feedback", "enviar_formulario",
  "agendar_horario", "reagendar_horario",
]);

/** Há caminho em que saem duas mensagens antes de a pessoa responder? */
function mandaDuasSemEsperar(grafo: Grafo, inicio: string): boolean {
  const porId = new Map(grafo.nodes.map((n) => [n.id, n]));
  const fila: [string, number][] = [[inicio, 0]];
  const vistos = new Set<string>();
  while (fila.length > 0) {
    const [id, enviadas] = fila.pop()!;
    const chave = `${id}:${enviadas}`;
    const no = porId.get(id);
    if (!no || vistos.has(chave)) continue;
    vistos.add(chave);
    const manda = SO_MANDA.has(String(no.type));
    const pergunta = PERGUNTA.has(String(no.type));
    if ((manda || pergunta) && enviadas > 0) return true;
    if (pergunta) continue;
    for (const e of grafo.edges) if (e.source === id) fila.push([e.target, enviadas + (manda ? 1 : 0)]);
  }
  return false;
}

export function problemasDoGrafo(grafo: Grafo): string[] {
  const problemas: string[] = [];
  const ids = new Set(grafo.nodes.map((n) => n.id));
  const inicios = grafo.nodes.filter((n) => n.type === "inicio_canal");
  const porAutomacao = grafo.nodes.filter(
    (n) => n.type === "inicio_automacao" || n.type === "inicio_manual" || n.type === "inicio_agente",
  );
  const pelaRede = grafo.nodes.filter((n) => n.type === "inicio_rede");

  if (inicios.length === 0 && porAutomacao.length === 0 && pelaRede.length === 0)
    problemas.push(
      'coloque o passo "Iniciar por um canal", "Iniciar por automação", "Iniciar manualmente" ou "Iniciar pelo agente de IA".',
    );
  for (const inicio of pelaRede) {
    if (!grafo.edges.some((e) => e.source === inicio.id && ids.has(e.target)))
      problemas.push('ligue o "Iniciar pelas redes sociais" ao primeiro passo do fluxo.');
    const c = lerConfig("inicio_rede", inicio.data);
    if (c.gatilho === "comentario" && c.publicacoes === "escolhidas" && c.publicacao_ids.length === 0)
      problemas.push('no "Iniciar pelas redes sociais", marque ao menos uma publicação ou escolha "Todas".');
    if (c.gatilho === "comentario" && c.publicacoes === "proxima" && !c.proxima_desde)
      problemas.push('no "Iniciar pelas redes sociais", escolha de novo "Só na próxima que eu publicar".');
    if (c.gatilho === "link" && !c.codigo)
      problemas.push('no "Iniciar pelas redes sociais", escreva o código do link.');
    if ((c.gatilho === "comentario" || c.gatilho === "ao_vivo") && mandaDuasSemEsperar(grafo, inicio.id))
      problemas.push(
        'quem comenta recebe uma mensagem só, até responder. Deixe uma mensagem no começo e faça dela uma pergunta ("Pedir para escolher" ou "Pedir para digitar").',
      );
  }
  for (const inicio of porAutomacao) {
    if (!grafo.edges.some((e) => e.source === inicio.id && ids.has(e.target)))
      problemas.push(
        inicio.type === "inicio_manual"
          ? 'ligue o "Iniciar manualmente" ao primeiro passo do fluxo.'
          : inicio.type === "inicio_agente"
            ? 'ligue o "Iniciar pelo agente de IA" ao primeiro passo do fluxo.'
            : 'ligue o "Iniciar por automação" ao primeiro passo do fluxo.',
      );
    // Sem o "quando abrir" o agente não tem como decidir a hora: ele leria só o
    // nome do fluxo, e nome de fluxo não é instrução.
    if (inicio.type === "inicio_agente" && !lerConfig("inicio_agente", inicio.data).quando_usar)
      problemas.push('no "Iniciar pelo agente de IA", escreva quando o agente deve abrir este fluxo.');
  }
  if (grafo.nodes.filter((n) => n.type === "inicio_agente").length > 1)
    problemas.push('use um só "Iniciar pelo agente de IA" por fluxo.');
  for (const inicio of inicios) {
    if (!grafo.edges.some((e) => e.source === inicio.id && ids.has(e.target)))
      problemas.push('ligue o "Iniciar por um canal" ao primeiro passo do fluxo.');
    const c = lerConfig("inicio_canal", inicio.data);
    if (c.gatilho === "palavra_chave" && c.palavras.length === 0)
      problemas.push('no "Iniciar por um canal", escreva ao menos uma palavra-chave.');
  }
  // Dois inícios que disputam a MESMA mensagem: só um atende, e a tela não
  // mostra qual. A palavra-chave vence o "toda conversa nova" (motor), então
  // o conflito real é entre dois gerais do mesmo número, ou a mesma palavra em
  // dois inícios do mesmo número.
  const lidos = inicios
    .map((n) => lerConfigOuNada("inicio_canal", n.data))
    .filter((c): c is NonNullable<typeof c> => c !== null);
  const mesmoNumero = (a: string | null, b: string | null) => a === null || b === null || a === b;
  const gerais = lidos.filter((c) => c.gatilho === "toda_conversa_nova");
  if (
    gerais.some((a, i) =>
      gerais.slice(i + 1).some((b) => mesmoNumero(a.channel_session_id, b.channel_session_id)),
    )
  )
    problemas.push(
      'há dois "Iniciar por um canal" em "toda conversa nova" para o mesmo número; só um atenderia. Apague um ou troque por palavra-chave.',
    );
  const chaves = lidos.filter((c) => c.gatilho === "palavra_chave");
  const norm = (p: string) =>
    p
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  for (let i = 0; i < chaves.length; i++)
    for (const b of chaves.slice(i + 1)) {
      if (!mesmoNumero(chaves[i]!.channel_session_id, b.channel_session_id)) continue;
      const repetida = chaves[i]!.palavras.find((p) => b.palavras.some((q) => norm(q) === norm(p)));
      if (repetida)
        problemas.push(
          `a palavra-chave "${repetida}" está em dois "Iniciar por um canal" do mesmo número; deixe em um só.`,
        );
    }

  for (const no of grafo.nodes) {
    if (!ehTipoDePasso(no.type)) {
      problemas.push("o fluxo tem um passo que não existe mais; apague-o.");
      continue;
    }
    const nome = metaDoPasso(no.type)?.nome ?? no.type;
    // Config fora do formato: o motor apara o excesso, mas ligado não pode
    // ficar — quem monta precisa ver o que foi cortado.
    const fora = problemaDaConfig(no.type, no.data);
    if (fora)
      problemas.push(
        fora.limite !== null
          ? `no passo "${nome}", o campo "${fora.campo}" passou do limite (máximo ${fora.limite}); encurte.`
          : `no passo "${nome}", o campo "${fora.campo}" está num formato que o passo não aceita; corrija.`,
      );
    switch (no.type) {
      case "enviar_mensagem": {
        const c = lerConfig("enviar_mensagem", no.data);
        const texto = c.texto;
        if (!texto) problemas.push(`escreva o texto do passo "${nome}".`);
        // Botão de link: endereço que abre página (ou vem de uma variável).
        if (c.botao_texto && !c.botao_url)
          problemas.push(`no passo "${nome}", escreva o endereço do botão de link.`);
        if (c.botao_url && !ehSoUmaVariavel(c.botao_url) && !/^https?:\/\/\S+$/i.test(c.botao_url))
          problemas.push(`no passo "${nome}", o endereço do botão precisa começar com https://.`);
        for (const l of linksQueBloqueiam(texto))
          problemas.push(
            `no passo "${nome}", o link ${l.link} não abre uma página; troque ou apague.`,
          );
        break;
      }
      case "enviar_oferta": {
        const texto = lerConfig("enviar_oferta", no.data).texto;
        if (!texto) problemas.push(`escreva a mensagem do passo "${nome}".`);
        for (const l of linksQueBloqueiam(texto))
          problemas.push(
            `no passo "${nome}", o link ${l.link} não abre uma página; troque ou apague.`,
          );
        break;
      }
      case "pedir_escolher":
        if (!lerConfig("pedir_escolher", no.data).pergunta)
          problemas.push(`escreva a pergunta do passo "${nome}".`);
        break;
      case "pedir_digitar": {
        const c = lerConfig("pedir_digitar", no.data);
        if (!c.pergunta) problemas.push(`escreva a pergunta do passo "${nome}".`);
        // Regra própria: só a que não pode travar o atendimento (regex-segura).
        c.opcoes.forEach((o, i) => {
          if (o.formato !== "regex") return;
          const problema = problemaDaRegex(o.regex);
          if (problema)
            problemas.push(`no passo "${nome}", opção ${i + 1} ("${o.nome}"): ${problema.charAt(0).toLowerCase()}${problema.slice(1)}`);
        });
        break;
      }
      case "mensagem_contem":
        if (lerConfig("mensagem_contem", no.data).palavras.length === 0)
          problemas.push(`escreva ao menos uma palavra no passo "${nome}".`);
        break;
      case "transferir_atendente": {
        const c = lerConfig("transferir_atendente", no.data);
        if (c.modo === "especifico" && !c.user_id)
          problemas.push(`escolha o atendente do passo "${nome}".`);
        if (c.modo === "variavel" && !c.variavel)
          problemas.push(`escreva a variável com o atendente no passo "${nome}".`);
        if (c.espera_minutos > 0 && !c.espera_mensagem)
          problemas.push(`escreva a mensagem de espera do passo "${nome}".`);
        break;
      }
      case "transferir_equipe": {
        const c = lerConfig("transferir_equipe", no.data);
        if (c.espera_minutos > 0 && !c.espera_mensagem)
          problemas.push(`escreva a mensagem de espera do passo "${nome}".`);
        break;
      }
      case "enviar_midia":
        if (!lerConfig("enviar_midia", no.data).storage_path)
          problemas.push(`escolha o arquivo do passo "${nome}".`);
        break;
      case "agendar_horario": {
        const c = lerConfig("agendar_horario", no.data);
        if (!c.event_type_id) problemas.push(`escolha o tipo de atendimento do passo "${nome}".`);
        if (!c.pergunta) problemas.push(`escreva a pergunta do passo "${nome}".`);
        break;
      }
      case "negocio_funil": {
        const c = lerConfig("negocio_funil", no.data);
        if (!c.pipeline_id || !c.stage_id)
          problemas.push(`escolha o funil e a etapa do passo "${nome}".`);
        break;
      }
      case "tem_etiqueta":
        if (lerConfig("tem_etiqueta", no.data).etiquetas.length === 0)
          problemas.push(`escreva ao menos uma etiqueta no passo "${nome}".`);
        break;
      case "setor_da_conversa":
        if (lerConfig("setor_da_conversa", no.data).setores.length === 0)
          problemas.push(`escolha ao menos um setor no passo "${nome}".`);
        break;
      case "canal_da_conversa":
        if (lerConfig("canal_da_conversa", no.data).canais.length === 0)
          problemas.push(`escolha ao menos um número no passo "${nome}".`);
        break;
      case "acionar_fluxo":
        if (!lerConfig("acionar_fluxo", no.data).flow_id)
          problemas.push(`escolha o fluxo do passo "${nome}".`);
        break;
      case "pedir_avaliacao":
        if (!lerConfig("pedir_avaliacao", no.data).pergunta)
          problemas.push(`escreva a pergunta do passo "${nome}".`);
        break;
      case "pedir_feedback":
        if (!lerConfig("pedir_feedback", no.data).pergunta)
          problemas.push(`escreva a pergunta do passo "${nome}".`);
        break;
      case "webhook": {
        const c = lerConfig("webhook", no.data);
        if (!c.url) problemas.push(`escreva o endereço do passo "${nome}".`);
        // Só https, e o servidor sem `{{variável}}`: em produção a chamada recusa
        // `http:` (assertSafeOutboundUrl), e um fluxo que liga com `http://` cai
        // em "Falhou" em todo disparo, sem chamar nada (auditoria funcional f01).
        else if (!/^https:\/\/[^\s/{}?#]+(?:[/?#]|$)/i.test(c.url))
          problemas.push(`o endereço do passo "${nome}" precisa começar com https://.`);
        const comCorpo = c.metodo === "POST" || c.metodo === "PUT" || c.metodo === "PATCH";
        if (comCorpo && c.corpo_modo === "personalizado" && !corpoPersonalizadoValido(c.corpo))
          problemas.push(
            `o corpo do passo "${nome}" não é um JSON válido. Escreva, por exemplo, {"nome": "{{nome}}"}.`,
          );
        for (const h of c.cabecalhos)
          if (cabecalhoReservado(h.nome))
            problemas.push(
              `no passo "${nome}", o cabeçalho "${h.nome}" é do sistema e não pode ser escrito; para chave de API use o campo Authorization.`,
            );
        break;
      }
      case "iniciar_followup":
        if (!lerConfig("iniciar_followup", no.data).pointer_id)
          problemas.push(`escolha o follow-up do passo "${nome}".`);
        break;
      case "criar_nota":
        if (!lerConfig("criar_nota", no.data).texto)
          problemas.push(`escreva o texto do passo "${nome}".`);
        break;
      case "campo_contato": {
        const c = lerConfig("campo_contato", no.data);
        if (c.campo === "personalizado" && !c.chave)
          problemas.push(`no passo "${nome}", dê um nome ao campo personalizado.`);
        if (!c.valor) problemas.push(`no passo "${nome}", escreva o valor a gravar.`);
        break;
      }
      case "definir_condicao": {
        const p = problemaDaRegra(lerConfig("definir_condicao", no.data).regra);
        if (p) problemas.push(`no passo "${nome}", ${p}.`);
        break;
      }
      case "condicao_campo_contato": {
        const p = problemaDaRegra({
          ...lerConfig("condicao_campo_contato", no.data).regra,
          fonte: "campo_contato",
        });
        if (p) problemas.push(`no passo "${nome}", ${p}.`);
        break;
      }
      case "multi_condicional":
        lerConfig("multi_condicional", no.data).regras.forEach((r, i) => {
          const p = problemaDaRegra(r);
          if (p) problemas.push(`no passo "${nome}", regra ${i + 1}: ${p}.`);
        });
        break;
      case "valor": {
        const p = problemaDoValor(lerConfig("valor", no.data));
        if (p) problemas.push(`no passo "${nome}", ${p}.`);
        break;
      }
      case "guardar_valor":
        if (!lerConfig("guardar_valor", no.data).valor)
          problemas.push(`no passo "${nome}", escreva o valor a guardar.`);
        break;
      case "aguardar_ate": {
        const c = lerConfig("aguardar_ate", no.data);
        if (c.quando === "data" && c.fonte_da_data === "fixa" && !c.data)
          problemas.push(`escolha a data do passo "${nome}".`);
        if (c.quando === "data" && c.fonte_da_data === "resposta" && !c.variavel)
          problemas.push(`no passo "${nome}", escreva o nome da resposta que tem a data.`);
        if (c.quando === "agenda") {
          const lida = lerAgenda(c.agenda);
          if (typeof lida === "string") problemas.push(`no passo "${nome}": ${lida}`);
        }
        break;
      }
      case "enviar_localizacao": {
        const c = lerConfig("enviar_localizacao", no.data);
        if (!c.endereco && (c.latitude === null || c.longitude === null))
          problemas.push(`escreva o endereço do passo "${nome}".`);
        break;
      }
      case "enviar_contato": {
        const c = lerConfig("enviar_contato", no.data);
        if (!c.nome || c.telefone.replace(/\D/g, "").length < 10)
          problemas.push(`escreva o nome e o telefone com DDD do passo "${nome}".`);
        break;
      }
      case "enviar_produto":
        if (!lerConfig("enviar_produto", no.data).produto_id)
          problemas.push(`escolha o produto do passo "${nome}".`);
        break;
      case "etapa_do_funil":
        if (!lerConfig("etapa_do_funil", no.data).pipeline_id)
          problemas.push(`escolha o funil do passo "${nome}".`);
        break;
      case "enviar_pagamento": {
        const c = lerConfig("enviar_pagamento", no.data);
        if (!c.link && !c.pix) problemas.push(`escreva o link ou o Pix do passo "${nome}".`);
        // O link inteiro numa variável ({{link_checkout}}) só existe na hora do
        // envio; escrito à mão, precisa ser endereço de página.
        if (c.link && !ehSoUmaVariavel(c.link)) {
          const [l] = linksDoTexto(c.link);
          if (
            !l ||
            l.link !== c.link ||
            l.problema === "malformado" ||
            l.problema === "protocolo_perigoso"
          )
            problemas.push(
              `no passo "${nome}", o link precisa começar com https:// (ou ser uma {{variavel}}).`,
            );
        }
        break;
      }
      case "enviar_template":
        if (!lerConfig("enviar_template", no.data).template_id)
          problemas.push(`escolha o modelo do passo "${nome}".`);
        break;
      case "enviar_formulario": {
        const c = lerConfig("enviar_formulario", no.data);
        c.perguntas.forEach((q, i) => {
          if (!q.pergunta) problemas.push(`no passo "${nome}", escreva a pergunta ${i + 1}.`);
        });
        const variaveis = c.perguntas.map((q) => q.variavel);
        if (new Set(variaveis).size !== variaveis.length)
          problemas.push(
            `no passo "${nome}", cada pergunta precisa guardar a resposta num nome diferente.`,
          );
        break;
      }
    }
  }

  // Círculo que manda mensagem sem parar em lugar nenhum: o motor só o corta no
  // teto de passos, dezenas de mensagens depois. É assim que se perde um número.
  const emCirculo = grafo.nodes.find(
    (n) =>
      PASSOS_QUE_ENVIAM.has(n.type) &&
      alcanca(
        grafo,
        grafo.edges.filter((e) => e.source === n.id).map((e) => e.target),
        (t) => PASSOS_QUE_PARAM.has(t),
      ).has(n.id),
  );
  if (emCirculo)
    problemas.push(
      `o passo "${metaDoPasso(emCirculo.type)?.nome ?? emCirculo.type}" volta para ele mesmo sem uma pergunta ou um "Aguardar" no meio: o contato receberia muitas mensagens de uma vez.`,
    );

  if (grafo.edges.some((e) => !ids.has(e.source) || !ids.has(e.target)))
    problemas.push("há uma ligação solta; desfaça e ligue de novo.");

  return [...new Set(problemas)];
}

/** Passos em que o fluxo PARA (resposta do contato ou relógio): cortam um círculo. */
const PASSOS_QUE_PARAM = new Set([
  "pedir_escolher",
  "pedir_digitar",
  "enviar_formulario",
  "agendar_horario",
  "reagendar_horario",
  "pedir_avaliacao",
  "pedir_feedback",
  "aguardar_intervalo",
  "aguardar_ate",
]);
const PASSOS_QUE_ENVIAM = new Set([
  "enviar_mensagem",
  "enviar_midia",
  "enviar_produto",
  "enviar_localizacao",
  "enviar_contato",
  "enviar_oferta",
  "enviar_pagamento",
  "enviar_template",
]);
/** Perguntas cujas saídas, soltas, deixam o contato sem resposta nenhuma. */
const PERGUNTAS_COM_CAMINHOS = new Set([
  "pedir_escolher",
  "pedir_digitar",
  "enviar_formulario",
  "agendar_horario",
  "reagendar_horario",
]);

/** Os passos a que se chega a partir de `de` sem atravessar um passo de `barreira`. */
function alcanca(grafo: Grafo, de: string[], barreira: (tipo: string) => boolean): Set<string> {
  const tipo = new Map(grafo.nodes.map((n) => [n.id, n.type]));
  const vistos = new Set<string>();
  const fila = [...de];
  while (fila.length > 0) {
    const id = fila.pop()!;
    if (vistos.has(id) || !tipo.has(id)) continue;
    vistos.add(id);
    if (barreira(tipo.get(id)!)) continue;
    for (const e of grafo.edges) if (e.source === id) fila.push(e.target);
  }
  return vistos;
}

/**
 * O que NÃO impede ligar, mas quem monta precisa saber: o desenho roda, só que
 * talvez não faça o que a pessoa imagina. A tela mostra ao ligar e ao publicar.
 */
export function avisosDoGrafo(grafo: Grafo): string[] {
  const avisos: string[] = [];
  const nome = (id: string) => {
    const tipo = grafo.nodes.find((n) => n.id === id)?.type ?? "";
    return metaDoPasso(tipo)?.nome ?? tipo;
  };

  for (const n of grafo.nodes) {
    if (!PERGUNTAS_COM_CAMINHOS.has(n.type) || !ehTipoDePasso(n.type)) continue;
    const semResposta = grafo.edges.filter((e) => e.source === n.id && e.sourceHandle === "sem_resposta");
    if (
      semResposta.length > 0 &&
      alcanca(
        grafo,
        semResposta.map((e) => e.target),
        (t) => PERGUNTAS_COM_CAMINHOS.has(t),
      ).has(n.id)
    )
      avisos.push(
        `sem resposta, o passo "${nome(n.id)}" volta a perguntar: o chatbot insiste no máximo ${RETOMADAS_SEM_RESPOSTA_MAX} vezes e depois fica só esperando.`,
      );
    const soltas = saidasDoPasso(n.type, n.data).filter(
      (s) =>
        s.id !== "proximo" &&
        s.id !== "sem_resposta" &&
        !grafo.edges.some((e) => e.source === n.id && e.sourceHandle === s.id),
    );
    if (soltas.length > 0)
      avisos.push(
        `no passo "${nome(n.id)}", ${soltas.length === 1 ? "a saída" : "as saídas"} ${soltas
          .map((s) => `"${s.rotulo}"`)
          .join(", ")} não ${soltas.length === 1 ? "leva" : "levam"} a passo nenhum: quem cair ali fica sem resposta do chatbot.`,
      );
  }
  return [...new Set(avisos)];
}
