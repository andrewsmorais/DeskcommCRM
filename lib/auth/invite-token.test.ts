import { createHmac } from "node:crypto";

import { afterEach, describe, it, expect, vi } from "vitest";
import { signInviteToken, verifyInviteToken, INVITE_TTL_SECONDS } from "./invite-token";

const base = () => ({
  invite_id: "11111111-1111-4111-8111-111111111111",
  email: "alice@example.com",
  organization_id: "22222222-2222-4222-8222-222222222222",
  role: "agent",
  exp: Math.floor(Date.now() / 1000) + INVITE_TTL_SECONDS,
});

describe("invite-token", () => {
  it("sign+verify roundtrip recovers payload", () => {
    const payload = base();
    const token = signInviteToken(payload);
    const out = verifyInviteToken(token);
    expect(out).toEqual(payload);
  });

  it("returns null for expired token", () => {
    const expired = { ...base(), exp: Math.floor(Date.now() / 1000) - 10 };
    const token = signInviteToken(expired);
    expect(verifyInviteToken(token)).toBeNull();
  });

  it("returns null for tampered signature", () => {
    const token = signInviteToken(base());
    const parts = token.split(".");
    const body = parts[0]!;
    const sig = parts[1]!;
    const flipped = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    expect(verifyInviteToken(`${body}.${flipped}`)).toBeNull();
  });

  it("returns null for tampered body", () => {
    const token = signInviteToken(base());
    const parts = token.split(".");
    const body = parts[0]!;
    const sig = parts[1]!;
    const flipped = body.slice(0, -1) + (body.endsWith("A") ? "B" : "A");
    expect(verifyInviteToken(`${flipped}.${sig}`)).toBeNull();
  });

  it("returns null for malformed token (no dot)", () => {
    expect(verifyInviteToken("notatoken")).toBeNull();
  });
});

  it("rejects signed machine/unknown roles and malformed identities", () => {
    for (const role of ["ai_operator", "superadmin", ""]) {
      expect(verifyInviteToken(signInviteToken({ ...base(), role }))).toBeNull();
    }
    expect(verifyInviteToken(signInviteToken({ ...base(), organization_id: "not-uuid" }))).toBeNull();
  });
  it("preserves signed inviter and issuance time", () => {
    const p = { ...base(), invited_by: "33333333-3333-4333-8333-333333333333", iat: Math.floor(Date.now()/1000) };
    expect(verifyInviteToken(signInviteToken(p))).toEqual(p);
  });

describe("a chave do convite não é a do agendador nem um texto fixo (auditoria de 14/12/2026)", () => {
  const forjar = (segredo: string) => {
    const body = Buffer.from(
      JSON.stringify({ ...base(), role: "admin" }),
      "utf8",
    ).toString("base64url");
    const sig = createHmac("sha256", segredo).update(body).digest("base64url");
    return `${body}.${sig}`;
  };

  afterEach(() => vi.unstubAllEnvs());

  it("convite assinado com o INTERNAL_SECRET é recusado", () => {
    vi.stubEnv("INTERNAL_SECRET", "bearer-do-agendador-com-mais-de-32-caracteres");
    vi.stubEnv("INVITE_TOKEN_SECRET", "");
    expect(verifyInviteToken(forjar("bearer-do-agendador-com-mais-de-32-caracteres"))).toBeNull();
  });

  it("convite assinado com 'dev-fallback' é recusado", () => {
    vi.stubEnv("INVITE_TOKEN_SECRET", "");
    vi.stubEnv("INTERNAL_SECRET", "");
    expect(verifyInviteToken(forjar("dev-fallback"))).toBeNull();
  });

  it("sem chave nenhuma, não emite e não aceita", () => {
    vi.stubEnv("INVITE_TOKEN_SECRET", "");
    vi.stubEnv("LINK_SIGNING_SECRET", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "curta");
    expect(() => signInviteToken(base())).toThrow();
    expect(verifyInviteToken(forjar("dev-fallback"))).toBeNull();
  });

  it("INVITE_TOKEN_SECRET definida pelo operador ainda vale", () => {
    vi.stubEnv("INVITE_TOKEN_SECRET", "segredo-do-operador-com-mais-de-32-caracteres");
    expect(verifyInviteToken(forjar("segredo-do-operador-com-mais-de-32-caracteres"))?.role).toBe("admin");
  });
});
