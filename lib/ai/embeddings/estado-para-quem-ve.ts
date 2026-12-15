/**
 * O ESTADO DA CHAVE DE CONHECIMENTO, NA MEDIDA DE QUEM VÊ.
 *
 * A tela "O que o agente sabe" e `GET /api/v1/ai/knowledge/chave` mostravam a
 * qualquer gerente qual chave de embedding está em uso, de onde ela veio e as
 * credenciais (provedor, rótulo, final da chave). Decisão do dono: o cliente
 * nunca vê chave de IA (`docs/chataionline/DECISOES-DO-DONO.md`). Auditoria de
 * 14/12/2026: para quem não é dono da plataforma, sobra só o que ele precisa
 * saber — se o material pode ser preparado ou não.
 */
import type { EstadoDaChave } from "@/components/ai/ChaveDeConhecimento";

export function estadoDaChaveParaQuemVe(estado: EstadoDaChave, pode: boolean): EstadoDaChave {
  if (pode) return estado;
  return {
    pode_indexar: estado.pode_indexar,
    origem: null,
    explicacao: null,
    chave_em_uso: null,
    avisos: [],
    credenciais_embedding: [],
  };
}
