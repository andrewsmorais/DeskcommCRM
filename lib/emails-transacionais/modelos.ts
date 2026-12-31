/**
 * Os cinco e-mails de relacionamento do produto, em PT-BR, sem React Email.
 * Devolvem `subject`/`html`/`text`. Estilo inline apenas (compatibilidade com
 * cliente de e-mail) e zero asset externo, como `lib/email/templates/invite.ts`.
 *
 *   1. boas-vindas   — a pessoa confirmou o cadastro (e-mail ou Google);
 *   2. plano ativo   — o plano foi contratado;
 *   3. plano melhor  — subiu de plano;
 *   4. plano menor   — desceu de plano;
 *   5. reembolso     — o estorno foi confirmado.
 *
 * ── De onde saem os números ─────────────────────────────────────────────────
 *
 * Quantidades vêm de `PLANOS_COMERCIAIS` (`lib/billing/catalogo.ts`), a MESMA
 * tabela que o CRM usa para barrar e que a página de vendas promete. O texto é
 * escrito à mão, mas nenhum número é digitado aqui: um e-mail que diz "4
 * números" para um plano que o CRM limita a 3 seria promessa quebrada por
 * escrito. `modelos.test.ts` confere os números contra o catálogo.
 *
 * ── A marca ─────────────────────────────────────────────────────────────────
 *
 * Entra resolvida (`marcaDaSaida`), como em todo e-mail do produto: o nome,
 * o logo e a cor são os da instalação, nunca digitados aqui.
 *
 * Desde 19/11/2026 os três planos se contratam pelo checkout, então o Escala
 * tem os mesmos e-mails dos outros. O e-mail "Escala ativado" ficou só para o
 * Escala com números COMBINADOS pelo dono da plataforma (proposta acima do
 * pacote base), que não passa pelo checkout.
 *
 * Mais dois avisam a TROCA pedida pelo cliente, antes de ela valer: a descida
 * agendada para o fim do período e a subida que espera o pagamento da diferença.
 */
import {
  PLANOS_COMERCIAIS,
  type LimiteDoPlano,
  type PlanoComercial,
  type RecursoDoPlano,
  planoInclui,
} from "@/lib/billing/catalogo";
import { NEUTROS_DE_SAIDA, type MarcaDeSaida } from "@/lib/branding/saida";
import { tagDeIdioma } from "@/lib/i18n/datas";
// Os textos destes e-mails são em português; a data segue o mesmo idioma.
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";

/** Os planos que têm e-mail: os três (o Escala também se contrata no checkout). */
export type PlanoComEmail = PlanoComercial;

export type EmailMontado = { subject: string; html: string; text: string };

export type CicloDeCobranca = "monthly" | "quarterly" | "yearly";

export type FormaDePagamento = "PIX" | "CREDIT_CARD" | "BOLETO";

const ROTULO_DO_CICLO: Record<CicloDeCobranca, string> = {
  monthly: "mensal",
  quarterly: "trimestral",
  yearly: "anual",
};

/** O que a pessoa lê sobre o que cada limite conta. */
const ROTULO_DO_LIMITE: Record<LimiteDoPlano, (n: number) => string> = {
  whatsapp: (n) => `${n} números de WhatsApp`,
  agentes_ia: (n) => (n === 1 ? "1 agente de IA, para atender e vender" : `${n} agentes de IA`),
  chatbots: (n) => (n === 1 ? "1 chatbot, para respostas rápidas e o suporte" : `${n} chatbots`),
  pipelines: (n) => `${n} funis de vendas`,
  usuarios: (n) => `${n} usuários na equipe`,
};

/** A ordem em que os limites aparecem, igual à dos cards da página de vendas. */
const ORDEM_DOS_LIMITES: readonly LimiteDoPlano[] = [
  "whatsapp",
  "agentes_ia",
  "chatbots",
  "pipelines",
  "usuarios",
];

/**
 * O que cada plano ACRESCENTA além dos números, escrito para quem não é técnico.
 * Cada linha aponta o recurso do catálogo que a sustenta: se o recurso mudar de
 * plano, `modelos.test.ts` reprova e o texto não fica afirmando o que o CRM não
 * entrega.
 */
const DESTAQUES: ReadonlyArray<{
  texto: string;
  recurso: RecursoDoPlano;
}> = [
  { texto: "Agendamentos", recurso: "agendamentos" },
  {
    texto: "Chatbot avançado: webhook, condições, espera e distribuição",
    recurso: "chatbot_avancado",
  },
  { texto: "Follow-up automático, que chama de volta quem sumiu", recurso: "follow_up" },
  { texto: "Agente que organiza o CRM sozinho", recurso: "organizar_crm" },
  { texto: "Comandas e propostas", recurso: "comandas_e_propostas" },
  { texto: "IA que responde nos grupos de WhatsApp", recurso: "ia_em_grupo" },
  {
    texto: "Automações que mandam e-mail, foto e aviso para a equipe",
    recurso: "automacoes_avancadas",
  },
  { texto: "Skills e processos para os agentes de IA", recurso: "skills" },
  { texto: "API e webhooks", recurso: "api" },
  { texto: "Relatórios completos e metas", recurso: "relatorios_completos" },
  {
    texto: "Distribuição de leads automática, por número e por time",
    recurso: "distribuicao_avancada",
  },
  {
    texto: "Permissões avançadas e telefone oculto para a equipe",
    recurso: "permissoes_avancadas",
  },
  { texto: "Logs e auditoria de tudo o que acontece no CRM", recurso: "auditoria" },
];

export function destaquesDoPlano(
  plano: PlanoComEmail,
  desligados: readonly RecursoDoPlano[] = [],
): string[] {
  return DESTAQUES.filter(
    (d) => planoInclui(plano, d.recurso) && !desligados.includes(d.recurso),
  ).map((d) => d.texto);
}

export function limitesDoPlano(plano: PlanoComEmail): string[] {
  const base = PLANOS_COMERCIAIS[plano];
  return ORDEM_DOS_LIMITES.map((chave) => ROTULO_DO_LIMITE[chave](base[chave]));
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatarReais(centavos: number): string {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatarData(data: Date): string {
  return data.toLocaleDateString(tagDeIdioma(IDIOMA_PADRAO), { timeZone: "America/Sao_Paulo" });
}

/**
 * O dia do vencimento é gravado em UTC (é o dia em que o Asaas cobra). No fuso
 * de Brasília o e-mail dizia a véspera.
 */
function formatarVencimento(data: Date): string {
  return data.toLocaleDateString(tagDeIdioma(IDIOMA_PADRAO), { timeZone: "UTC" });
}

/** Um bloco do corpo. O mesmo dado vira HTML e texto puro, sem duas verdades. */
type Bloco =
  | { tipo: "p"; texto: string }
  | { tipo: "forte"; texto: string }
  | { tipo: "lista"; itens: string[] }
  | { tipo: "resumo"; titulo: string; linhas: [string, string][] }
  | { tipo: "botao"; rotulo: string; url: string }
  | { tipo: "link"; antes: string; url: string }
  /** Passos numerados: o que fazer (em negrito) e uma frase de como fazer. */
  | { tipo: "passos"; itens: [string, string][] }
  /** Aviso pequeno e cinza: validade de link, "não foi você?". */
  | { tipo: "nota"; texto: string }
  | { tipo: "whatsapp"; numero: string };

/**
 * O quadro verde "chame no WhatsApp": número grande e botão que já abre a
 * conversa. Desenhado só com HTML, porque e-mail não carrega imagem de fora.
 */
function quadroDoWhatsapp(numero: string): string {
  const url = `https://wa.me/${escapeHtml(numero)}`;
  return `<div style="margin:24px 0;padding:18px 16px;background:#ecfdf3;border:1px solid #a6e9c0;border-radius:12px;text-align:center"><div style="font-size:14px;line-height:1.5;color:#14532d">Precisa de ajuda ou tem alguma dúvida? Chame a gente no WhatsApp</div><div style="font-size:22px;font-weight:700;margin:6px 0 12px;color:#14532d">${escapeHtml(whatsappLegivel(numero))}</div><a href="${url}" style="display:inline-block;padding:12px 24px;background:#25d366;color:#053d1d;border-radius:999px;text-decoration:none;font-weight:700;font-size:15px">&#128172; Falar no WhatsApp</a></div>`;
}

function whatsappEmTexto(numero: string): string {
  return `WhatsApp: ${whatsappLegivel(numero)} (https://wa.me/${numero})`;
}

type Corpo = {
  assunto: string;
  titulo: string;
  /** A linha cinza que a caixa de entrada mostra ao lado do assunto. */
  previa?: string;
  blocos: Bloco[];
};

function renderizar(marca: MarcaDeSaida, corpo: Corpo): EmailMontado {
  const logo = marca.logoUrl
    ? `<p style="margin:0 0 24px"><img src="${escapeHtml(marca.logoUrl)}" alt="${escapeHtml(marca.nome)}" height="40" style="height:40px;width:auto;max-width:200px;border:0;display:block"></p>`
    : `<p style="margin:0 0 20px;font-size:18px;font-weight:700;color:${marca.accent}">${escapeHtml(marca.nome)}</p>`;
  const previa = corpo.previa
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(corpo.previa)}</div>`
    : "";

  const html = corpo.blocos
    .map((b) => {
      switch (b.tipo) {
        case "p":
          return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6">${escapeHtml(b.texto)}</p>`;
        case "forte":
          return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6"><strong>${escapeHtml(b.texto)}</strong></p>`;
        case "lista":
          return `<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.7">${b.itens
            .map((i) => `<li>${escapeHtml(i)}</li>`)
            .join("")}</ul>`;
        case "resumo":
          return `<div style="margin:0 0 20px;padding:14px 16px;border:1px solid ${NEUTROS_DE_SAIDA.linha};border-radius:8px;font-size:14px;line-height:1.7"><div style="font-weight:600;margin-bottom:4px">${escapeHtml(b.titulo)}</div>${b.linhas
            .map(([k, v]) => `${escapeHtml(k)}: <strong>${escapeHtml(v)}</strong>`)
            .join("<br>")}</div>`;
        case "whatsapp":
          return quadroDoWhatsapp(b.numero);
        case "link":
          return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6">${escapeHtml(b.antes)}<br><a href="${escapeHtml(b.url)}">${escapeHtml(b.url)}</a></p>`;
        case "passos":
          return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 20px;border-collapse:collapse">${b.itens
            .map(
              ([oQue, como], i) =>
                `<tr><td style="width:40px;padding:0 0 14px;vertical-align:top"><div style="width:28px;height:28px;line-height:28px;border-radius:14px;background:${marca.accent};color:${marca.accentFg};text-align:center;font-size:14px;font-weight:700">${i + 1}</div></td><td style="padding:2px 0 14px;vertical-align:top;font-size:15px;line-height:1.5"><strong>${escapeHtml(oQue)}</strong><br>${escapeHtml(como)}</td></tr>`,
            )
            .join("")}</table>`;
        case "nota":
          return `<p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:${NEUTROS_DE_SAIDA.suave}">${escapeHtml(b.texto)}</p>`;
        case "botao":
          return `<p style="margin:24px 0"><a href="${escapeHtml(b.url)}" style="display:inline-block;padding:12px 24px;background:${marca.accent};color:${marca.accentFg};border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(b.rotulo)}</a></p>`;
      }
    })
    .join("\n    ");

  const emHtml = `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:0;background:${NEUTROS_DE_SAIDA.fundo};font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:${NEUTROS_DE_SAIDA.texto}">
  ${previa}
  <div style="max-width:560px;margin:0 auto;padding:24px 16px">
    ${logo}
    <div style="background:#ffffff;border:1px solid ${NEUTROS_DE_SAIDA.linha};border-radius:12px;padding:28px 24px 12px">
    <h1 style="font-size:22px;line-height:1.3;margin:0 0 16px;color:${NEUTROS_DE_SAIDA.texto}">${escapeHtml(corpo.titulo)}</h1>
    ${html}
    </div>
  </div>
</body>
</html>`;

  const text = [
    corpo.titulo,
    "",
    ...corpo.blocos.map((b) => {
      switch (b.tipo) {
        case "p":
        case "forte":
        case "nota":
          return b.texto;
        case "passos":
          return b.itens.map(([oQue, como], i) => `${i + 1}. ${oQue}\n${como}`).join("\n\n");
        case "lista":
          return b.itens.map((i) => `- ${i}`).join("\n");
        case "resumo":
          return [b.titulo, ...b.linhas.map(([k, v]) => `${k}: ${v}`)].join("\n");
        case "botao":
          return `${b.rotulo}: ${b.url}`;
        case "link":
          return `${b.antes}\n${b.url}`;
        case "whatsapp":
          return whatsappEmTexto(b.numero);
      }
    }),
  ].join("\n\n");

  return { subject: corpo.assunto, html: emHtml, text };
}

function saudacao(nome: string | null): string {
  return nome ? `Oi, ${nome}!` : "Oi!";
}

function assinatura(marca: MarcaDeSaida): Bloco {
  return { tipo: "p", texto: `Equipe ${marca.nome}` };
}

// ── Rodapé de contato ───────────────────────────────────────────────────────

/**
 * Põe "fale com a gente" no fim de qualquer e-mail montado. Os contatos vêm da
 * configuração da instalação (SUPPORT_WHATSAPP / SUPPORT_EMAIL): sem nada
 * configurado, o e-mail sai como estava. Quem já traz o WhatsApp no corpo não
 * o repete. Os e-mails de LGPD não passam por aqui, de propósito.
 */
export function comContato(
  email: EmailMontado,
  contato: { email: string; whatsapp: string },
): EmailMontado {
  const { whatsapp, email: endereco } = contato;
  if (!whatsapp && !endereco) return email;
  if (whatsapp && email.text.includes(`wa.me/${whatsapp}`)) return email;

  const linhasTexto: string[] = ["Ficou com alguma dúvida ou precisa de ajuda? Fale com a gente:"];
  let interior = "";
  if (whatsapp) {
    linhasTexto.push(whatsappEmTexto(whatsapp));
    interior += quadroDoWhatsapp(whatsapp);
  }
  if (endereco) {
    linhasTexto.push(`E-mail: ${endereco}`);
    const abre = whatsapp
      ? "Se preferir, escreva para"
      : "Ficou com alguma dúvida ou precisa de ajuda? Escreva para";
    interior += `<div style="font-size:13px;line-height:1.7;text-align:center;color:${NEUTROS_DE_SAIDA.suave}">${abre} <a href="mailto:${escapeHtml(endereco)}">${escapeHtml(endereco)}</a></div>`;
  }
  const bloco = `<div style="max-width:560px;margin:0 auto;padding:0 16px 32px">${interior}</div>`;
  return {
    subject: email.subject,
    html: email.html.replace("</body>", () => `${bloco}\n</body>`),
    text: `${email.text}\n\n${linhasTexto.join("\n")}`,
  };
}

// ── 0. Confirmar o e-mail (conta criada pela página de vendas) ──────────────

export type ContextoDaConfirmacao = {
  marca: MarcaDeSaida;
  nome: string | null;
  /** O e-mail do cadastro, para a pessoa conferir se digitou certo. */
  email: string;
  url: string;
  /** O endereço do sistema, para a pessoa voltar depois que sair. */
  urlDoApp: string;
};

/** Ver `lib/auth/email-a-confirmar.ts`. */
export function montarConfirmacaoDeEmail(ctx: ContextoDaConfirmacao): EmailMontado {
  const { marca } = ctx;
  return renderizar(marca, {
    assunto: `${ctx.nome ? `${ctx.nome}, confirme` : "Confirme"} seu e-mail para entrar no ${marca.nome}`,
    titulo: "Parabéns pelo seu cadastro!",
    previa: "Falta só um clique para liberar a sua conta.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Sua conta no ${marca.nome} foi criada. Falta só confirmar que este e-mail é seu para liberar a entrada.`,
      },
      { tipo: "resumo", titulo: "Seu cadastro", linhas: [["E-mail", ctx.email]] },
      { tipo: "botao", rotulo: "Confirmar meu e-mail", url: ctx.url },
      {
        tipo: "link",
        antes: "Depois de confirmar, é por este endereço que você entra. Guarde:",
        url: `${ctx.urlDoApp}/login`,
      },
      {
        tipo: "nota",
        texto: "O link vale por 48 horas. Se ele vencer, entre no sistema e peça outro.",
      },
      {
        tipo: "nota",
        texto:
          "Não foi você que criou esta conta? Ignore este e-mail: sem a confirmação, ninguém entra com ele.",
      },
      assinatura(marca),
    ],
  });
}

const PASSOS_PARA_COMECAR: [string, string][] = [
  ["Conecte o seu WhatsApp", "Leia um QR code com o celular, igual ao WhatsApp Web."],
  [
    "Crie o seu agente de IA ou chatbot",
    "Conte como é o seu negócio, o que você vende e como gosta de atender.",
  ],
  ["Teste antes de ligar", "Use o botão Testar e só ligue para os clientes quando gostar do resultado."],
];

// ── 1. Boas-vindas ──────────────────────────────────────────────────────────

export type ContextoDasBoasVindas = {
  marca: MarcaDeSaida;
  nome: string | null;
  /** A organização já tem uma assinatura em teste (veio pela página de vendas). */
  emTeste: boolean;
  /** Já escolheu o plano (comprou pagando na hora): não mandar "escolha o seu plano". */
  temPlano?: boolean;
  urlDoApp: string;
};

export function montarBoasVindas(ctx: ContextoDasBoasVindas): EmailMontado {
  const { marca } = ctx;
  return renderizar(marca, {
    assunto: `Bem-vindo ao ${marca.nome}${ctx.nome ? `, ${ctx.nome}` : ""} 👋`,
    titulo: `Bem-vindo ao ${marca.nome}${ctx.nome ? `, ${ctx.nome}` : ""}`,
    previa: "Sua conta está pronta. Veja os 3 passos para começar.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto:
          "Que bom ter você com a gente. Sua conta está pronta para ter agentes de IA e chatbots atendendo no seu WhatsApp, a qualquer hora.",
      },
      // Teste grátis é só no cartão de crédito; quem pagou na hora já tem plano.
      ...(ctx.temPlano && !ctx.emTeste
        ? []
        : ([
            {
              tipo: "p",
              texto: ctx.emTeste
                ? "Você tem 7 dias grátis para conhecer tudo com calma. Nesse tempo, nenhuma cobrança."
                : "Escolha o seu plano para começar. No cartão de crédito, os primeiros 7 dias são grátis.",
            },
          ] as Bloco[])),
      { tipo: "botao", rotulo: `Entrar no ${marca.nome}`, url: `${ctx.urlDoApp}/app` },
      { tipo: "forte", texto: "Para começar, são 3 passos:" },
      { tipo: "passos", itens: PASSOS_PARA_COMECAR },
      {
        tipo: "p",
        texto:
          "Se travar em qualquer passo, é só responder este e-mail. Quem lê é gente de verdade, e a gente te ajuda.",
      },
      { tipo: "p", texto: "Um abraço," },
      assinatura(marca),
    ],
  });
}

// ── 2. Plano contratado ─────────────────────────────────────────────────────

export type ResumoDaAssinatura = {
  ciclo: CicloDeCobranca | null;
  valorEmCentavos: number | null;
  proximaCobranca: Date | null;
  /** Pix ou cartão, como a assinatura foi feita. Sem o dado, a linha não aparece. */
  forma?: FormaDePagamento | null;
};

function linhasDoResumo(plano: PlanoComEmail, r: ResumoDaAssinatura): [string, string][] {
  const linhas: [string, string][] = [
    ["Plano", `${PLANOS_COMERCIAIS[plano].nome}${r.ciclo ? ` (${ROTULO_DO_CICLO[r.ciclo]})` : ""}`],
  ];
  if (r.valorEmCentavos !== null) linhas.push(["Valor", formatarReais(r.valorEmCentavos)]);
  if (r.forma === "PIX") linhas.push(["Forma de pagamento", "Pix"]);
  if (r.forma === "CREDIT_CARD") linhas.push(["Forma de pagamento", "Cartão de crédito"]);
  if (r.proximaCobranca) linhas.push(["Próxima cobrança", formatarVencimento(r.proximaCobranca)]);
  return linhas;
}

export type ContextoDoPlano = {
  marca: MarcaDeSaida;
  nome: string | null;
  plano: PlanoComEmail;
  resumo: ResumoDaAssinatura;
  urlDoApp: string;
};

/** A lista completa (18 itens) empurrava os passos para fora da tela do celular. */
const MAXIMO_DE_DESTAQUES = 4;

/**
 * O e-mail ÚNICO de quem escolheu um plano: boas-vindas e plano juntos (decisão
 * do dono, 25/12/2026: nada de dois e-mails dizendo a mesma coisa). Quem já
 * tinha recebido as boas-vindas sem plano (`boasVindas: false`) recebe só a
 * parte do plano.
 */
export function montarPlanoContratado(
  ctx: ContextoDoPlano & { emTeste?: boolean; boasVindas?: boolean; email?: string | null },
): EmailMontado {
  const { marca, plano } = ctx;
  const nomeDoPlano = PLANOS_COMERCIAIS[plano].nome;
  const boasVindas = ctx.boasVindas ?? true;
  const emTeste = ctx.emTeste ?? false;
  const comNome = ctx.nome ? `, ${ctx.nome}` : "";
  const situacao = emTeste
    ? `Seu teste grátis do plano ${nomeDoPlano} começou`
    : `Seu plano ${nomeDoPlano} está ativo`;
  const linhas = linhasDoResumo(plano, ctx.resumo).map(([rotulo, valor]): [string, string] =>
    emTeste && rotulo === "Próxima cobrança" ? ["Primeira cobrança", valor] : [rotulo, valor],
  );

  const parabens = `você escolheu o plano ${nomeDoPlano}`;
  const destaques = destaquesDoPlano(plano);
  return renderizar(marca, {
    assunto: boasVindas
      ? `Bem-vindo${comNome}! ${situacao}`
      : `Parabéns${comNome}, ${parabens}`,
    titulo: `Parabéns, ${parabens}!`,
    previa: "Veja o resumo do seu plano e os primeiros passos.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: boasVindas
          ? `Que bom ter você com a gente. ${situacao}.`
          : `Obrigado por escolher o ${marca.nome}. ${situacao}.`,
      },
      {
        tipo: "resumo",
        titulo: "Resumo da sua assinatura",
        linhas: [
          ...linhas,
          ...(ctx.email ? ([["E-mail de acesso", ctx.email]] as [string, string][]) : []),
        ],
      },
      {
        tipo: "p",
        texto: emTeste
          ? `Você tem 7 dias grátis para conhecer tudo com calma. ${
              ctx.resumo.proximaCobranca
                ? `Se não quiser continuar, cancele antes de ${formatarVencimento(ctx.resumo.proximaCobranca)} e nada é cobrado.`
                : "Nesse tempo, nenhuma cobrança."
            }`
          : "Se nos primeiros 7 dias você sentir que não é para você, devolvemos 100% do valor, sem precisar explicar o motivo.",
      },
      { tipo: "botao", rotulo: `Entrar no ${marca.nome}`, url: `${ctx.urlDoApp}/app` },
      ...(boasVindas
        ? ([
            { tipo: "forte", texto: "Para começar, são 3 passos:" },
            { tipo: "passos", itens: PASSOS_PARA_COMECAR },
          ] as Bloco[])
        : []),
      { tipo: "forte", texto: `O que vem no seu plano ${nomeDoPlano}:` },
      {
        tipo: "lista",
        itens: [
          ...limitesDoPlano(plano),
          ...destaques.slice(0, MAXIMO_DE_DESTAQUES),
          ...(destaques.length > MAXIMO_DE_DESTAQUES
            ? ["E os outros recursos do plano, já liberados na sua conta"]
            : []),
        ],
      },
      { tipo: "p", texto: "Conte com a gente," },
      assinatura(marca),
    ],
  });
}

// ── 3 e 4. Mudança de plano ─────────────────────────────────────────────────

export type ContextoDaMudanca = ContextoDoPlano & { anterior: PlanoComEmail };

/** "De 2 para 4 números de WhatsApp" para cada limite que cresceu. */
function limitesQueCresceram(de: PlanoComEmail, para: PlanoComEmail): string[] {
  const a = PLANOS_COMERCIAIS[de];
  const b = PLANOS_COMERCIAIS[para];
  const nome: Record<LimiteDoPlano, string> = {
    whatsapp: "números de WhatsApp",
    agentes_ia: "agentes de IA",
    chatbots: "chatbots",
    pipelines: "funis",
    usuarios: "usuários",
  };
  return ORDEM_DOS_LIMITES.filter((k) => b[k] > a[k]).map(
    (k) => `De ${a[k]} para ${b[k]} ${nome[k]}`,
  );
}

function destaquesNovos(de: PlanoComEmail, para: PlanoComEmail): string[] {
  return DESTAQUES.filter((d) => planoInclui(para, d.recurso) && !planoInclui(de, d.recurso)).map(
    (d) => d.texto,
  );
}

function destaquesPerdidos(de: PlanoComEmail, para: PlanoComEmail): string[] {
  return destaquesNovos(para, de);
}

export function montarPlanoMelhorado(ctx: ContextoDaMudanca): EmailMontado {
  const { marca, plano } = ctx;
  const nomeDoPlano = PLANOS_COMERCIAIS[plano].nome;
  const ganhos = [
    ...limitesQueCresceram(ctx.anterior, plano),
    ...destaquesNovos(ctx.anterior, plano),
  ];
  return renderizar(marca, {
    assunto: `Você subiu para o ${nomeDoPlano}! Veja o que acabou de liberar 🚀`,
    titulo: `Você subiu para o ${nomeDoPlano}`,
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Que notícia boa: o seu negócio está crescendo, e o ${marca.nome} cresceu junto. Seu plano agora é o ${nomeDoPlano}, e tudo já está liberado, sem precisar fazer nada.`,
      },
      { tipo: "forte", texto: "O que você ganhou:" },
      { tipo: "lista", itens: ganhos },
      {
        tipo: "p",
        texto:
          ctx.anterior === "essencial"
            ? "Por onde começar: que tal ligar o follow-up automático? Ele chama de volta quem perguntou o preço e sumiu, e costuma ser o recurso que mais recupera venda. Com mais agentes e chatbots, você também pode dedicar cada um a um número e a um tipo de conversa."
            : "Por onde começar: com mais números, agentes e chatbots, dedique cada um a um tipo de conversa, para cada cliente cair direto com quem deve atender.",
      },
      { tipo: "resumo", titulo: "Sua assinatura agora", linhas: linhasDoResumo(plano, ctx.resumo) },
      { tipo: "botao", rotulo: "Explorar os novos recursos", url: `${ctx.urlDoApp}/app` },
      { tipo: "p", texto: "Obrigado por continuar com a gente," },
      assinatura(marca),
    ],
  });
}

export function montarPlanoReduzido(ctx: ContextoDaMudanca): EmailMontado {
  const { marca, plano } = ctx;
  const nomeDoPlano = PLANOS_COMERCIAIS[plano].nome;
  const perdidos = destaquesPerdidos(ctx.anterior, plano);
  return renderizar(marca, {
    assunto: `Seu plano mudou para ${nomeDoPlano}, e está tudo certo`,
    titulo: `Seu plano mudou para ${nomeDoPlano}`,
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Recebemos a mudança do seu plano para o ${nomeDoPlano}. Cada negócio tem o seu momento, e o importante é o ${marca.nome} caber direitinho no seu.`,
      },
      {
        tipo: "forte",
        texto:
          "Primeiro, o mais importante: você não perde nada. Seus contatos, conversas, funis, agentes, chatbots e usuários continuam exatamente onde estão. Nada é apagado.",
      },
      { tipo: "forte", texto: `O que muda daqui para frente: o ${nomeDoPlano} permite` },
      { tipo: "lista", itens: limitesDoPlano(plano) },
      {
        tipo: "p",
        texto:
          "Para ter mais agentes, chatbots, funis, números ou usuários do que isso, é só subir de plano de novo, quando quiser.",
      },
      ...(perdidos.length > 0
        ? ([
            {
              tipo: "p",
              texto: "Estes recursos deixam de estar disponíveis para criar novos fluxos:",
            },
            { tipo: "lista", itens: perdidos },
          ] as Bloco[])
        : []),
      { tipo: "resumo", titulo: "Sua assinatura agora", linhas: linhasDoResumo(plano, ctx.resumo) },
      {
        tipo: "p",
        texto:
          "E quando quiser voltar a crescer, é um clique: tudo o que você já construiu estará esperando por você.",
      },
      { tipo: "botao", rotulo: "Ver o meu plano", url: `${ctx.urlDoApp}/app/settings/billing` },
      { tipo: "p", texto: "Qualquer dúvida, é só responder este e-mail." },
      assinatura(marca),
    ],
  });
}

// ── 6. Escala ativado ───────────────────────────────────────────────────────

export type ContextoDoEscala = {
  marca: MarcaDeSaida;
  nome: string | null;
  /** Os números da proposta (`limitesEfetivos("escala", …)`), nunca o pacote base cru. */
  limites: Record<LimiteDoPlano, number>;
  /** O que o dono tirou da proposta (0607). */
  desligados?: readonly RecursoDoPlano[];
  urlDoApp: string;
  /** Contatos da instalação; vazio = a linha não aparece. */
  contato: { email: string; whatsapp: string };
};

/** "5512981667389" → "(12) 98166-7389"; outros formatos voltam com "+". */
function whatsappLegivel(d: string): string {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${d}`;
}

export function montarEscalaAtivo(ctx: ContextoDoEscala): EmailMontado {
  const { marca, limites } = ctx;
  const plural = (n: number, um: string, varios: string) =>
    n === 1 ? `1 ${um}` : `${n} ${varios}`;
  const contatos = ctx.contato.email ? [`E-mail: ${ctx.contato.email}`] : [];

  return renderizar(marca, {
    assunto: `${ctx.nome ? `${ctx.nome}, o` : "O"} seu Escala está no ar 🚀`,
    titulo: "Parabéns, você escolheu o plano Escala!",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto:
          "Que alegria ter você no Escala ❤️ A proposta que combinamos já está liberada na sua conta.",
      },
      { tipo: "forte", texto: "O que você tem a partir de hoje" },
      {
        tipo: "lista",
        itens: [
          plural(limites.whatsapp, "número de WhatsApp", "números de WhatsApp"),
          `${plural(limites.agentes_ia, "agente de IA", "agentes de IA")} e ${plural(limites.chatbots, "chatbot", "chatbots")}, trabalhando juntos no atendimento`,
          plural(limites.pipelines, "funil de vendas", "funis de vendas"),
          plural(limites.usuarios, "usuário na equipe", "usuários na equipe"),
        ],
      },
      ...((ctx.desligados ?? []).length > 0
        ? [{ tipo: "lista" as const, itens: destaquesDoPlano("escala", ctx.desligados) }]
        : [
            {
              tipo: "p" as const,
              texto:
                "E todos os recursos continuam com você: follow-up automático, agente que organiza o CRM, IA nos grupos, automações, distribuição de leads, permissões, auditoria, API, webhooks e relatórios completos.",
            },
          ]),
      {
        tipo: "p",
        texto:
          "Se a operação crescer e precisar de mais números, agentes, chatbots ou pessoas, é só falar com a gente que ajustamos a proposta.",
      },
      ...(contatos.length > 0 ? [{ tipo: "lista" as const, itens: contatos }] : []),
      ...(ctx.contato.whatsapp
        ? [{ tipo: "whatsapp" as const, numero: ctx.contato.whatsapp }]
        : []),
      { tipo: "botao", rotulo: `Abrir o ${marca.nome}`, url: `${ctx.urlDoApp}/app` },
      { tipo: "p", texto: "Um abraço, e vamos escalar juntos 🚀" },
      assinatura(marca),
    ],
  });
}

// ── 7 e 8. Troca pedida, ainda não valendo ──────────────────────────────────

export type ContextoDaTrocaPedida = {
  marca: MarcaDeSaida;
  nome: string | null;
  /** O plano que vale hoje. */
  atual: PlanoComEmail;
  /** O plano pedido. */
  novo: PlanoComEmail;
  ciclo: CicloDeCobranca | null;
  urlDoApp: string;
};

/** DESCIDA agendada: vale no fim do período já pago, e nada muda até lá. */
export function montarTrocaAgendada(
  ctx: ContextoDaTrocaPedida & {
    /** Quando a troca passa a valer (fim do período pago). */
    efetivaEm: Date;
    /** O valor do ciclo a partir dali, em centavos. */
    novoValorDoCicloCents: number | null;
  },
): EmailMontado {
  const { marca } = ctx;
  const nomeAtual = PLANOS_COMERCIAIS[ctx.atual].nome;
  const nomeNovo = PLANOS_COMERCIAIS[ctx.novo].nome;
  // A data da troca é o DIA da renovação (gravada à meia-noite UTC); formatada
  // no fuso de São Paulo, apareceria um dia antes do que o Asaas mostra.
  const data = ctx.efetivaEm.toLocaleDateString(tagDeIdioma(IDIOMA_PADRAO), { timeZone: "UTC" });
  const perdidos = destaquesPerdidos(ctx.atual, ctx.novo);
  const linhas: [string, string][] = [
    ["Plano até lá", nomeAtual],
    [
      "Plano a partir de " + data,
      `${nomeNovo}${ctx.ciclo ? ` (${ROTULO_DO_CICLO[ctx.ciclo]})` : ""}`,
    ],
  ];
  if (ctx.novoValorDoCicloCents !== null)
    linhas.push(["Próximas cobranças", formatarReais(ctx.novoValorDoCicloCents)]);
  return renderizar(marca, {
    assunto: `Sua troca para o ${nomeNovo} está agendada para ${data}`,
    titulo: `Troca para o ${nomeNovo} agendada`,
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Recebemos o seu pedido para mudar para o ${nomeNovo}. Você já pagou o período atual, então até ${data} continua tudo como está, com todos os recursos do ${nomeAtual}.`,
      },
      {
        tipo: "p",
        texto: `Em ${data} o plano passa a ser o ${nomeNovo}, e a próxima cobrança já vem com o valor dele. Nenhum dado é apagado: contatos, conversas, funis, agentes e chatbots continuam onde estão.`,
      },
      ...(perdidos.length > 0
        ? ([
            { tipo: "forte", texto: `O que o ${nomeNovo} não inclui:` },
            { tipo: "lista", itens: perdidos },
          ] as Bloco[])
        : []),
      { tipo: "resumo", titulo: "Como fica", linhas },
      {
        tipo: "p",
        texto:
          "Mudou de ideia? Até essa data, é só abrir Plano e cobrança e desistir da troca. Nada muda.",
      },
      { tipo: "botao", rotulo: "Ver o meu plano", url: `${ctx.urlDoApp}/app/settings/billing` },
      { tipo: "p", texto: "Qualquer dúvida, é só responder este e-mail." },
      assinatura(marca),
    ],
  });
}

/** SUBIDA que espera o pagamento da diferença proporcional. */
export function montarTrocaAguardandoPagamento(
  ctx: ContextoDaTrocaPedida & {
    valorCents: number;
    /** O dia em que a cobrança vence (perto da renovação, menos de 2 dias). */
    vencimento?: Date | null;
    /** O link de pagamento do Asaas (já validado como https por quem chama). */
    link: string | null;
  },
): EmailMontado {
  const { marca } = ctx;
  const nomeNovo = PLANOS_COMERCIAIS[ctx.novo].nome;
  const ganhos = [
    ...limitesQueCresceram(ctx.atual, ctx.novo),
    ...destaquesNovos(ctx.atual, ctx.novo),
  ];
  return renderizar(marca, {
    assunto: `Falta só um passo para o ${nomeNovo}`,
    titulo: `Sua subida para o ${nomeNovo}`,
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Recebemos o seu pedido para subir para o ${nomeNovo}. Como você já pagou o período atual, cobramos só a diferença proporcional aos dias que faltam: ${formatarReais(ctx.valorCents)}.`,
      },
      {
        tipo: "p",
        texto: `Assim que o pagamento for confirmado, o plano novo libera sozinho, sem você precisar fazer nada. ${
          ctx.vencimento
            ? `A cobrança vence em ${formatarVencimento(ctx.vencimento)}; se`
            : "Se"
        } não for paga, você continua no plano de hoje.`,
      },
      ...(ganhos.length > 0
        ? ([
            { tipo: "forte", texto: "O que você vai ganhar:" },
            { tipo: "lista", itens: ganhos },
          ] as Bloco[])
        : []),
      ...(ctx.link
        ? ([{ tipo: "botao", rotulo: "Pagar a diferença", url: ctx.link }] as Bloco[])
        : ([
            {
              tipo: "p",
              texto: "O link de pagamento está em Plano e cobrança, dentro do CRM.",
            },
            {
              tipo: "botao",
              rotulo: "Abrir Plano e cobrança",
              url: `${ctx.urlDoApp}/app/settings/billing`,
            },
          ] as Bloco[])),
      { tipo: "p", texto: "Qualquer dúvida, é só responder este e-mail." },
      assinatura(marca),
    ],
  });
}

// ── 5. Reembolso ────────────────────────────────────────────────────────────

export type ContextoDoReembolso = {
  marca: MarcaDeSaida;
  nome: string | null;
  valorEmCentavos: number | null;
  forma: FormaDePagamento | null;
};

/** Os prazos são os da página de reembolso do site, seção 3. */
const PRAZO_DA_FORMA: Record<FormaDePagamento, string> = {
  PIX: "Pix: na mesma conta de origem, em até 2 dias úteis.",
  CREDIT_CARD:
    "Cartão de crédito: pedimos o estorno à operadora em até 3 dias úteis. A partir daí, quem decide a data é o seu cartão. Normalmente aparece na fatura atual ou na seguinte, o que pode levar de 30 a 60 dias.",
  BOLETO:
    "Boleto: devolvemos por Pix ou transferência para uma conta no seu nome, em até 5 dias úteis depois de recebermos os dados bancários.",
};

export function montarReembolso(ctx: ContextoDoReembolso): EmailMontado {
  const { marca } = ctx;
  const valor = ctx.valorEmCentavos !== null ? formatarReais(ctx.valorEmCentavos) : null;
  const formas: FormaDePagamento[] = ctx.forma ? [ctx.forma] : ["PIX", "CREDIT_CARD"];
  const boleto = formas.includes("BOLETO");
  return renderizar(marca, {
    assunto: `Seu reembolso está confirmado${ctx.nome ? `, ${ctx.nome}` : ""}. Pode ficar tranquilo 💜`,
    titulo: "Seu reembolso está confirmado",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Seu pedido de reembolso foi confirmado, e ${valor ? `o valor de ${valor}` : "o valor pago"} vai voltar para você. Sem letra miúda e sem burocracia. Foi isso que prometemos, e é isso que estamos fazendo.`,
      },
      { tipo: "forte", texto: "Quando o dinheiro cai:" },
      { tipo: "lista", itens: formas.map((f) => PRAZO_DA_FORMA[f]) },
      ...(boleto
        ? ([
            {
              tipo: "p",
              texto:
                "Para o boleto, responda este e-mail com os dados de uma conta no seu nome para fazermos a devolução.",
            },
          ] as Bloco[])
        : []),
      {
        tipo: "p",
        texto:
          "Se algo não sair como descrito acima, responda este e-mail que a gente resolve pessoalmente. Atendemos de segunda a sexta, das 9h às 18h.",
      },
      {
        tipo: "p",
        texto:
          "Sentimos muito que desta vez não tenha dado certo, de verdade. Se puder nos contar em uma linha o que faltou, isso nos ajuda muito a melhorar.",
      },
      {
        tipo: "p",
        texto: `E as portas ficam abertas. Quando quiser voltar, o ${marca.nome} vai estar aqui.`,
      },
      { tipo: "p", texto: "Com carinho," },
      assinatura(marca),
    ],
  });
}

// ── 6. Cancelamento ─────────────────────────────────────────────────────────

export type ContextoDoCancelamento = {
  marca: MarcaDeSaida;
  nome: string | null;
  /** Até quando o acesso segue valendo; null = acabou agora (ou não se sabe). */
  acessoAte: Date | null;
  urlDoApp: string;
  contato: { email: string; whatsapp: string };
};

export function montarCancelamento(ctx: ContextoDoCancelamento): EmailMontado {
  const { marca } = ctx;
  const contatos = ctx.contato.email ? [`E-mail: ${ctx.contato.email}`] : [];
  const aindaVale = ctx.acessoAte !== null && ctx.acessoAte.getTime() > Date.now();
  return renderizar(marca, {
    assunto: `Seu cancelamento foi confirmado${ctx.nome ? `, ${ctx.nome}` : ""}`,
    titulo: "Seu cancelamento foi confirmado",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto:
          "Cancelamos a renovação da sua assinatura, como você pediu. Não haverá novas cobranças.",
      },
      {
        tipo: "p",
        texto:
          aindaVale && ctx.acessoAte
            ? `Você continua com acesso completo até ${formatarData(ctx.acessoAte)}, que é o fim do período que já foi pago.`
            : "O seu acesso foi encerrado.",
      },
      {
        tipo: "p",
        texto:
          "Os seus dados ficam guardados. Se quiser voltar, é só escolher um plano de novo e tudo estará onde você deixou.",
      },
      {
        tipo: "p",
        texto:
          "Se o motivo foi algo que não funcionou como esperado, nos conte em uma linha: responder este e-mail já nos ajuda a melhorar.",
      },
      ...(contatos.length > 0 ? [{ tipo: "lista" as const, itens: contatos }] : []),
      ...(ctx.contato.whatsapp
        ? [{ tipo: "whatsapp" as const, numero: ctx.contato.whatsapp }]
        : []),
      { tipo: "botao", rotulo: `Abrir o ${marca.nome}`, url: `${ctx.urlDoApp}/app` },
      { tipo: "p", texto: "Obrigado por ter estado com a gente 💜" },
      assinatura(marca),
    ],
  });
}

// ── Aviso de vencimento (só Pix) ────────────────────────────────────────────

/**
 * No cartão a cobrança é automática; no Pix a pessoa precisa pagar. Três avisos,
 * só enquanto não paga: 7 dias antes, 5 dias antes e no dia (decisão do dono,
 * 29/12/2026).
 */
export function montarLembreteDeVencimento(ctx: {
  marca: MarcaDeSaida;
  nome: string | null;
  plano: PlanoComEmail;
  diasQueFaltam: number;
  vencimento: Date;
  valorEmCentavos: number | null;
  linkDePagamento: string;
}): EmailMontado {
  const nomeDoPlano = PLANOS_COMERCIAIS[ctx.plano].nome;
  const hoje = ctx.diasQueFaltam <= 0;
  const quando = hoje
    ? "vence hoje"
    : ctx.diasQueFaltam === 1
      ? "vence amanhã"
      : `vence em ${ctx.diasQueFaltam} dias`;
  const titulo = `Seu plano ${nomeDoPlano} ${quando}`;
  const linhas: [string, string][] = [["Plano", nomeDoPlano]];
  if (ctx.valorEmCentavos !== null) linhas.push(["Valor", formatarReais(ctx.valorEmCentavos)]);
  linhas.push(["Vencimento", formatarVencimento(ctx.vencimento)]);
  linhas.push(["Forma de pagamento", "Pix"]);
  return renderizar(ctx.marca, {
    assunto: titulo,
    titulo,
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: hoje
          ? "Hoje é o último dia. Pague o Pix para o seu atendimento não parar."
          : "Você paga por Pix, então a renovação não é automática. Pague até o vencimento para o seu atendimento não parar.",
      },
      { tipo: "resumo", titulo: "Sua renovação", linhas },
      { tipo: "botao", rotulo: "Pagar com Pix", url: ctx.linkDePagamento },
      { tipo: "p", texto: "Já pagou? Então está tudo certo e pode ignorar este e-mail." },
      assinatura(ctx.marca),
    ],
  });
}

// ── Avisos que dependem do tempo (`avisos-do-cliente.ts`) ───────────────────

/** Comprou no Pix, gerou o código e não pagou. */
export function montarPixPendente(ctx: ContextoDoPlano & { link: string }): EmailMontado {
  const nomeDoPlano = PLANOS_COMERCIAIS[ctx.plano].nome;
  return renderizar(ctx.marca, {
    assunto: `${ctx.nome ? `${ctx.nome}, falta` : "Falta"} só o Pix para liberar o seu plano ${nomeDoPlano}`,
    titulo: "Falta só o Pix",
    previa: "Seu cadastro está guardado. É só pagar para começar.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Você escolheu o plano ${nomeDoPlano} e gerou um Pix, mas o pagamento ainda não chegou. Assim que ele entrar, o seu acesso é liberado sozinho.`,
      },
      {
        tipo: "resumo",
        titulo: "Seu pedido",
        linhas: linhasDoResumo(ctx.plano, { ...ctx.resumo, proximaCobranca: null }),
      },
      { tipo: "botao", rotulo: "Pagar com Pix", url: ctx.link },
      {
        tipo: "p",
        texto:
          "Ficou com alguma dúvida antes de pagar? Chame a gente. E se nos primeiros 7 dias você sentir que não é para você, devolvemos 100% do valor.",
      },
      { tipo: "nota", texto: "Já pagou? Então está tudo certo e pode ignorar este e-mail." },
      assinatura(ctx.marca),
    ],
  });
}

/** Dois dias de conta e nenhum número conectado: é onde a maioria trava. */
export function montarWhatsappNaoConectado(ctx: ContextoDoPlano): EmailMontado {
  const { marca } = ctx;
  return renderizar(marca, {
    assunto: `${ctx.nome ? `${ctx.nome}, falta` : "Falta"} conectar o seu WhatsApp`,
    titulo: "Falta conectar o seu WhatsApp",
    previa: "É só ler um QR code com o celular.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto:
          "Sua conta está pronta, mas ainda não tem nenhum WhatsApp conectado. É ele que faz o seu agente de IA ou chatbot começar a atender.",
      },
      {
        tipo: "passos",
        itens: [
          [`Entre no ${marca.nome}`, "Use o botão abaixo, de preferência no computador."],
          ["Abra Conexões e clique em Conectar novo WhatsApp", "Um QR code aparece na tela."],
          [
            "Leia o código com o celular",
            "No WhatsApp, abra Aparelhos conectados e toque em Conectar um aparelho.",
          ],
        ],
      },
      { tipo: "botao", rotulo: "Conectar meu WhatsApp", url: `${ctx.urlDoApp}/app` },
      { tipo: "p", texto: "Travou em algum passo? Chame a gente que ajudamos você a conectar." },
      assinatura(marca),
    ],
  });
}

/** Só cartão: a primeira cobrança é automática, então ela é avisada antes. */
export function montarTesteAcabando(ctx: ContextoDoPlano): EmailMontado {
  const nomeDoPlano = PLANOS_COMERCIAIS[ctx.plano].nome;
  const quando = ctx.resumo.proximaCobranca ? formatarVencimento(ctx.resumo.proximaCobranca) : null;
  return renderizar(ctx.marca, {
    assunto: `Seu teste grátis termina${quando ? ` em ${quando}` : " em breve"}`,
    titulo: "Seu teste grátis está terminando",
    previa: "Veja o que acontece depois do teste.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Seus 7 dias grátis do plano ${nomeDoPlano} estão chegando ao fim. Para continuar, você não precisa fazer nada: a primeira cobrança é feita no seu cartão${quando ? ` em ${quando}` : ""}, e tudo segue funcionando.`,
      },
      {
        tipo: "resumo",
        titulo: "Sua assinatura",
        linhas: linhasDoResumo(ctx.plano, ctx.resumo).map(([rotulo, valor]): [string, string] =>
          rotulo === "Próxima cobrança" ? ["Primeira cobrança", valor] : [rotulo, valor],
        ),
      },
      {
        tipo: "p",
        texto: `Não quer continuar? Cancele em Plano e cobrança${quando ? ` antes de ${quando}` : ""} e nada é cobrado.`,
      },
      {
        tipo: "botao",
        rotulo: "Ver o meu plano",
        url: `${ctx.urlDoApp}/app/settings/billing`,
      },
      assinatura(ctx.marca),
    ],
  });
}

/** O recibo de cada renovação e da primeira cobrança depois do teste. */
export function montarPagamentoRecebido(
  ctx: ContextoDoPlano & {
    /** Descida agendada paga adiantada: o pagamento já é do plano que vem. */
    valeAPartirDe?: Date | null;
  },
): EmailMontado {
  const nomeDoPlano = PLANOS_COMERCIAIS[ctx.plano].nome;
  return renderizar(ctx.marca, {
    assunto: `Pagamento confirmado: plano ${nomeDoPlano}`,
    titulo: "Recebemos o seu pagamento",
    previa: "Está tudo certo com a sua assinatura.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: ctx.valeAPartirDe
          ? `Seu pagamento foi confirmado. Ele já é do plano ${nomeDoPlano}, que passa a valer em ${formatarVencimento(ctx.valeAPartirDe)}. Até lá, nada muda, e você não precisa fazer nada.`
          : `Seu pagamento foi confirmado e o plano ${nomeDoPlano} continua ativo. Você não precisa fazer nada.`,
      },
      {
        tipo: "resumo",
        titulo: "Resumo do pagamento",
        linhas: linhasDoResumo(ctx.plano, ctx.resumo),
      },
      {
        tipo: "botao",
        rotulo: "Ver o meu plano",
        url: `${ctx.urlDoApp}/app/settings/billing`,
      },
      { tipo: "p", texto: "Obrigado por continuar com a gente," },
      assinatura(ctx.marca),
    ],
  });
}

/** Cartão recusado, ou Pix que venceu sem pagamento. */
export function montarPagamentoAtrasado(
  ctx: ContextoDoPlano & { nuncaPagou: boolean; link: string },
): EmailMontado {
  const nomeDoPlano = PLANOS_COMERCIAIS[ctx.plano].nome;
  const pix = ctx.resumo.forma === "PIX";
  const primeiroPix = pix && ctx.nuncaPagou;
  return renderizar(ctx.marca, {
    assunto: primeiroPix
      ? `Seu Pix do plano ${nomeDoPlano} venceu`
      : `Não recebemos o pagamento do seu plano ${nomeDoPlano}`,
    titulo: primeiroPix ? "Seu Pix venceu" : "Seu pagamento não foi concluído",
    previa: primeiroPix
      ? "Ainda dá tempo de liberar o seu plano."
      : "Regularize para o seu atendimento não ficar parado.",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: primeiroPix
          ? `O Pix do plano ${nomeDoPlano} venceu sem pagamento, então o seu acesso ainda não foi liberado. Se ainda quiser começar, é só pagar pelo botão abaixo.`
          : pix
            ? `O Pix da renovação do seu plano ${nomeDoPlano} venceu e o pagamento não chegou. Pague pelo botão abaixo para o seu atendimento não ficar parado.`
            : ctx.resumo.forma === "CREDIT_CARD"
              ? `Tentamos cobrar o plano ${nomeDoPlano} no seu cartão e não deu certo. Pode ser limite, cartão vencido ou uma recusa do banco. Pague pelo botão abaixo para o seu atendimento não ficar parado.`
              : `A fatura do seu plano ${nomeDoPlano} venceu e o pagamento não chegou. Pague pelo botão abaixo para o seu atendimento não ficar parado.`,
      },
      {
        tipo: "resumo",
        titulo: "O que falta pagar",
        linhas: linhasDoResumo(ctx.plano, { ...ctx.resumo, proximaCobranca: null }),
      },
      { tipo: "botao", rotulo: "Pagar agora", url: ctx.link },
      {
        tipo: "p",
        texto:
          "Assim que o pagamento entrar, tudo é liberado sozinho. Seus contatos, conversas e agentes continuam guardados.",
      },
      { tipo: "nota", texto: "Já pagou? Então está tudo certo e pode ignorar este e-mail." },
      assinatura(ctx.marca),
    ],
  });
}

// ── Acesso do cliente com plano sob medida ──────────────────────────────────

/**
 * O e-mail que o cliente recebe quando o dono monta o plano dele no painel: o que
 * ele tem e o botão para criar a senha. A senha é sempre criada por ele.
 */
export function montarAcessoSobMedida(ctx: {
  marca: MarcaDeSaida;
  nome: string | null;
  limites: Record<LimiteDoPlano, number>;
  desligados: readonly RecursoDoPlano[];
  extras: readonly string[];
  numeroDoAgente: string | null;
  linkDoAcesso: string;
  validade: Date;
  /** Valor e fatura, só quando a cobrança é pelo Asaas. */
  cobranca: { valorEmCentavos: number; vencimento: Date; link: string | null } | null;
}): EmailMontado {
  const { marca } = ctx;
  return renderizar(marca, {
    assunto: `Seu acesso ao ${marca.nome} está pronto`,
    titulo: "Seu plano personalizado está pronto!",
    blocos: [
      { tipo: "p", texto: saudacao(ctx.nome) },
      {
        tipo: "p",
        texto: `Montamos um plano para você no ${marca.nome}. Falta só criar a sua senha: clique no botão e escolha "Ainda não tenho conta". Se você já tem conta com este e-mail, é só entrar.`,
      },
      { tipo: "botao", rotulo: "Acessar minha conta", url: ctx.linkDoAcesso },
      { tipo: "p", texto: `O link vale até ${formatarVencimento(ctx.validade)}.` },
      { tipo: "forte", texto: "O que vem no seu plano" },
      {
        tipo: "lista",
        itens: [
          ...ORDEM_DOS_LIMITES.map((c) => ROTULO_DO_LIMITE[c](ctx.limites[c])),
          ...destaquesDoPlano("escala", ctx.desligados),
          ...ctx.extras,
        ],
      },
      {
        tipo: "p",
        texto: ctx.numeroDoAgente
          ? `Depois de entrar, conecte o WhatsApp ${whatsappLegivel(`55${ctx.numeroDoAgente}`)} lendo o QR code com o celular desse número.`
          : "Depois de entrar, conecte o seu WhatsApp lendo o QR code com o celular.",
      },
      ...(ctx.cobranca
        ? [
            {
              tipo: "resumo" as const,
              titulo: "Sua assinatura",
              linhas: [
                ["Valor", `${formatarReais(ctx.cobranca.valorEmCentavos)} por mês`],
                ["Primeiro vencimento", formatarVencimento(ctx.cobranca.vencimento)],
                ["Forma de pagamento", "Pix"],
              ] as [string, string][],
            },
            ...(ctx.cobranca.link
              ? [{ tipo: "botao" as const, rotulo: "Pagar com Pix", url: ctx.cobranca.link }]
              : []),
          ]
        : []),
      assinatura(marca),
    ],
  });
}
