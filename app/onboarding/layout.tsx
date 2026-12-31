import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK, type Role } from "@/lib/auth/types";
import { loadOnboardingState } from "@/app/actions/onboarding/_shared";
import { Stepper } from "./_components/Stepper";
import { OutrasOrganizacoes } from "./_components/OutrasOrganizacoes";
import { SkipToEnd } from "./_components/SkipToEnd";
import { SimboloDoProduto } from "@/components/branding/MarcaDoProduto";
import { branding, marcaEhADoProduto } from "@/lib/branding";
import { passosVisiveis } from "@/lib/onboarding/passos";
import { env } from "@/lib/env";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { traduzir } from "@/lib/i18n/dicionario";
import { getOrganizationBilling } from "@/lib/billing";
import { decidirAcessoPeloPlano } from "@/lib/billing/exigencia";
import { signOut } from "@/app/actions/auth/signOut";
import { Button } from "@/components/ui/button";
import { FalhaNaLeituraDoPlano, ResumoDoPlano } from "@/components/app/EstadoDoPlano";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth();
  // Ver `app/app/layout.tsx`: o login monta a tela sem passar pelo `proxy.ts`.
  if (user.email_a_confirmar) redirect("/confirmar-email");
  const activeOrg = await resolveActiveOrg(user);
  // Acompanhamento observa a organização incompleta no shell com saída explícita.
  if (user.support) redirect("/app/inbox");
  // Sem organização o onboarding não tem o que mostrar — mas mandar para
  // `/login` fechava o círculo: quem entrasse de novo voltaria para cá. A saída
  // é a tela que CRIA a organização que falta.
  if (!activeOrg) redirect("/get-started");

  const { state, onboardedAt } = await loadOnboardingState(activeOrg.orgId);
  if (onboardedAt) redirect("/app/inbox");
  // A configuração inicial é de quem administra (as actions recusam os outros
  // papéis — ver `requireOnboardingCtx`). Quem foi convidado antes de o dono
  // terminar cai aqui pelo layout de /app; em vez de um assistente cujos botões
  // falham, vê o aviso de esperar.
  const quemConfigura = (ROLE_RANK[activeOrg.role as Role] ?? 0) >= ROLE_RANK.admin;
  const leituraDoPlano = await getOrganizationBilling(activeOrg.orgId);
  // Sem plano ativo (Pix gerado e não pago), o assistente não fecha: o WhatsApp é
  // recusado e o atendente fica em rascunho. Vai para a tela que tem a fatura; pago,
  // ela devolve para cá (auditoria run-11, LOGIN-5).
  if (!decidirAcessoPeloPlano(leituraDoPlano, { isento: user.is_platform_admin }).liberado)
    redirect("/assinatura");

  // Os passos que ESTA instalação oferece, com o que já foi resolvido. O
  // indicador não decide mais nada sozinho — ele desenha o que recebe.
  const passos = passosVisiveis({ lojaLigada: env.NUVEMSHOP_ENABLED }).map((p) => ({
    segmento: p.segmento,
    rotulo: p.rotulo,
    cumprido: p.cumprido(state),
  }));

  const isDev = process.env.NODE_ENV !== "production";
  const marca = branding();

  return (
    <IdiomaProvider locale={user.idioma}>
      <div className="flex min-h-screen flex-col bg-muted/40">
        <header className="border-b bg-background">
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-6 py-4">
            <div className="flex items-center gap-3">
              {/* O nome está escrito logo abaixo — o símbolo é reforço, não legenda. */}
              {marcaEhADoProduto(marca) && (
                <SimboloDoProduto nome={marca.name} decorativo className="h-9 w-9" />
              )}
              <div>
                <p className="text-xs tracking-wider text-muted-foreground uppercase">
                  {marca.name}
                </p>
                <h1 className="text-lg font-semibold tracking-tight">{activeOrg.name}</h1>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {/*
                A SAÍDA, para quem tem outra organização. Ver o cabeçalho de
                `OutrasOrganizacoes`: sem ela, trocar de organização pelo seletor
                do topo levava a um wizard sem porta de volta — o layout de `/app`
                sai da árvore e leva o `TenantSwitcher` junto.
              */}
              <OutrasOrganizacoes
                outras={user.organizations
                  .filter((o) => o.organization_id !== activeOrg.orgId)
                  .map((o) => ({ id: o.organization_id, nome: o.organization_name }))}
              />
              {isDev ? <SkipToEnd /> : null}
              <form action={signOut}>
                <Button type="submit" variant="ghost" size="sm">
                  {traduzir("Sair", user.idioma)}
                </Button>
              </form>
            </div>
          </div>
          <div className="mx-auto w-full max-w-3xl px-4 pb-2">
            <Stepper passos={passos} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
          {!leituraDoPlano.ok ? (
            <FalhaNaLeituraDoPlano reason={leituraDoPlano.reason} />
          ) : leituraDoPlano.billing ? (
            <ResumoDoPlano
              billing={{
                plan_name: leituraDoPlano.billing.plan_name,
                billing_cycle: leituraDoPlano.billing.billing_cycle,
                status: leituraDoPlano.billing.status,
              }}
            />
          ) : null}
          {quemConfigura ? (
            children
          ) : (
            <div
              className="rounded-lg border bg-background p-6 text-sm"
              data-testid="onboarding-aguardando-admin"
            >
              <p className="font-medium">
                {traduzir(
                  "A configuração inicial está sendo feita por quem administra a organização.",
                  user.idioma,
                )}
              </p>
              <p className="mt-2 text-muted-foreground">
                {traduzir(
                  "Assim que ela terminar, você entra direto no sistema. Se demorar, fale com o administrador.",
                  user.idioma,
                )}
              </p>
            </div>
          )}
        </main>
      </div>
    </IdiomaProvider>
  );
}
