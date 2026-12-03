/**
 * "Confirme seu e-mail" para a conta criada pela PÁGINA DE VENDAS (decisão do
 * dono do ChatAI Online em 03/12/2026).
 *
 * O checkout criava a conta já confirmada: qualquer pessoa cadastrava o e-mail
 * de outra e entrava no CRM com ele. A página de vendas agora marca a conta com
 * `app_metadata.email_a_confirmar = true` (só o service_role grava
 * `app_metadata`; a pessoa não consegue tirar a marca sozinha), e o `proxy.ts`
 * fecha o CRM até o link do e-mail ser aberto (`/auth/confirmar-email`).
 *
 * Por que uma marca nossa e não o "Confirm email" do provedor de login: aquela
 * opção vale para o projeto inteiro e varia de instalação para instalação (é a
 * configuração do Supabase do cliente), e com ela ligada a página de vendas não
 * conseguiria entrar na conta para terminar uma compra interrompida. A marca só
 * existe em quem veio do checkout; conta de convite, de cadastro pela tela e o
 * dono da instalação nunca a têm.
 *
 * Este arquivo é PURO (sem `node:crypto`, sem banco): o `proxy.ts` o importa.
 */

export const MARCA_EMAIL_A_CONFIRMAR = "email_a_confirmar";

/** Onde a pessoa com e-mail por confirmar ainda pode ir. */
const LIVRES: RegExp[] = [/^\/confirmar-email$/, /^\/auth\//, /^\/login(\/.*)?$/];

export function precisaConfirmarEmail(
  user: { app_metadata?: Record<string, unknown> | null } | null | undefined,
): boolean {
  return user?.app_metadata?.[MARCA_EMAIL_A_CONFIRMAR] === true;
}

export function livreSemConfirmar(pathname: string): boolean {
  return LIVRES.some((r) => r.test(pathname));
}
