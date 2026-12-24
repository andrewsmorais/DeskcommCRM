/**
 * Troca as opções genéricas do menu pronto ("Profissional 1") pelos nomes que o
 * próprio cliente escreveu na tela "Montar meu atendimento".
 *
 * Sem IA de propósito: o que o cliente digitou é o que vai para o menu. Não gasta
 * geração, funciona sem chave de IA e não inventa nome nem serviço.
 */
import type { Ideia } from "@/lib/chatbot/ideias";

/** Qual passo do modelo recebe a lista ("quem" ou "servico"). */
export type CampoDoMenu = {
  passo: "quem" | "servico";
  rotulo: string;
  exemplo: string;
  /** Saída que continua no fim da lista ("Tanto faz"). */
  opcaoFixa?: string;
};

const profissionais = (rotulo: string, exemplo: string): CampoDoMenu => ({
  passo: "quem",
  rotulo,
  exemplo,
  opcaoFixa: "Tanto faz",
});
const servicos = (exemplo: string, passo: CampoDoMenu["passo"] = "servico"): CampoDoMenu => ({
  passo,
  rotulo: "Serviços",
  exemplo,
});

/** Farmácia e imobiliária têm menu de assuntos, sem nomes a trocar. */
export const CAMPOS_DO_MENU: Record<string, CampoDoMenu[]> = {
  barbearia: [profissionais("Profissionais", "João, Pedro"), servicos("Corte, Barba, Sobrancelha")],
  manicure: [profissionais("Profissionais", "Ana, Bia"), servicos("Mão, Pé, Alongamento")],
  clinica: [
    {
      passo: "quem",
      rotulo: "Especialidades",
      exemplo: "Cardiologia, Dermatologia",
      opcaoFixa: "Não sei qual",
    },
  ],
  cabeleireira: [profissionais("Profissionais", "Carla, Rose"), servicos("Corte, Escova, Luzes")],
  dentista: [
    { ...servicos("Avaliação, Limpeza, Clareamento", "quem"), opcaoFixa: "Urgência (dor)" },
  ],
  petshop: [servicos("Banho, Tosa, Hidratação", "quem")],
  estetica: [profissionais("Profissionais", "Paula, Lia"), servicos("Limpeza de pele, Massagem")],
  tatuagem: [profissionais("Tatuadores", "Léo, Nina"), servicos("Tatuagem nova, Retoque")],
};

/** Limites do passo "pedir para escolher": 10 opções de até 60 letras. */
const MAX_OPCOES = 10;
const MAX_LETRAS = 60;

/** "Ana, Bia; Carla" ou uma por linha → lista sem repetidos, dentro dos limites. */
export function lerLista(texto: string, campo: CampoDoMenu): string[] {
  const vistos = new Set<string>();
  const itens: string[] = [];
  for (const bruto of texto.split(/[,;\n]/)) {
    const item = bruto.trim().slice(0, MAX_LETRAS).trim();
    const chave = item.toLowerCase();
    if (!item || chave === campo.opcaoFixa?.toLowerCase() || vistos.has(chave)) continue;
    vistos.add(chave);
    itens.push(item);
  }
  return itens.slice(0, campo.opcaoFixa ? MAX_OPCOES - 1 : MAX_OPCOES);
}

/**
 * Devolve uma cópia do modelo com as opções trocadas e uma ligação por opção
 * nova (todas vão para onde a primeira opção ia). Lista vazia não muda nada.
 */
export function personalizarModelo(modelo: Ideia, textos: Record<string, string>): Ideia {
  let { nos, ligacoes } = modelo;
  for (const campo of CAMPOS_DO_MENU[modelo.id] ?? []) {
    const itens = lerLista(textos[campo.passo] ?? "", campo);
    const destino = ligacoes.find(
      ([de, , saida]) => de === campo.passo && saida === "opcao-0",
    )?.[1];
    if (itens.length === 0 || !destino) continue;
    const opcoes = campo.opcaoFixa ? [...itens, campo.opcaoFixa] : itens;
    nos = nos.map((n) => (n.chave === campo.passo ? { ...n, dados: { ...n.dados, opcoes } } : n));
    ligacoes = [
      ...ligacoes.filter(([de, , saida]) => !(de === campo.passo && saida?.startsWith("opcao-"))),
      ...opcoes.map((_, i): [string, string, string] => [campo.passo, destino, `opcao-${i}`]),
    ];
  }
  return { ...modelo, nos, ligacoes };
}

/** As mesmas listas, para o texto do agente saber quem e o que a empresa tem. */
export function nomesParaOAgente(id: string, textos: Record<string, string>): string {
  const linhas = (CAMPOS_DO_MENU[id] ?? []).flatMap((campo) => {
    const itens = lerLista(textos[campo.passo] ?? "", campo);
    return itens.length ? [`- ${campo.rotulo}: ${itens.join(", ")}.`] : [];
  });
  return linhas.length ? `Informado pela empresa:\n${linhas.join("\n")}` : "";
}
