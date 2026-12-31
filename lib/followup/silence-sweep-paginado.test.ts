/** Empresa com mais de 1.000 conversas abertas: ninguém fica fora (auditoria run-11, F6). */
import { expect, it } from "vitest";

import { bancoEmMemoria } from "@/tests/helpers/banco-em-memoria";

import { createSupabaseSilenceSweepDb } from "./silence-sweep";

const ORG = "00000000-0000-4000-8000-000000000001";
const uuid = (n: number, p: string) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

it("acha os 1.200 contatos calados, e o cooldown é lido em consultas que cabem na URL", async () => {
  const quieta = "2026-12-01T10:00:00Z";
  const conversations = Array.from({ length: 1200 }, (_, i) => {
    const [id, contato] = [uuid(i, "a"), uuid(i, "b")];
    const mensagem = {
      organization_id: ORG, contact_id: contato, conversation_id: id, service_revision: 1,
      demanda_id: null, demanda_revision: null, sent_at: quieta, direction: "inbound",
    };
    return {
      id, organization_id: ORG, contact_id: contato, service_revision: 1, current_demanda_id: null, status: "open",
      last_inbound_at: quieta, demandas: { organization_id: ORG, revision: null, fechada_em: null },
      contacts: { organization_id: ORG, tags: [], is_blocked: false, ai_authorized_at: null, phone_number: "+5511999990000" },
      sessao: { organization_id: ORG, metadata: {} }, organizations: { settings: {} }, messages: [mensagem],
    };
  });
  // O filtro no embed de `messages` é do PostgREST; aqui a linha responde por ele.
  for (const c of conversations) Object.assign(c.messages, c.messages[0]);
  const pointer = "fluxo";
  const { client } = bancoEmMemoria({
    conversations,
    followup_enrollments: [
      { organization_id: ORG, pointer_id: pointer, contact_id: uuid(1100, "b"), status: "completed", updated_at: "2026-12-20T00:00:00Z" },
    ],
  });
  const db = createSupabaseSilenceSweepDb(client);
  const calados = await db.loadSilentContactIds(ORG, "2026-12-10T00:00:00Z", []);
  expect(calados).toHaveLength(1200);
  expect(await db.loadContactIdsEmCooldown(ORG, pointer, calados, "2026-12-10T00:00:00Z")).toEqual(new Set([uuid(1100, "b")]));
});
