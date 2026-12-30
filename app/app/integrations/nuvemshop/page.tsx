/**
 * Nuvemshop integration status page.
 *
 * Dois jeitos de ligar: pelo código que o lojista gera (sempre disponível) e
 * pelo aplicativo de parceiro (só quando a instalação tem as credenciais). Loja
 * com o código recusado volta ao formulário, dizendo o que aconteceu.
 */

import { Storefront } from "@/lib/ui/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/nuvemshop/config";
import { MODO_CODIGO } from "@/lib/nuvemshop/pedidos-por-leitura";
import { ConnectButton, DisconnectButton } from "./_components/ConnectButton";
import { FormularioDoCodigo } from "./_components/FormularioDoCodigo";
import { StatusToast } from "./_components/StatusToast";
import { Suspense } from "react";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { traduzir } from "@/lib/i18n/dicionario";

/** Estados em que a loja ainda responde (os mesmos de `lib/nuvemshop/captacao.ts`). */
const CONECTADA = new Set(["healthy", "rate_limited"]);

interface IntegrationRow {
  id: string;
  status: string;
  scopes: string[];
  store_metadata: { store_id?: string; modo?: string } | null;
  webhook_subscriptions: Record<string, { id: number | null; error?: string }> | null;
  last_sync_at: string | null;
}

async function loadIntegration(orgId: string): Promise<IntegrationRow | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("tenant_integrations")
    .select("id, status, scopes, store_metadata, webhook_subscriptions, last_sync_at")
    .eq("organization_id", orgId)
    .eq("provider", "nuvemshop")
    .maybeSingle();
  return (data as IntegrationRow | null) ?? null;
}

export default async function NuvemshopIntegrationPage() {
  const user = await loadAuthUser();
  const activeOrg = user ? await resolveActiveOrg(user) : null;
  const configured = isConfigured();
  const idioma = normalizarIdioma(user?.locale ?? null);

  const integration = activeOrg ? await loadIntegration(activeOrg.orgId) : null;
  const porCodigo = integration?.store_metadata?.modo === MODO_CODIGO;

  const isAdmin = activeOrg?.role === "admin" || (user?.is_platform_admin === true && !user.support);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Suspense fallback={null}>
        <StatusToast />
      </Suspense>

      <header className="flex items-start gap-4">
        <div className="rounded-md border border-border bg-surface p-3">
          <Storefront size={28} weight="duotone" className="text-muted-foreground" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Nuvemshop</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {traduzir(
              "Pedidos, Pix e boleto gerados, pagamentos e carrinhos abandonados da loja viram contato e negócio no funil, em todos os planos.",
              idioma,
            )}
          </p>
        </div>
      </header>

      {!integration || !CONECTADA.has(integration.status) ? (
        <Card>
          <CardHeader>
            <CardTitle>{traduzir("Conectar Nuvemshop", idioma)}</CardTitle>
            <CardDescription>
              {traduzir(
                integration && integration.status !== "disconnected"
                  ? "A Nuvemshop parou de aceitar o código desta loja. Gere um novo e conecte de novo."
                  : "Você precisa do endereço da loja e de um código que a própria Nuvemshop gera.",
                idioma,
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FormularioDoCodigo disabled={!isAdmin} />
            {configured ? (
              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-sm text-muted-foreground">
                  {traduzir("Ou autorize o aplicativo direto na sua loja:", idioma)}
                </p>
                <ConnectButton disabled={!isAdmin} />
              </div>
            ) : null}
            {!isAdmin ? (
              <p className="text-xs text-muted-foreground">
                {traduzir("Somente administradores podem conectar integrações.", idioma)}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                {traduzir("Conectado", idioma)}
                <Badge variant="success">{traduzir("Ativa", idioma)}</Badge>
              </CardTitle>
              <CardDescription>
                {traduzir("Loja", idioma)} #{integration.store_metadata?.store_id ?? "—"} ·{" "}
                {traduzir("última sync:", idioma)}{" "}
                {integration.last_sync_at
                  ? new Date(integration.last_sync_at).toLocaleString(tagDeIdioma(idioma))
                  : "—"}
              </CardDescription>
            </div>
            {isAdmin ? <DisconnectButton /> : null}
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {traduzir(
                "Os pedidos entram pela fonte “Nuvemshop” em Webhooks › Receber dados (ela nasce na primeira venda); lá você troca o funil e a etapa. Os carrinhos abandonados são lidos a cada 15 minutos.",
                idioma,
              )}
            </p>
            {porCodigo ? (
              <p className="text-muted-foreground">
                {traduzir("Os pedidos são lidos a cada 5 minutos.", idioma)}
              </p>
            ) : (
              <>
            <div>
              <span className="font-medium">{traduzir("Escopos:", idioma)}</span>{" "}
              {integration.scopes.length > 0 ? (
                <span className="text-muted-foreground">{integration.scopes.join(", ")}</span>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
            <div>
              <span className="font-medium">{traduzir("Webhooks registrados:", idioma)}</span>{" "}
              <span className="text-muted-foreground">
                {integration.webhook_subscriptions
                  ? Object.entries(integration.webhook_subscriptions).filter(
                      ([, v]) => v.id !== null,
                    ).length
                  : 0}{" "}
                / 8
              </span>
            </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
