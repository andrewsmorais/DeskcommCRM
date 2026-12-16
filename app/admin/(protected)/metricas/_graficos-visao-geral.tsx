"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

/**
 * Os quatro gráficos da Visão geral do painel do dono. Cores pelos tokens do
 * tema (claro e escuro), e nunca a cor sozinha: toda fatia e toda barra tem
 * rótulo na legenda e o número na dica.
 */

const COR = {
  pagando: "var(--color-success)",
  teste: "var(--color-info)",
  atrasado: "var(--color-warning)",
  cancelado: "var(--destructive)",
  reembolsado: "#9f1239",
  teste_vencido: "var(--muted-foreground)",
  outros: "#a3a3a3",
} as const;

const SERIE = ["var(--primary)", "var(--color-success)", "var(--color-warning)", "var(--color-info)", "#9f1239", "#a3a3a3"];

export interface FatiaDaSituacao {
  chave: keyof typeof COR;
  rotulo: string;
  valor: number;
}

function rotuloDoMes(mes: string, tag: string) {
  return new Date(`${mes}-15T12:00:00`).toLocaleDateString(tag, { month: "short", year: "2-digit" });
}

function Vazio({ texto }: { texto: string }) {
  return <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">{texto}</p>;
}

export function PizzaDeSituacoes({ fatias, vazio }: { fatias: FatiaDaSituacao[]; vazio: string }) {
  const comValor = fatias.filter((f) => f.valor > 0);
  if (comValor.length === 0) return <Vazio texto={vazio} />;
  return (
    <div className="h-64 w-full" role="img" aria-label={comValor.map((f) => `${f.rotulo}: ${f.valor}`).join(", ")}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={comValor} dataKey="valor" nameKey="rotulo" innerRadius="45%" outerRadius="80%" paddingAngle={2}>
            {comValor.map((f) => (
              <Cell key={f.chave} fill={COR[f.chave]} />
            ))}
          </Pie>
          <Tooltip />
          <Legend verticalAlign="bottom" height={36} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PizzaDePlanos({
  planos,
  vazio,
}: {
  planos: Array<{ rotulo: string; valor: number }>;
  vazio: string;
}) {
  const comValor = planos.filter((p) => p.valor > 0);
  if (comValor.length === 0) return <Vazio texto={vazio} />;
  return (
    <div className="h-64 w-full" role="img" aria-label={comValor.map((p) => `${p.rotulo}: ${p.valor}`).join(", ")}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={comValor} dataKey="valor" nameKey="rotulo" outerRadius="80%" paddingAngle={2}>
            {comValor.map((p, i) => (
              <Cell key={p.rotulo} fill={SERIE[i % SERIE.length]} />
            ))}
          </Pie>
          <Tooltip />
          <Legend verticalAlign="bottom" height={36} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BarrasDePagamentos({
  meses,
  nomeDaSerie,
}: {
  meses: Array<{ mes: string; recebido: number; quantidade: number }>;
  nomeDaSerie: string;
}) {
  const tag = useTagDeIdioma();
  const reais = (v: number) => v.toLocaleString(tag, { style: "currency", currency: "BRL" });
  const linhas = meses.map((m) => ({ ...m, rotulo: rotuloDoMes(m.mes, tag) }));
  return (
    <div className="h-64 w-full" role="img" aria-label={linhas.map((m) => `${m.rotulo}: ${reais(m.recebido)}`).join(", ")}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={linhas} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="rotulo" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => v.toLocaleString(tag)} width={56} />
          <Tooltip
            formatter={(valor, _nome, item) => [
              `${reais(Number(valor))} (${(item?.payload as { quantidade?: number })?.quantidade ?? 0})`,
              nomeDaSerie,
            ]}
          />
          <Bar dataKey="recebido" name={nomeDaSerie} fill="var(--primary)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LinhaDeCrescimento({
  meses,
  nomes,
}: {
  meses: Array<{ mes: string; novas_empresas: number; novas_assinaturas: number; cancelamentos: number }>;
  nomes: { empresas: string; assinaturas: string; cancelamentos: string };
}) {
  const tag = useTagDeIdioma();
  const linhas = meses.map((m) => ({ ...m, rotulo: rotuloDoMes(m.mes, tag) }));
  return (
    <div className="h-64 w-full" role="img" aria-label={`${nomes.empresas}, ${nomes.assinaturas}, ${nomes.cancelamentos}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={linhas} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="rotulo" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip />
          <Legend />
          <Line type="monotone" dataKey="novas_empresas" name={nomes.empresas} stroke="var(--primary)" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="novas_assinaturas" name={nomes.assinaturas} stroke="var(--color-success)" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="cancelamentos" name={nomes.cancelamentos} stroke="var(--destructive)" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
