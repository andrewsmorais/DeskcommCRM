import { signOut } from "@/app/actions/auth/signOut";
import { OutrasOrganizacoes } from "@/app/onboarding/_components/OutrasOrganizacoes";
import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import { emailDeSuporte } from "@/lib/branding/saida";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { traduzir } from "@/lib/i18n/dicionario";

export const metadata = {
  title: "Conta suspensa",
};

/**
 * Esta tela entregava o NOSSO endereço de suporte ao cliente de um revendedor —
 * e aqui isso é ativamente errado: quem suspendeu a conta foi o revendedor, e
 * escrever para nós não desbloqueia nada. O endereço agora sai de
 * `SUPPORT_EMAIL` (o do operador) e, quando ninguém configurou, o parágrafo do
 * contato simplesmente NÃO renderiza. Cair de volta num endereço do produto
 * seria o defeito de volta, com o agravante de parecer resolvido.
 */
export default async function AccountSuspendedPage() {
  const suporte = await emailDeSuporte();
  // Rota fora da árvore de `app/app/layout.tsx` — sem o `IdiomaProvider` de lá, então
  // resolve o idioma direto, como `admin/forbidden/page.tsx`. Quem chega aqui
  // normalmente tem sessão do Supabase Auth (a suspensão é regra do produto,
  // não um ban de autenticação), mas `user` fica opcional por segurança.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const idioma = normalizarIdioma(
    (user?.user_metadata?.locale as string | undefined) ?? null,
  );

  // Quem participa de outra empresa precisa de uma porta até ela: o seletor do topo
  // mora em /app, que está fechado. Leitura que falha só esconde o botão — esta tela
  // não pode cair por causa dele.
  const conta = await loadAuthUser().catch(() => null);
  const ativa = conta && !conta.support ? await resolveActiveOrg(conta) : null;
  const outras = ativa
    ? (conta?.organizations ?? [])
        .filter((o) => o.organization_id !== ativa.orgId && o.organization_status !== "suspended")
        .map((o) => ({ id: o.organization_id, nome: o.organization_name }))
    : [];

  return (
    <IdiomaProvider locale={idioma}>
      <main className="flex min-h-screen items-center justify-center p-8">
        <Card className="w-full max-w-md p-8 text-center space-y-4">
          <h1 className="text-2xl font-semibold">{traduzir("Conta suspensa", idioma)}</h1>
          {suporte ? (
            <p className="text-sm text-muted-foreground">
              {traduzir("Sua conta está suspensa. Entre em contato com", idioma)}{" "}
              <a
                href={`mailto:${suporte}`}
                className="underline underline-offset-4 hover:text-foreground transition-colors"
              >
                {suporte}
              </a>{" "}
              {traduzir("para mais informações.", idioma)}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {traduzir(
                "Sua conta está suspensa. Fale com quem administra este sistema para saber o motivo e como reativá-la.",
                idioma,
              )}
            </p>
          )}
          {outras.length > 0 ? <OutrasOrganizacoes outras={outras} /> : null}
          <form action={signOut} className="pt-2">
            <Button type="submit" variant="outline">
              {traduzir("Sair", idioma)}
            </Button>
          </form>
        </Card>
      </main>
    </IdiomaProvider>
  );
}
