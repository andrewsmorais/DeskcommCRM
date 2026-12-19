/**
 * Dublê de `mesclarSettingsDaOrganizacao` (0598) para testes de rota que já têm
 * um banco falso de `organizations`: faz o caminho que a função do banco faz por
 * dentro — lê, mescla (primeiro nível ou dentro de um bloco) e grava — usando o
 * MESMO dublê do teste, para que as conferências de cada teste sigam valendo. A
 * atomicidade real é provada no Postgres (`tests/invariants/mesclar-settings-da-organizacao.test.ts`).
 */
type Cadeia = Record<string, (...a: unknown[]) => unknown>;

export async function mesclarSettingsNoDuble(
  admin: { from: (t: string) => unknown },
  orgId: string,
  parcial: Record<string, unknown>,
  bloco?: string,
): Promise<Record<string, unknown> | null> {
  const leitura = (admin.from("organizations") as Cadeia).select("settings") as Cadeia;
  const lido = (await ((leitura.eq("id", orgId) as Cadeia).maybeSingle?.() ??
    (leitura.eq("id", orgId) as Cadeia).single?.())) as { data?: { settings?: unknown } | null; error?: unknown };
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
  const escrita = ((admin.from("organizations") as Cadeia).update({ settings: novo }) as Cadeia).eq(
    "id",
    orgId,
  ) as Cadeia & PromiseLike<unknown>;
  if (typeof escrita.select === "function") {
    const r = (await ((escrita.select("settings") as Cadeia).maybeSingle() as Promise<unknown>)) as {
      data?: unknown;
      error?: unknown;
    };
    if (r?.error || !r?.data) return null;
    return novo;
  }
  const r = (await escrita) as { error?: unknown } | undefined;
  return r && (r as { error?: unknown }).error ? null : novo;
}
