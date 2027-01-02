/**
 * Transforma o que a plataforma de fora respondeu em "ocupado das X às Y". Puro, sem rede.
 *
 * Só início, fim e um código saem daqui: nome do cliente, serviço e observação da outra
 * plataforma nunca são guardados.
 */
import ICAL from "ical.js";

import { instanteDe } from "@/lib/agenda/fuso";
import type { Leitura } from "./schema";

export type Ocupacao = { id: string; inicio: string; fim: string };
export type Lido = { ocupacoes: Ocupacao[]; canceladas: string[] };
export class FormatoInesperado extends Error {}

const MINUTO = 60_000;
const TETO = 5000;

/** `a.b.0.c` num JSON. Vazio = o próprio valor. */
export function noCaminho(dado: unknown, caminho: string): unknown {
  if (!caminho) return dado;
  return caminho.split(".").reduce<unknown>((v, parte) => {
    if (v === null || typeof v !== "object") return undefined;
    return Object.prototype.hasOwnProperty.call(v, parte) ? (v as Record<string, unknown>)[parte] : undefined;
  }, dado);
}

function textoDe(item: unknown, campo: string): string {
  return campo
    .split("+")
    .map((c) => noCaminho(item, c.trim()))
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map(String)
    .join(" ")
    .trim();
}

/** Datas como os sistemas daqui escrevem. Sem fuso escrito, vale o da empresa. */
export function lerData(texto: string, fuso: string): Date | null {
  const t = texto.trim();
  if (!t) return null;
  if (/^\d{10}$/.test(t)) return new Date(Number(t) * 1000);
  if (/^\d{13}$/.test(t)) return new Date(Number(t));
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(t);
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(?:[T ,]+(\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(t);
  if (iso?.[6]) {
    const zona = iso[6].toUpperCase() === "Z" ? "Z" : iso[6].replace(/^(.\d{2}):?(\d{2})$/, "$1:$2");
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T${(iso[4] ?? "0").padStart(2, "0")}:${iso[5] ?? "00"}:00${zona}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const p = iso
    ? { ano: +iso[1]!, mes: +iso[2]!, dia: +iso[3]!, hora: +(iso[4] ?? 0), minuto: +(iso[5] ?? 0) }
    : br
      ? { ano: +br[3]!, mes: +br[2]!, dia: +br[1]!, hora: +(br[4] ?? 0), minuto: +(br[5] ?? 0) }
      : null;
  if (!p || p.mes < 1 || p.mes > 12 || p.dia < 1 || p.dia > 31 || p.hora > 23 || p.minuto > 59) return null;
  return instanteDe(p, fuso);
}

/** A lista (ou o item único) que a API ou o aviso trouxe. */
export function lerJson(corpo: unknown, l: Leitura, fuso: string): Lido {
  const alvo = noCaminho(corpo, l.lista);
  const itens = Array.isArray(alvo) ? alvo : alvo && typeof alvo === "object" && !l.lista ? [alvo] : null;
  if (!itens) throw new FormatoInesperado("Não achei a lista de agendamentos na resposta.");
  const liberam = new Set(l.cancelado.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  const ocupacoes: Ocupacao[] = [];
  const canceladas: string[] = [];
  let semData = 0;
  for (const item of itens.slice(0, TETO)) {
    const codigo = l.id ? textoDe(item, l.id) : "";
    if (l.situacao && liberam.has(textoDe(item, l.situacao).toLowerCase())) {
      if (codigo) canceladas.push(codigo);
      continue;
    }
    const inicio = lerData(textoDe(item, l.inicio), fuso);
    let fim = l.fim ? lerData(textoDe(item, l.fim), fuso) : null;
    if (!inicio || (l.fim && !fim)) {
      semData++;
      continue;
    }
    fim ??= new Date(inicio.getTime() + l.duracao_min * MINUTO);
    if (fim <= inicio) {
      semData++;
      continue;
    }
    ocupacoes.push({
      id: (codigo || `${inicio.toISOString()}/${fim.toISOString()}`).slice(0, 300),
      inicio: inicio.toISOString(),
      fim: fim.toISOString(),
    });
  }
  // Um item ilegível já basta para recusar: ignorá-lo deixaria livre um horário tomado.
  if (semData) throw new FormatoInesperado("Não consegui entender a data de início ou de fim dos agendamentos.");
  return { ocupacoes, canceladas };
}

function fusoExiste(f: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: f });
    return true;
  } catch {
    return false;
  }
}

/** Um calendário .ics, com os que se repetem abertos dentro do período. */
export function lerIcal(texto: string, fuso: string, de: Date, ate: Date): Lido {
  let raiz: ICAL.Component;
  try {
    raiz = new ICAL.Component(ICAL.parse(texto) as unknown[] as never);
  } catch {
    throw new FormatoInesperado("O endereço não devolveu um calendário (.ics).");
  }
  if (raiz.name !== "vcalendar") throw new FormatoInesperado("O endereço não devolveu um calendário (.ics).");
  const zonas = new Map<string, ICAL.Timezone>();
  for (const z of raiz.getAllSubcomponents("vtimezone")) {
    const tzid = String(z.getFirstPropertyValue("tzid") ?? "");
    if (tzid) zonas.set(tzid, new ICAL.Timezone(z));
  }
  const instante = (h: ICAL.Time, tzid: string): Date => {
    if (h.zone === ICAL.Timezone.utcTimezone) return h.toJSDate();
    const parede = { ano: h.year, mes: h.month, dia: h.day, hora: h.isDate ? 0 : h.hour, minuto: h.isDate ? 0 : h.minute };
    if (tzid && fusoExiste(tzid)) return instanteDe(parede, tzid);
    const zona = zonas.get(tzid);
    if (zona) {
      const c = h.clone();
      c.zone = zona;
      return c.toJSDate();
    }
    return instanteDe(parede, fuso);
  };

  const eventos = raiz.getAllSubcomponents("vevent").filter((e) => e.getFirstProperty("dtstart"));
  // A ocorrência editada de um evento que se repete vem como um VEVENT à parte.
  const editadas = new Map<string, Set<string>>();
  for (const e of eventos) {
    const r = e.getFirstPropertyValue("recurrence-id") as ICAL.Time | null;
    if (!r) continue;
    const uid = String(e.getFirstPropertyValue("uid") ?? "");
    editadas.set(uid, (editadas.get(uid) ?? new Set()).add(r.toString()));
  }
  const ocupacoes: Ocupacao[] = [];
  for (const e of eventos) {
    if (String(e.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") continue;
    if (String(e.getFirstPropertyValue("transp") ?? "").toUpperCase() === "TRANSPARENT") continue;
    const ev = new ICAL.Event(e);
    const uid = ev.uid || "sem-codigo";
    const tzid = String(e.getFirstProperty("dtstart")?.getFirstParameter("tzid") ?? "");
    const duracao = ev.duration.toSeconds() * 1000;
    const anotar = (h: ICAL.Time) => {
      const i = instante(h, tzid);
      const f = new Date(i.getTime() + duracao);
      if (f <= i || f <= de || i >= ate) return;
      ocupacoes.push({ id: `${uid}#${i.toISOString()}`.slice(0, 300), inicio: i.toISOString(), fim: f.toISOString() });
    };
    if (!ev.isRecurring() || e.getFirstProperty("recurrence-id")) {
      anotar(ev.startDate);
      continue;
    }
    const passo = ev.iterator();
    for (let n = 0, h = passo.next(); h && n < 20_000; n++, h = passo.next()) {
      if (instante(h, tzid) >= ate) break;
      if (!editadas.get(uid)?.has(h.toString())) anotar(h);
    }
    if (ocupacoes.length > TETO) break;
  }
  return { ocupacoes: ocupacoes.slice(0, TETO), canceladas: [] };
}
