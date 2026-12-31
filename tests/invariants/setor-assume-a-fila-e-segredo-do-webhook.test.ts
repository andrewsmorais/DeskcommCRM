/**
 * Migration 0611, contra o Postgres real e pelo papel do navegador (`authenticated`):
 *
 *   WA-6 — no modo "Os seus e os do seu setor", o atendente ASSUME a conversa sem
 *          dono do próprio setor; a do colega, a de outro setor e a privada não.
 *   WA-7 — ninguém lê o segredo do webhook pela REST, e tudo que a tela lê de
 *          `channel_sessions` continua legível.
 *   WA-1 — o reenvio (`failed → queued`) é do servidor: pelo login o banco recusa
 *          (é o que fazia o "Tentar de novo" nunca funcionar), pela service role
 *          passa, e o resto do envio segue pela sessão da pessoa.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CHANNEL_SESSION_REF_COLUMNS } from "@/lib/channels/session-ref";

import { motivoDoErro, sql } from "./psql-transporte";

const ORG = "06110611-0000-4000-8000-000000000001";
const ANA = "06110611-1111-4000-8000-000000000001"; // vendas
const BIA = "06110611-1111-4000-8000-000000000002"; // vendas
const CAIO = "06110611-1111-4000-8000-000000000003"; // suporte
const LEITOR = "06110611-1111-4000-8000-000000000004";
const VENDAS = "06110611-2222-4000-8000-000000000001";
const SUPORTE = "06110611-2222-4000-8000-000000000002";
const SESSAO = "06110611-3333-4000-8000-000000000001";
const CONTATO = "06110611-4444-4000-8000-000000000001";
const CONVERSA = "06110611-5555-4000-8000-000000000001";
const MENSAGEM = "06110611-6666-4000-8000-000000000001";

const claims = (quem: string) => `select set_config('request.jwt.claims', '{"sub":"${quem}","role":"authenticated"}', true);`;
const ultima = (saida: string) => saida.trim().split("\n").at(-1)!.trim();
/** Devolve a última linha, ou "ERRO: …". Desfaz tudo. */
const como = (papel: "authenticated" | "service_role", quem: string | null, comando: string) => {
  try {
    const saida = sql(`begin; set local role ${papel}; ${quem ? claims(quem) : ""} ${comando} rollback;`);
    return saida.split("\n").find((l) => l.startsWith("R="))?.slice(2) ?? "nada";
  } catch (err) {
    return `ERRO: ${motivoDoErro(err)}`;
  }
};
const assumir = (quem: string, para = quem) =>
  como("authenticated", quem, `select 'R=' || count(*) from public.fn_conversation_assign('${ORG}', '${CONVERSA}', '${para}', 'claim', null, true);`);
const conversa = (campos: string) => sql(`update public.conversations set ${campos} where id = '${CONVERSA}';`);

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ANA}','a@0611.test'),('${BIA}','b@0611.test'),('${CAIO}','c@0611.test'),('${LEITOR}','l@0611.test');
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'setor-0611', 'S', 'S', '{"visibility_mode":"own_and_sector"}');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ANA}','${ORG}','agent',now()),('${BIA}','${ORG}','agent',now()),('${CAIO}','${ORG}','agent',now()),('${LEITOR}','${ORG}','viewer',now());
    insert into public.setores (id, organization_id, nome) values ('${VENDAS}','${ORG}','Vendas'),('${SUPORTE}','${ORG}','Suporte');
    insert into public.setor_membros (organization_id, setor_id, user_id) values
      ('${ORG}','${VENDAS}','${ANA}'),('${ORG}','${VENDAS}','${BIA}'),('${ORG}','${SUPORTE}','${CAIO}');
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}','${ORG}','setor-0611','\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name) values ('${CONTATO}','${ORG}','Cliente');
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, setor_id)
      values ('${CONVERSA}','${ORG}','${CONTATO}','${SESSAO}','open','${VENDAS}');
    insert into public.messages (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body, sent_via, sent_by_user_id, error_code)
      values ('${MENSAGEM}','${ORG}','${CONVERSA}','${SESSAO}','${CONTATO}','text','outbound','failed','oi','user','${ANA}','envio_expirado');
  `);
});
beforeEach(() => conversa(`assigned_to_user_id = null, assignee_kind = null, is_private = false, setor_id = '${VENDAS}', status = 'open'`));

describe("WA-6 — o setor assume a própria fila", () => {
  it("quem é do setor assume a conversa sem dono", () => {
    expect(assumir(ANA)).toBe("1");
    expect(assumir(BIA)).toBe("1");
  });

  it("responder sem assumir: a sessão não carimba a conversa, o servidor sim (`clienteDoServidor`)", () => {
    const carimbo = `with u as (update public.conversations set bot_silenced_until = now() + interval '5 minutes'
      where id = '${CONVERSA}' and organization_id = '${ORG}' returning id) select 'R=' || count(*) from u;`;
    expect(como("authenticated", ANA, carimbo)).toBe("0");
    expect(como("service_role", null, carimbo)).toBe("1");
  });

  it("quem é de outro setor não assume, nem conversa sem setor", () => {
    expect(assumir(CAIO)).toBe("0");
    conversa("setor_id = null");
    expect(assumir(ANA)).toBe("0");
  });

  it("a do colega não: nem com 'esperado' igual ao dono atual", () => {
    conversa(`assigned_to_user_id = '${ANA}', assignee_kind = 'user', status = 'claimed'`);
    expect(como("authenticated", BIA,
      `select 'R=' || count(*) from public.fn_conversation_assign('${ORG}', '${CONVERSA}', '${BIA}', 'claim', '${ANA}', true);`)).toBe("0");
  });

  it("a privada não, e só para si mesmo", () => {
    expect(assumir(ANA, BIA)).toBe("0");
    conversa("is_private = true");
    expect(assumir(ANA)).toBe("0");
  });

  it("em outro modo o setor não abre nada; o leitor nunca assume", () => {
    sql(`update public.organizations set settings = '{"visibility_mode":"own"}' where id = '${ORG}';`);
    expect(assumir(ANA)).toBe("0");
    sql(`update public.organizations set settings = '{"visibility_mode":"own_and_sector"}' where id = '${ORG}';`);
    expect(assumir(LEITOR)).toMatch(/caller_not_authorized_for_org/);
  });

  it("a função segue fora do alcance de quem não fez login", () => {
    expect(ultima(sql(`select has_function_privilege('anon', 'public.fn_conversation_assign(uuid,uuid,uuid,text,uuid,boolean)', 'execute');`))).toBe("f");
  });
});

describe("WA-7 — o segredo do webhook não sai pela REST", () => {
  it.each(["webhook_path_token", "webhook_secret_encrypted", "zernio_token_encrypted", "datafy_token_encrypted"])(
    "%s: recusada para qualquer login, legível para o servidor",
    (coluna) => {
      expect(como("authenticated", LEITOR, `select 'R=' || count(${coluna}) from public.channel_sessions;`)).toMatch(/permission denied/);
      expect(como("service_role", null, `select 'R=' || count(*) from (select ${coluna} from public.channel_sessions where id = '${SESSAO}') t;`)).toBe("1");
    },
  );

  it("o resto da linha continua legível: nenhuma coluna ficou para trás sem querer", () => {
    expect(ultima(sql(`select coalesce(string_agg(attname, ',' order by attname), '') from pg_attribute
      where attrelid = 'public.channel_sessions'::regclass and attnum > 0 and not attisdropped
        and not has_column_privilege('authenticated', 'public.channel_sessions', attname, 'select');`)))
      .toBe("datafy_token_encrypted,rede_renovacao_encrypted,rede_token_encrypted,webhook_path_token,webhook_secret_encrypted,zernio_token_encrypted");
    expect(como("authenticated", LEITOR, `select 'R=' || count(*) from (select id, status, metadata, archived_at, meta_token_encrypted,
      ${CHANNEL_SESSION_REF_COLUMNS} from public.channel_sessions) t;`)).toBe("1");
  });
});

describe("WA-1 — quem põe a mensagem de volta na fila", () => {
  const paraAFila = `with u as (update public.messages set status = 'queued', error_code = null, external_id = null
    where id = '${MENSAGEM}' and organization_id = '${ORG}' and status = 'failed' returning id) select 'R=' || count(*) from u;`;

  it("pelo login o banco recusa; pela service role, na organização certa, passa", () => {
    conversa(`assigned_to_user_id = '${ANA}', assignee_kind = 'user'`);
    expect(como("authenticated", ANA, paraAFila)).toMatch(/colunas_de_envio_da_mensagem/);
    expect(como("service_role", null, paraAFila)).toBe("1");
  });

  it("e a sessão da pessoa conclui o envio da linha que o servidor pôs na fila", () => {
    sql(`update public.messages set status = 'queued' where id = '${MENSAGEM}';`);
    conversa(`assigned_to_user_id = '${ANA}', assignee_kind = 'user'`);
    expect(como("authenticated", ANA, `with u as (update public.messages set status = 'sent', external_id = '3EB0X', ack = 0
      where id = '${MENSAGEM}' returning id) select 'R=' || count(*) from u;`)).toBe("1");
    sql(`update public.messages set status = 'failed' where id = '${MENSAGEM}';`);
  });
});
