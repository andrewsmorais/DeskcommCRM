import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { signOut } from "@/app/actions/auth/signOut";
import { precisaConfirmarEmail } from "@/lib/auth/email-a-confirmar";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { createClient } from "@/lib/supabase/server";

import { EnviarLink } from "./enviar-link";

export const metadata = { title: "Confirme seu e-mail" };

/**
 * Tela de quem criou a conta pela página de vendas e ainda não abriu o link do
 * e-mail. O `proxy.ts` manda para cá toda tela do CRM até a confirmação
 * (`lib/auth/email-a-confirmar.ts`).
 *
 * Irmã de `/acesso-revogado`: um estado bloqueado com tela que o nomeia e com
 * saída — mandar o link de novo, ou sair. Fora da árvore de `app/app/layout.tsx`,
 * então resolve o idioma direto, como ela.
 */
export default async function ConfirmarEmailPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!precisaConfirmarEmail(user)) redirect("/app");

  const idioma = normalizarIdioma((user.user_metadata?.locale as string | undefined) ?? null);
  const t = (texto: string) => traduzir(texto, idioma);
  const jaEnviado = typeof user.app_metadata?.confirmacao_enviada_em === "string";

  return (
    <IdiomaProvider locale={idioma}>
      <main className="flex min-h-screen items-center justify-center p-8">
        <Card className="w-full max-w-md space-y-4 p-8 text-center" data-testid="confirmar-email">
          <h1 className="text-2xl font-semibold">{t("Confirme seu e-mail")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("Enviamos um link de confirmação para o seu e-mail:")}{" "}
            <strong className="text-foreground">{user.email}</strong>
          </p>
          <p className="text-sm text-muted-foreground">
            {t("Abra o e-mail e clique em Confirmar meu e-mail para entrar.")}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("Não achou? Olhe também a caixa de spam e a aba Promoções.")}
          </p>
          <EnviarLink enviarAoAbrir={!jaEnviado} />
          <form action={signOut}>
            <Button type="submit" variant="ghost" className="w-full">
              {t("Sair")}
            </Button>
          </form>
        </Card>
      </main>
    </IdiomaProvider>
  );
}
