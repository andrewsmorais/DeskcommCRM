import { cookies } from "next/headers";

import { audit } from "@/lib/audit";
import { cookieSecure } from "@/lib/supabase/cookie-secure";
import { createAdminClient } from "@/lib/supabase/admin";
import type { InvitePayload } from "@/lib/auth/invite-token";
import { comCotaDeEquipe, ErroDaCotaDeEquipe } from "@/lib/billing/equipe";
import { ErroDaReservaDeCota } from "@/lib/billing/reserva";
import { precisaConfirmarEmail } from "@/lib/auth/email-a-confirmar";

/**
 * O ATO de virar membro: grava o vínculo, audita e escolhe a organização ativa.
 *
 * Existe separado porque tem DOIS chamadores legítimos, e antes só havia um:
 *
 * - `app/actions/team/acceptInvite.ts` — quem já tinha conta e clicou no botão;
 * - `app/auth/confirm/route.ts` — quem acabou de confirmar o e-mail por um
 *   convite. Esse caminho conhecia o convite, tinha a sessão firmada e o e-mail
 *   provado pelo provedor de auth, e mesmo assim só redirecionava para uma tela
 *   com um botão. O vínculo é o que dá menu e organização; sem ele a pessoa
 *   entra num CRM vazio, e essa foi a experiência medida de dois convidados
 *   reais.
 *
 * A VALIDADE DO TOKEN não se decide aqui — quem decide é quem chama, e os dois
 * chamam `verifyInviteToken` antes (o segundo por dentro de
 * `decidirConviteDoSignup`, que ainda confere o e-mail contra o que o provedor
 * confirmou).
 *
 * A LINHA DE `team_invites` (migration 0238), sim, é tratada aqui — e precisa
 * ser, nos dois sentidos:
 *
 * - **Revogação.** Um convite cancelado na tela de Equipe mantém assinatura e
 *   validade boas no token; o que diz que ele morreu é a linha. Deixar essa
 *   checagem no botão de aceite (onde ela nasceu, no PR #664) daria acesso a
 *   um convite revogado a quem chegasse pelo OUTRO caminho — confirmar o
 *   e-mail —, que é justamente o caminho de quem ainda não tem conta, ou seja,
 *   o caso comum.
 * - **Fechamento.** Sem gravar `accepted_at`, o convite de quem entrou pelo
 *   e-mail fica listado como **Pendente para sempre** na aba Membros, e o
 *   administrador reenvia ou revoga um convite que já foi aceito.
 *
 * Convite sem linha é RECUSADO desde a auditoria run-6: o token vive 24 h, e
 * toda emissão grava a linha (o convite do dono criado pelo painel também).
 */

export type ResultadoDoConvite =
  | { ok: true; membershipId: string; mudou: boolean }
  | { ok: false; motivo: "invalid_or_expired" | "internal_error"; message?: string };

export async function aplicarConvite(params: {
  userId: string;
  payload: InvitePayload;
  requestId?: string | null;
}): Promise<ResultadoDoConvite> {
  const { userId, payload, requestId } = params;

  const admin = createAdminClient();

  // Conta da página de vendas com o e-mail ainda NÃO provado (`email_a_confirmar`).
  // O convite é amarrado ao e-mail, e para essa conta o e-mail não prova nada: a
  // senha foi escolhida por quem comprou, e o provedor de auth a marca como
  // confirmada. Sem esta recusa, quem ocupasse o e-mail de um convidado pelo
  // checkout e tivesse o link virava membro da organização que convidou
  // (auditoria run-6, C9). O retorno pelo Google reivindica a conta — e limpa a
  // marca — antes de chegar aqui, então esse caminho segue funcionando.
  const { data: conta, error: erroDaConta } = await admin.auth.admin.getUserById(userId);
  if (erroDaConta || !conta?.user) return { ok: false, motivo: "internal_error" };
  if (precisaConfirmarEmail(conta.user)) return { ok: false, motivo: "invalid_or_expired" };

  try {
    return await comCotaDeEquipe(
      admin,
      payload.organization_id,
      { userId, email: payload.email },
      async () => {
        // Convite REVOGADO na tela de Equipe. Sem linha, recusa — ver abaixo.
        // A linha é procurada só pelo id — e, se existe, tem de dizer o MESMO que o
        // token: organização, papel e e-mail (auditoria de 14/12/2026). Antes a
        // busca filtrava pela organização do próprio token, e um token assinado com
        // o id de um convite de OUTRA organização simplesmente "não achava linha" e
        // seguia como convite antigo.
        const { data: linhaDoConvite } = await admin
          .from("team_invites")
          .select("revoked_at, organization_id, role, email, accepted_by")
          .eq("id", payload.invite_id)
          .maybeSingle();
        // SEM LINHA, NÃO HÁ CONVITE (auditoria run-6, reforço). O token vive 24 h e
        // toda emissão grava a linha desde a 0238 (o convite do dono, criado pelo
        // painel, também, desde esta rodada): um token sem linha hoje só sai de
        // linha APAGADA ou de gravação que falhou depois do envio — e aceitá-lo
        // "como convite antigo" fazia apagar a linha virar desfazer a revogação.
        if (!linhaDoConvite) return { ok: false, motivo: "invalid_or_expired" };
        {
          const confere =
            linhaDoConvite.organization_id === payload.organization_id &&
            linhaDoConvite.role === payload.role &&
            String(linhaDoConvite.email).trim().toLowerCase() ===
              payload.email.trim().toLowerCase();
          if (!confere || linhaDoConvite.revoked_at) {
            return { ok: false, motivo: "invalid_or_expired" };
          }
          // Convite já ACEITO por outra conta não vale de novo (auditoria run-6,
          // reforço): nas 24 h do token, outra conta com o mesmo e-mail (e-mail
          // trocado, conta recriada) entrava pelo mesmo link. Quem aceitou pode
          // repetir — clicar duas vezes não é motivo de recusa.
          const aceitoPor = (linhaDoConvite as { accepted_by?: string | null }).accepted_by;
          if (aceitoPor && aceitoPor !== userId) {
            return { ok: false, motivo: "invalid_or_expired" };
          }
        }

        // Org, papel e convidador vêm EXCLUSIVAMENTE do token assinado; o usuário,
        // de quem chamou. Nada aqui vem de body de requisição.
        const { data: resultado, error } = await admin.rpc("fn_accept_team_invite", {
          p_interface_settings: payload.interface_settings ?? { preset: "completa" },
          p_user: userId,
          p_org: payload.organization_id,
          p_role: payload.role,
          p_invited_by: payload.invited_by ?? null,
          p_issued_at: payload.iat ? new Date(payload.iat * 1000).toISOString() : null,
          p_invited_at: new Date((payload.iat ?? payload.exp - 86400) * 1000).toISOString(),
        });

        if (error) {
          return {
            ok: false,
            // 42501 é a recusa da própria função (convite revogado ou posterior à
            // revogação) — não é falha de infraestrutura e não merece 500.
            motivo: error.code === "42501" ? "invalid_or_expired" : "internal_error",
          };
        }

        if (resultado.changed) {
          await audit({
            action: "member.accepted",
            actorUserId: userId,
            organizationId: payload.organization_id,
            resourceType: "membership",
            resourceId: resultado.id,
            metadata: { invite_id: payload.invite_id, role: payload.role },
            requestId: requestId ?? null,
          });
        }

        // Fecha o convite na aba Membros. Idempotente: `is("accepted_at", null)` faz
        // o replay do mesmo token não mexer em nada, e `is("revoked_at", null)` impede
        // que uma corrida marque como aceito um convite cancelado no mesmo instante.
        await admin
          .from("team_invites")
          .update({ accepted_at: new Date().toISOString(), accepted_by: userId })
          .eq("id", payload.invite_id)
          .eq("organization_id", payload.organization_id)
          .is("accepted_at", null)
          .is("revoked_at", null);

        // Sem isto a pessoa entra sem organização escolhida e o app não sabe qual
        // mostrar — o mesmo motivo pelo qual o botão de aceite sempre gravou aqui.
        (await cookies()).set("active_org", payload.organization_id, {
          httpOnly: true,
          sameSite: "strict",
          secure: cookieSecure(),
          path: "/",
          maxAge: 60 * 60 * 24 * 30,
        });

        return {
          ok: true,
          membershipId: resultado.id as string,
          mudou: Boolean(resultado.changed),
        };
      },
    );
  } catch (error) {
    // O fluxo de convite já oferece pedir ao administrador um novo link. O
    // usuário existente continua conseguindo entrar com o vínculo atual.
    return {
      ok: false,
      motivo: "internal_error",
      ...(error instanceof ErroDaCotaDeEquipe || error instanceof ErroDaReservaDeCota
        ? { message: error.message }
        : {}),
    };
  }
}
