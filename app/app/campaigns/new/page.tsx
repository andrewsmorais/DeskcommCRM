import type { Metadata } from "next";

import { NovaCampanha } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nova campanha" };

/** `?grupos=a,b` vem da tela de Grupos: o público já nasce com esses grupos. */
export default async function NovaCampanhaPage({
  searchParams,
}: {
  searchParams: Promise<{ grupos?: string }>;
}) {
  const { grupos } = await searchParams;
  const iniciais = (grupos ?? "")
    .split(",")
    .map((g) => g.trim())
    .filter((g) => g.length > 0 && g.length <= 40)
    .slice(0, 10);
  return <NovaCampanha gruposIniciais={iniciais} />;
}
