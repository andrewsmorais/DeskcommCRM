import type { Metadata } from "next";

import { GruposDeContatos } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Grupos de contatos" };

export default function GruposDeContatosPage() {
  return <GruposDeContatos />;
}
