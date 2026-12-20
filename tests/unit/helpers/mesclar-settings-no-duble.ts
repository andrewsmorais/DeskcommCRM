/**
 * Dublê de `mesclarSettingsDaOrganizacao` (0598) para testes de rota que já têm
 * um banco falso de `organizations`: faz o caminho que a função do banco faz por
 * dentro — lê, mescla (primeiro nível ou dentro de um bloco) e grava — usando o
 * MESMO dublê do teste, para que as conferências de cada teste sigam valendo. A
 * atomicidade real é provada no Postgres (`tests/invariants/mesclar-settings-da-organizacao.test.ts`).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export async function mesclarSettingsNoDuble(
  admin: { from: (t: string) => unknown },
  orgId: string,
  parcial: Record<string, unknown>,
  bloco?: string,
): Promise<Record<string, unknown> | null> {
  const db = admin as any;
  const leitura = db.from("organizations").select("settings").eq("id", orgId);
  const lido = await (typeof leitura.maybeSingle === "function" ? leitura.maybeSingle() : leitura.single());
  if (lido?.error) return null;
  const bruto = lido?.data?.settings;
  const atual = bruto && typeof bruto === "object" && !Array.isArray(bruto) ? (bruto as Record<string, unknown>) : {};
  let novo: Record<string, unknown>;
  if (bloco) {
    const b = atual[bloco];
    const dentro = b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
    novo = { ...atual, [bloco]: { ...dentro, ...parcial } };
  } else {
    novo = { ...atual, ...parcial };
  }
  const escrita = db.from("organizations").update({ settings: novo }).eq("id", orgId);
  if (typeof escrita.select === "function") {
    const r = await escrita.select("settings").maybeSingle();
    if (r?.error || !r?.data) return null;
    return novo;
  }
  const r = await escrita;
  return r?.error ? null : novo;
}
