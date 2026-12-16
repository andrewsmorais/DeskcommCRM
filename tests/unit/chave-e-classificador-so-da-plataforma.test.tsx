/**
 * CHAVE DE CONHECIMENTO E MODELO DO CLASSIFICADOR: SÓ A PLATAFORMA VÊ.
 *
 * Auditoria de 14/12/2026 (resto da run-4). A tela "O que o agente sabe"
 * mostrava a chave de embedding em uso e deixava o cliente cadastrar uma; o
 * editor do roteador mostrava e deixava escolher o modelo do classificador,
 * que roda na chave da plataforma. Decisão do dono: o cliente nunca vê chave
 * nem modelo de IA.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { estadoDaChaveParaQuemVe } from "@/lib/ai/embeddings/estado-para-quem-ve";
import { CHAVES_DO_CLASSIFICADOR, semClassificador } from "@/lib/ai/routers/classificador-da-plataforma";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

const ESTADO = {
  pode_indexar: false,
  origem: "organizacao",
  explicacao: "A chave cadastrada nesta organização.",
  chave_em_uso: "OpenAI da casa",
  avisos: ["aviso técnico"],
  credenciais_embedding: [
    {
      id: "c1",
      provider: "openai" as const,
      label: "OpenAI da casa",
      api_key_last4: "1234",
      validated_at: null,
      validation_error: null,
      is_active: true,
    },
  ],
};

describe("estado da chave para quem vê", () => {
  it("para o cliente, sobra só se pode preparar material", () => {
    expect(estadoDaChaveParaQuemVe(ESTADO, false)).toEqual({
      pode_indexar: false,
      origem: null,
      explicacao: null,
      chave_em_uso: null,
      avisos: [],
      credenciais_embedding: [],
    });
  });
  it("para a plataforma, nada muda", () => {
    expect(estadoDaChaveParaQuemVe(ESTADO, true)).toBe(ESTADO);
  });
});

describe("cartão da chave de conhecimento para o cliente", () => {
  it("sem chave: pede para falar com o suporte, sem formulário de chave", async () => {
    const { ChaveDeConhecimento } = await import("@/components/ai/ChaveDeConhecimento");
    render(
      <ChaveDeConhecimento
        estado={estadoDaChaveParaQuemVe(ESTADO, false)}
        onChaveCadastrada={() => {}}
        podeCadastrar={false}
      />,
    );
    expect(screen.getByTestId("conhecimento-sem-chave-cliente")).toBeInTheDocument();
    expect(screen.queryByTestId("conhecimento-sem-chave")).toBeNull();
    expect(document.body.textContent).not.toMatch(/OpenAI|OpenRouter|embedding/i);
  });
});

describe("modelo do classificador do roteador", () => {
  it("sai da config para quem não é a plataforma; o resto fica", () => {
    const config = { classifier_model: "claude-haiku", classifier_provider: "anthropic", sticky: true, min_confidence: 0.6 };
    expect(semClassificador(config)).toEqual({ sticky: true, min_confidence: 0.6 });
    expect([...CHAVES_DO_CLASSIFICADOR].sort()).toEqual(["classifier_model", "classifier_provider"]);
    expect(semClassificador(null)).toEqual({});
  });
});
