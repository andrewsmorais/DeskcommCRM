import { describe, expect, it } from "vitest";

import {
  farejarMidiaDaCampanha,
  lerMidia,
  midiaPertenceACampanha,
  planoDeEnvio,
  prefixoDaCampanha,
  problemaDaLegenda,
  tetoDoTipo,
  tipoDoMime,
  type MidiaDaCampanha,
} from "./midia";

const bytes = (...partes: Array<string | number[]>) => {
  const saida: number[] = [];
  for (const p of partes) {
    if (typeof p === "string") for (const c of p) saida.push(c.charCodeAt(0));
    else saida.push(...p);
  }
  while (saida.length < 32) saida.push(0);
  return new Uint8Array(saida);
};
const ftyp = (marca: string) => bytes([0, 0, 0, 0x18], "ftyp", marca);

describe("farejarMidiaDaCampanha — o tipo sai dos bytes", () => {
  it("reconhece foto, vídeo e áudio", () => {
    expect(farejarMidiaDaCampanha(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(farejarMidiaDaCampanha(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(farejarMidiaDaCampanha(bytes("RIFF", [1, 2, 3, 4], "WEBP"))).toBe("image/webp");
    expect(farejarMidiaDaCampanha(ftyp("isom"))).toBe("video/mp4");
    expect(farejarMidiaDaCampanha(ftyp("mp42"))).toBe("video/mp4");
    expect(farejarMidiaDaCampanha(ftyp("qt  "))).toBe("video/quicktime");
    expect(farejarMidiaDaCampanha(ftyp("3gp4"))).toBe("video/3gpp");
    expect(farejarMidiaDaCampanha(ftyp("M4A "))).toBe("audio/mp4");
    expect(farejarMidiaDaCampanha(bytes("OggS", [0, 2]))).toBe("audio/ogg");
    expect(farejarMidiaDaCampanha(bytes("ID3", [3, 0]))).toBe("audio/mpeg");
  });

  it("recusa o que não conhece, mesmo com cara de mídia", () => {
    expect(farejarMidiaDaCampanha(bytes("%PDF-1.7"))).toBeNull();
    expect(farejarMidiaDaCampanha(bytes("<svg xmlns"))).toBeNull();
    expect(farejarMidiaDaCampanha(ftyp("heic"))).toBeNull();
    expect(farejarMidiaDaCampanha(bytes("RIFF", [1, 2, 3, 4], "AVI "))).toBeNull();
    expect(farejarMidiaDaCampanha(new Uint8Array())).toBeNull();
  });

  it("cada mime aceito tem tipo, e o teto do tipo", () => {
    expect(tipoDoMime("image/webp")).toBe("image");
    expect(tipoDoMime("video/quicktime")).toBe("video");
    expect(tipoDoMime("audio/mp4")).toBe("audio");
    expect(tipoDoMime("application/pdf")).toBeNull();
    expect(tetoDoTipo("image")).toBe(5 * 1024 * 1024);
    expect(tetoDoTipo("video")).toBe(16 * 1024 * 1024);
    expect(tetoDoTipo("audio")).toBe(16 * 1024 * 1024);
  });
});

describe("o caminho é da campanha", () => {
  const org = "11111111-1111-4111-8111-111111111111";
  const camp = "22222222-2222-4222-8222-222222222222";
  const ok = `${prefixoDaCampanha(org, camp)}33333333-3333-4333-8333-333333333333.jpg`;

  it("aceita só o formato que a rota gera", () => {
    expect(midiaPertenceACampanha(ok, org, camp)).toBe(true);
    expect(midiaPertenceACampanha(ok, org, "outra")).toBe(false);
    expect(midiaPertenceACampanha(`${prefixoDaCampanha(org, camp)}../../x.jpg`, org, camp)).toBe(false);
    expect(midiaPertenceACampanha(`${org}/templates/${camp}/a.jpg`, org, camp)).toBe(false);
  });
});

describe("como o destinatário recebe", () => {
  const foto: MidiaDaCampanha = { tipo: "image", storage_path: "x", media_mime: "image/jpeg", media_size_bytes: 1 };
  const audio: MidiaDaCampanha = { ...foto, tipo: "audio", media_mime: "audio/ogg" };

  it("sem arquivo: só o texto", () => {
    expect(planoDeEnvio(null, "Oi")).toEqual([{ tipo: "text", corpo: "Oi" }]);
  });
  it("foto: uma bolha com legenda", () => {
    expect(planoDeEnvio(foto, "Oi")).toEqual([{ tipo: "image", legenda: "Oi" }]);
    expect(planoDeEnvio(foto, "  ")).toEqual([{ tipo: "image", legenda: null }]);
  });
  it("áudio: texto e depois o áudio; sem texto, só o áudio", () => {
    expect(planoDeEnvio(audio, "Oi")).toEqual([
      { tipo: "text", corpo: "Oi" },
      { tipo: "audio", legenda: null },
    ]);
    expect(planoDeEnvio(audio, "")).toEqual([{ tipo: "audio", legenda: null }]);
  });
  it("legenda passa do teto só com foto ou vídeo", () => {
    const longo = "a".repeat(1025);
    expect(problemaDaLegenda(foto, longo)).not.toBeNull();
    expect(problemaDaLegenda(foto, "a".repeat(1024))).toBeNull();
    expect(problemaDaLegenda(audio, longo)).toBeNull();
    expect(problemaDaLegenda(null, longo)).toBeNull();
  });
  it("lerMidia recusa o que está fora do contrato", () => {
    expect(lerMidia(null)).toBeNull();
    expect(lerMidia({ tipo: "document", storage_path: "x", media_mime: "a" })).toBeNull();
    expect(lerMidia({ tipo: "video", storage_path: "x", media_mime: "video/mp4", media_size_bytes: 9 })).toMatchObject({
      tipo: "video",
      media_size_bytes: 9,
    });
  });
});
