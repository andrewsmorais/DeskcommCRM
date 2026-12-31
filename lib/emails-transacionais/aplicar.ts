/**
 * O miolo dos e-mails de relacionamento: dado um evento do `event_log`, decide,
 * reserva, monta e envia. Puro de provedor — banco, transporte e marca entram
 * por `deps`, e é por isso que `aplicar.test.ts` roda sem rede e sem banco.
 *
 * ── Três regras que valem mais que o texto ──────────────────────────────────
 *
 * 1. **O evento é um aviso, não uma prova.** `emit_event` é alcançável por
 *    qualquer usuário autenticado (`grant ... to authenticated`) e não confere
 *    a organização do chamador. Por isso o payload nunca decide NADA que mude
 *    para quem o e-mail vai ou o que ele afirma: o plano vem da assinatura
 *    lida no banco; o reembolso só sai se a assinatura está de fato
 *    `suspended`; e o destinatário tem de ser membro vivo DAQUELA organização.
 *    Um evento forjado, na pior hipótese, não produz e-mail nenhum.
 *
 * 2. **Uma vez só.** A reserva é uma linha em `transactional_email_log` com
 *    `unique (organization_id, dedupe_key)`, criada ANTES do envio. Reentrega
 *    do mesmo evento, dois drenos em paralelo ou uma queda entre enviar e
 *    gravar caem no `23505` e viram `skipped`. Se o envio FALHA, a reserva é
 *    devolvida e o evento volta para a fila: envio em dobro é pior que atraso.
 *
 * 3. **E-mail nunca trava o que o gerou.** Cadastro e pagamento já terminaram
 *    quando este código roda — ele consome a fila, não está no caminho deles.
 *    Instalação sem e-mail configurado devolve `skipped` e não reprocessa.
 */
import type { EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import type { MarcaDeSaida } from "@/lib/branding/saida";
import { escalaComProposta, limitesEfetivos, planoComercial, recursosDesligadosLidos } from "@/lib/billing/catalogo";
import { vencimentoDaDiferenca } from "@/lib/billing/troca-de-plano";
import { decidirEmailDePlano } from "@/lib/emails-transacionais/decisao";
import {
  comContato,
  montarBoasVindas,
  montarCancelamento,
  montarEscalaAtivo,
  montarPlanoContratado,
  montarPlanoMelhorado,
  montarPlanoReduzido,
  montarReembolso,
  montarTrocaAgendada,
  montarTrocaAguardandoPagamento,
  type CicloDeCobranca,
  type EmailMontado,
  type FormaDePagamento,
} from "@/lib/emails-transacionais/modelos";

export const EMAIL_TRANSACIONAL_HANDLER_KEY = "emails-transacionais.v1";

export const EVENTO_CONTA_CRIADA = "conta.criada";
/**
 * A página de vendas acabou de criar a conta: manda o link de confirmação na
 * hora. Antes ele só saía quando a pessoa abria a tela de entrada do CRM, e quem
 * fechava a página depois de comprar não recebia nada.
 */
export const EVENTO_CONTA_A_CONFIRMAR = "conta.a_confirmar";
export const EVENTO_PLANO_ALTERADO = "plano.alterado";
export const EVENTO_REEMBOLSO_CONFIRMADO = "reembolso.confirmado";
export const EVENTO_ASSINATURA_CANCELADA = "assinatura.cancelada";
/** A troca de plano que o cliente PEDIU (ainda não vale). Emitido pela rota da troca. */
export const EVENTO_TROCA_PEDIDA = "plano.troca_pedida";

export type TipoDeEmail =
  | "boas_vindas"
  | "plano_contratado"
  | "plano_melhorado"
  | "plano_reduzido"
  | "reembolso"
  | "cancelamento"
  | "escala_ativo"
  | "troca_agendada"
  | "troca_aguardando_pagamento"
  | "lembrete_vencimento"
  // Os avisos que dependem do tempo (`avisos-do-cliente.ts`).
  | "confirmar_email"
  | "pix_pendente"
  | "whatsapp_nao_conectado"
  | "teste_acabando"
  | "pagamento_recebido"
  | "pagamento_atrasado"
  /** Não é e-mail: registra o plano de uma mudança que não gera texto. */
  | "baseline";

export type Destinatario = {
  userId: string;
  email: string;
  nome: string | null;
  /** Conta da página de vendas que ainda não abriu o link de confirmação. */
  emailPendente?: boolean;
};

export type AssinaturaLida = {
  plan_type: string | null;
  status: string | null;
  billing_cycle: string | null;
  contracted_amount_cents: number | null;
  expires_at: string | null;
  current_period_end: string | null;
  limites_personalizados?: unknown;
  troca_plano?: string | null;
  troca_tipo?: string | null;
  troca_efetiva_em?: string | null;
  troca_valor_cents?: number | null;
  troca_link?: string | null;
  troca_pedida_em?: string | null;
  billing_type?: string | null;
  recursos_desligados?: unknown;
};

export interface DbDosEmails {
  /** Membro vivo da organização, ou o dono dela quando `userId` não vem. */
  destinatario(organizationId: string, userId: string | null): Promise<Destinatario | null>;
  assinatura(organizationId: string): Promise<AssinaturaLida | null>;
  /** O último plano dito à pessoa, ou registrado como base. */
  ultimoPlano(organizationId: string): Promise<string | null>;
  /** Já existe no livro um e-mail com esta chave? */
  jaEnviou(organizationId: string, dedupeKey: string): Promise<boolean>;
  reservar(entrada: {
    organizationId: string;
    tipo: TipoDeEmail;
    dedupeKey: string;
    planType: string | null;
    userId: string | null;
  }): Promise<"reservado" | "ja_registrado">;
  devolver(organizationId: string, dedupeKey: string): Promise<void>;
}

export type ResultadoDoEnvio = { ok: true } | { ok: false; error: string };

export interface DepsDosEmails {
  db: DbDosEmails;
  enviar(args: {
    to: string;
    subject: string;
    html: string;
    text: string;
    fromName: string;
    tipo: TipoDeEmail;
  }): Promise<ResultadoDoEnvio>;
  /** O link de confirmação. Sem `lembrete`, só sai se nunca saiu antes. */
  confirmarEmail(
    userId: string,
    opts?: { lembrete?: boolean },
  ): Promise<{ ok: true } | { ok: false; motivo: string }>;
  marca(organizationId: string): Promise<MarcaDeSaida>;
  /** Contatos de suporte da instalação; vazio = não aparece no e-mail. */
  contato(): Promise<{ email: string; whatsapp: string }>;
  urlDoApp: string;
  agora(): Date;
}

const RETENTATIVA_MS = 5 * 60_000;

function resultado(
  status: HandlerResult["status"],
  detail: string,
  deps?: DepsDosEmails,
): HandlerResult {
  return {
    consumer_key: EMAIL_TRANSACIONAL_HANDLER_KEY,
    status,
    detail,
    ...(status === "retry" && deps
      ? { retry_at: new Date(deps.agora().getTime() + RETENTATIVA_MS).toISOString() }
      : {}),
  };
}

function primeiroNome(nome: string | null): string | null {
  const n = nome?.trim().split(/\s+/)[0];
  return n ? n : null;
}

function ciclo(c: string | null): CicloDeCobranca | null {
  return c === "monthly" || c === "quarterly" || c === "yearly" ? c : null;
}

function forma(f: unknown): FormaDePagamento | null {
  return f === "PIX" || f === "CREDIT_CARD" || f === "BOLETO" ? f : null;
}

function texto(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

export async function aplicaEmailTransacional(
  deps: DepsDosEmails,
  row: EventRow,
): Promise<HandlerResult> {
  const org = row.organization_id;

  switch (row.event_type) {
    case EVENTO_CONTA_A_CONFIRMAR: {
      const quem = await deps.db.destinatario(org, texto(row.payload?.user_id));
      if (!quem) return resultado("skipped", "sem_destinatario");
      if (!quem.emailPendente) return resultado("skipped", "ja_confirmado");
      const r = await deps.confirmarEmail(quem.userId);
      if (r.ok) return resultado("ok", "confirmar_email");
      return r.motivo === "falha_no_envio"
        ? resultado("retry", r.motivo, deps)
        : resultado("skipped", r.motivo);
    }

    case EVENTO_CONTA_CRIADA: {
      const quem = await deps.db.destinatario(org, texto(row.payload?.user_id));
      if (!quem) return resultado("skipped", "sem_destinatario");
      const assinatura = await deps.db.assinatura(org);
      const status = assinatura?.status ?? "";
      const escolhido = assinatura ? planoComercial(assinatura.plan_type ?? "") : null;

      // Um e-mail só para quem escolheu um plano (decisão do dono, 25/12/2026).
      // Pagamento ainda não entrou (a reserva do checkout fica `suspended`, o Pix
      // fica `pending`): o e-mail único sai quando o plano ativar.
      if (escolhido && (status === "pending" || status === "suspended")) {
        return resultado("skipped", "aguardando_pagamento");
      }
      const ativo = status === "trialing" || status === "active";
      const comProposta =
        escolhido === "escala" && !!assinatura && planoCombinado(assinatura);
      if (escolhido && ativo && (await deps.db.ultimoPlano(org))) {
        return resultado("skipped", "ja_no_email_do_plano");
      }

      const marca = await deps.marca(org);
      // Escala por proposta tem números próprios: quem os conta é o `escala_ativo`.
      if (assinatura && escolhido && ativo && !comProposta) {
        return entregar(deps, {
          org,
          tipo: "plano_contratado",
          dedupeKey: "boas_vindas",
          planType: escolhido,
          quem,
          marca,
          montar: () =>
            montarPlanoContratado({
              marca,
              nome: primeiroNome(quem.nome),
              email: quem.email,
              plano: escolhido,
              urlDoApp: deps.urlDoApp,
              emTeste: status === "trialing",
              resumo: resumoDaAssinatura(assinatura),
            }),
        });
      }
      return entregar(deps, {
        org,
        tipo: "boas_vindas",
        dedupeKey: "boas_vindas",
        planType: null,
        quem,
        marca,
        montar: () =>
          montarBoasVindas({
            marca,
            nome: primeiroNome(quem.nome),
            emTeste: status === "trialing",
            temPlano: ["active", "past_due"].includes(status),
            urlDoApp: deps.urlDoApp,
          }),
      });
    }

    case EVENTO_PLANO_ALTERADO: {
      // O plano e o estado vêm do BANCO, nunca do payload (regra 1).
      const assinatura = await deps.db.assinatura(org);
      if (!assinatura || (assinatura.status !== "trialing" && assinatura.status !== "active")) {
        return resultado("skipped", "assinatura_nao_ativa");
      }
      const decisao = decidirEmailDePlano({
        plano: assinatura.plan_type,
        ultimoPlano: await deps.db.ultimoPlano(org),
        escalaComProposta:
          assinatura.plan_type === "escala" && planoCombinado(assinatura),
      });
      const dedupeKey = `plano:${row.id}`;

      if (!decisao.enviar) {
        if (decisao.registrar) {
          await deps.db.reservar({
            organizationId: org,
            tipo: "baseline",
            dedupeKey,
            planType: decisao.registrar,
            userId: null,
          });
        }
        return resultado("skipped", decisao.motivo);
      }

      const quem = await deps.db.destinatario(org, null);
      if (!quem) return resultado("skipped", "sem_destinatario");
      // Um e-mail de cada vez: primeiro o link de confirmação. Ao confirmar, a
      // conta emite `conta.criada`, e é ele que manda este mesmo e-mail do plano.
      if (decisao.tipo === "contratado" && quem.emailPendente) {
        return resultado("skipped", "aguardando_confirmacao_do_email");
      }
      const marca = await deps.marca(org);

      if (decisao.tipo === "escala_ativo") {
        // Sem valor nem próxima cobrança: o preço do Escala é combinado
        // (decisão do dono, 28/10/2026). Os números são os da proposta.
        const contato = await deps.contato();
        return entregar(deps, {
          org,
          tipo: "escala_ativo",
          dedupeKey,
          planType: "escala",
          quem,
          marca,
          montar: () =>
            montarEscalaAtivo({
              marca,
              nome: primeiroNome(quem.nome),
              limites: limitesEfetivos("escala", assinatura.limites_personalizados ?? null),
              desligados: recursosDesligadosLidos(assinatura.recursos_desligados),
              urlDoApp: deps.urlDoApp,
              contato,
            }),
        });
      }

      const plano = planoComercial(assinatura.plan_type ?? "");
      if (!plano) return resultado("skipped", "plano_desconhecido");
      const base = {
        marca,
        nome: primeiroNome(quem.nome),
        plano,
        urlDoApp: deps.urlDoApp,
        resumo: resumoDaAssinatura(assinatura),
      };
      const boasVindas =
        decisao.tipo === "contratado" && !(await deps.db.jaEnviou(org, "boas_vindas"));
      const tipo: TipoDeEmail =
        decisao.tipo === "contratado"
          ? "plano_contratado"
          : decisao.tipo === "melhorado"
            ? "plano_melhorado"
            : "plano_reduzido";
      return entregar(deps, {
        org,
        tipo,
        dedupeKey,
        planType: plano,
        quem,
        marca,
        montar: () =>
          decisao.tipo === "contratado"
            ? montarPlanoContratado({
                ...base,
                email: quem.email,
                boasVindas,
                emTeste: assinatura.status === "trialing",
              })
            : decisao.tipo === "melhorado"
              ? montarPlanoMelhorado({ ...base, anterior: decisao.anterior })
              : montarPlanoReduzido({ ...base, anterior: decisao.anterior }),
      });
    }

    case EVENTO_REEMBOLSO_CONFIRMADO: {
      // Só há reembolso se a assinatura foi mesmo suspensa pelo estorno (regra 1).
      const assinatura = await deps.db.assinatura(org);
      if (assinatura?.status !== "suspended")
        return resultado("skipped", "sem_estorno_na_assinatura");
      const quem = await deps.db.destinatario(org, null);
      if (!quem) return resultado("skipped", "sem_destinatario");
      const marca = await deps.marca(org);
      const valor = Number(row.payload?.value);
      return entregar(deps, {
        org,
        tipo: "reembolso",
        dedupeKey: `reembolso:${texto(row.payload?.payment_id) ?? row.id}`,
        planType: null,
        quem,
        marca,
        montar: () =>
          montarReembolso({
            marca,
            nome: primeiroNome(quem.nome),
            valorEmCentavos: Number.isFinite(valor) && valor > 0 ? Math.round(valor * 100) : null,
            forma: forma(row.payload?.billing_type),
          }),
      });
    }

    case EVENTO_ASSINATURA_CANCELADA: {
      // O estado vem do BANCO: só há cancelamento se a assinatura está mesmo
      // cancelada (regra 1 — um payload forjado não manda e-mail).
      const assinatura = await deps.db.assinatura(org);
      if (assinatura?.status !== "canceled") return resultado("skipped", "sem_cancelamento");
      const quem = await deps.db.destinatario(org, texto(row.payload?.user_id));
      if (!quem) return resultado("skipped", "sem_destinatario");
      const marca = await deps.marca(org);
      const contato = await deps.contato();
      const fim = dataOuNula(assinatura.current_period_end);
      return entregar(deps, {
        org,
        tipo: "cancelamento",
        // Um cancelamento por período pago: cancelar, voltar e cancelar de novo
        // são e-mails diferentes; a reentrega do mesmo evento não duplica.
        dedupeKey: `cancelamento:${fim ? fim.toISOString() : row.id}`,
        planType: null,
        quem,
        marca,
        montar: () =>
          montarCancelamento({
            marca,
            nome: primeiroNome(quem.nome),
            acessoAte: fim,
            urlDoApp: deps.urlDoApp,
            contato,
          }),
      });
    }

    case EVENTO_TROCA_PEDIDA: {
      // A troca e as datas vêm do BANCO, nunca do payload (regra 1): um evento
      // forjado só produz e-mail se a assinatura tem MESMO uma troca pedida.
      const assinatura = await deps.db.assinatura(org);
      const atual = planoComercial(assinatura?.plan_type ?? "");
      const novo = planoComercial(assinatura?.troca_plano ?? "");
      const tipoDaTroca = assinatura?.troca_tipo;
      const pedidaEm = texto(assinatura?.troca_pedida_em);
      if (!assinatura || !atual || !novo || atual === novo || !pedidaEm)
        return resultado("skipped", "sem_troca_pedida");
      const quem = await deps.db.destinatario(org, texto(row.payload?.user_id));
      if (!quem) return resultado("skipped", "sem_destinatario");
      const marca = await deps.marca(org);
      const base = {
        marca,
        nome: primeiroNome(quem.nome),
        atual,
        novo,
        ciclo: ciclo(assinatura.billing_cycle),
        urlDoApp: deps.urlDoApp,
      };

      if (tipoDaTroca === "downgrade") {
        const efetivaEm = dataOuNula(assinatura.troca_efetiva_em ?? null);
        if (!efetivaEm) return resultado("skipped", "sem_data_da_troca");
        return entregar(deps, {
          org,
          tipo: "troca_agendada",
          // Um aviso por pedido: pedir, desistir e pedir de novo são dois e-mails.
          dedupeKey: `troca_agendada:${pedidaEm}`,
          // `null`: o plano que VALE ainda é o atual; o histórico de planos não muda.
          planType: null,
          quem,
          marca,
          montar: () =>
            montarTrocaAgendada({
              ...base,
              efetivaEm,
              // Nada do payload entra no texto (regra 1): `emit_event` é
              // alcançável por qualquer membro, e um valor forjado sairia
              // escrito com a marca da empresa. O valor novo está na tela.
              novoValorDoCicloCents: null,
            }),
        });
      }
      if (tipoDaTroca === "upgrade") {
        const valor = assinatura.troca_valor_cents;
        if (typeof valor !== "number" || !Number.isInteger(valor) || valor <= 0)
          return resultado("skipped", "sem_valor_da_troca");
        return entregar(deps, {
          org,
          tipo: "troca_aguardando_pagamento",
          dedupeKey: `troca_pagamento:${pedidaEm}`,
          planType: null,
          quem,
          marca,
          montar: () =>
            montarTrocaAguardandoPagamento({
              ...base,
              valorCents: valor,
              vencimento: dataOuNula(
                vencimentoDaDiferenca(new Date(pedidaEm), assinatura.current_period_end),
              ),
              link: linkDePagamento(assinatura.troca_link ?? null),
            }),
        });
      }
      return resultado("skipped", "sem_troca_pedida");
    }

    default:
      return resultado("skipped", "evento_fora_do_escopo");
  }
}

/** Só um link https do próprio Asaas vira botão; qualquer outra coisa some. */
function linkDePagamento(v: string | null): string | null {
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return null;
    return u.hostname === "asaas.com" || u.hostname.endsWith(".asaas.com") ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * O Escala desta empresa foi combinado com o dono? Números próprios OU recursos
 * tirados da proposta (a mesma conta de `lib/billing.ts`): o e-mail do pacote
 * anunciaria o que o cliente não tem.
 */
function planoCombinado(a: AssinaturaLida): boolean {
  return (
    escalaComProposta(a.limites_personalizados ?? null) ||
    recursosDesligadosLidos(a.recursos_desligados).length > 0
  );
}

function resumoDaAssinatura(a: AssinaturaLida) {
  return {
    ciclo: ciclo(a.billing_cycle),
    valorEmCentavos: a.contracted_amount_cents,
    proximaCobranca: dataOuNula(a.expires_at ?? a.current_period_end),
    forma: forma(a.billing_type),
  };
}

function dataOuNula(v: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function entregar(
  deps: DepsDosEmails,
  a: {
    org: string;
    tipo: TipoDeEmail;
    dedupeKey: string;
    planType: string | null;
    quem: Destinatario;
    marca: MarcaDeSaida;
    montar: () => EmailMontado;
  },
): Promise<HandlerResult> {
  const reserva = await deps.db.reservar({
    organizationId: a.org,
    tipo: a.tipo,
    dedupeKey: a.dedupeKey,
    planType: a.planType,
    userId: a.quem.userId,
  });
  if (reserva === "ja_registrado") return resultado("skipped", "ja_enviado");

  const email = comContato(a.montar(), await deps.contato());
  const envio = await deps.enviar({
    to: a.quem.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
    fromName: a.marca.nome,
    tipo: a.tipo,
  });

  if (envio.ok) return resultado("ok", a.tipo);

  // Devolve a reserva em qualquer falha: sem isso o evento seguinte acharia o
  // e-mail "já enviado" e a pessoa nunca o receberia.
  await deps.db.devolver(a.org, a.dedupeKey);
  // Instalação sem e-mail configurado não é falha transitória: reprocessar a
  // cada rodada só encheria o dreno. O evento é consumido e o motivo fica claro.
  if (envio.error === "not_configured") return resultado("skipped", "email_nao_configurado");
  return resultado("retry", `envio_falhou:${envio.error}`, deps);
}
