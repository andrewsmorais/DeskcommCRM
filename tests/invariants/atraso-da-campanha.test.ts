/**
 * ATRASO SORTEADO, PAUSA E ARQUIVO DA CAMPANHA, NUM POSTGRES DE VERDADE —
 * migrations 0581 e 0582.
 *
 * A tela e a API já recusam combinações sem sentido (`ritmoCoerente`), mas a
 * coluna é a última palavra: um script, um PATCH antigo ou um `update` à mão
 * não pode gravar "máximo menor que o mínimo" nem "pausa pela metade" — o
 * worker leria isso como espera zero e dispararia sem freio.
 *
 * As chaves estrangeiras não são o assunto aqui; a linha entra com
 * `session_replication_role = replica` (que desliga os gatilhos das FKs, mas
 * NÃO os CHECKs), dentro de uma transação que é sempre desfeita.
 */
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});
afterAll(() => pool.end());

async function tenta(campos: Record<string, unknown>): Promise<string | null> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const nomes = Object.keys(campos);
    await c.query(
      `insert into campaigns (id, organization_id, name, channel_session_id, base_legal, lia_ref${nomes
        .map((n) => `, ${n}`)
        .join("")})
       values (gen_random_uuid(), gen_random_uuid(), 'atraso', gen_random_uuid(), 'legitimate_interest', 'LIA-ATRASO'${nomes
         .map((_, i) => `, $${i + 1}`)
         .join("")})`,
      Object.values(campos),
    );
    return null;
  } catch (e) {
    return (e as { constraint?: string }).constraint ?? String(e);
  } finally {
    await c.query("rollback");
    c.release();
  }
}

describe("CHECKs do atraso da campanha (0581)", () => {
  it("aceita o exemplo da tela: 17–35 s e, a cada 10, pausa de 120–140 s", async () => {
    expect(
      await tenta({
        intervalo_segundos: 17,
        intervalo_max_segundos: 35,
        pausa_a_cada: 10,
        pausa_min_segundos: 120,
        pausa_max_segundos: 140,
      }),
    ).toBeNull();
  });

  it("aceita campanha sem nada disso (quem não configurou herda o canal)", async () => {
    expect(await tenta({})).toBeNull();
  });

  it("recusa máximo sem mínimo e máximo menor que o mínimo", async () => {
    expect(await tenta({ intervalo_max_segundos: 35 })).toBe("campaigns_intervalo_max_check");
    expect(await tenta({ intervalo_segundos: 40, intervalo_max_segundos: 35 })).toBe(
      "campaigns_intervalo_max_check",
    );
  });

  it("recusa pausa pela metade e pausa com máximo menor", async () => {
    expect(await tenta({ pausa_a_cada: 10, pausa_min_segundos: 120 })).toBe("campaigns_pausa_check");
    expect(await tenta({ pausa_a_cada: 10, pausa_min_segundos: 140, pausa_max_segundos: 120 })).toBe(
      "campaigns_pausa_check",
    );
    expect(await tenta({ pausa_a_cada: 0, pausa_min_segundos: 1, pausa_max_segundos: 1 })).toBe(
      "campaigns_pausa_check",
    );
  });
});

describe("CHECK do arquivo da campanha (0582)", () => {
  const midia = (m: Record<string, unknown>) => JSON.stringify(m);
  const boa = { tipo: "image", storage_path: "org/campanhas/c/a.jpg", media_mime: "image/jpeg", media_size_bytes: 10 };

  it("aceita foto, vídeo e áudio com a forma completa", async () => {
    for (const tipo of ["image", "video", "audio"]) {
      expect(await tenta({ midia: midia({ ...boa, tipo }) })).toBeNull();
    }
  });

  it("recusa tipo fora da lista e descritor sem caminho ou tamanho", async () => {
    expect(await tenta({ midia: midia({ ...boa, tipo: "document" }) })).toBe("campaigns_midia_check");
    const { storage_path: _semCaminho, ...semCaminho } = boa;
    expect(await tenta({ midia: midia(semCaminho) })).toBe("campaigns_midia_check");
    expect(await tenta({ midia: midia({ ...boa, media_size_bytes: "10" }) })).toBe("campaigns_midia_check");
    expect(await tenta({ midia: JSON.stringify(["x"]) })).toBe("campaigns_midia_check");
  });
});

describe("CHECK do horário por dia (0583)", () => {
  it("aceita dias de 0 a 6, com horário ou null", async () => {
    expect(await tenta({ janela_por_dia: JSON.stringify({ "0": null, "6": { inicio: 8, fim: 12 } }) })).toBeNull();
    expect(await tenta({ janela_por_dia: JSON.stringify({}) })).toBeNull();
  });

  it("recusa chave fora de 0–6 e o que não é objeto", async () => {
    expect(await tenta({ janela_por_dia: JSON.stringify({ "7": null }) })).toBe("campaigns_janela_por_dia_check");
    expect(await tenta({ janela_por_dia: JSON.stringify({ seg: null }) })).toBe("campaigns_janela_por_dia_check");
    expect(await tenta({ janela_por_dia: JSON.stringify(["0"]) })).toBe("campaigns_janela_por_dia_check");
    expect(await tenta({ janela_por_dia: JSON.stringify(5) })).toBe("campaigns_janela_por_dia_check");
  });
});
