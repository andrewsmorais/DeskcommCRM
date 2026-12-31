import { notFound } from "next/navigation";

import { CampoEditavel } from "@/components/admin/CampoDaInstalacao";
import { loadAuthUser } from "@/lib/auth/server";
import { tokenDeVerificacao } from "@/lib/channels/diretas/apps";
import { enderecoDaVolta, enderecoDoWebhook } from "@/lib/channels/diretas/conectar";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { CATALOGO_DA_INSTALACAO } from "@/lib/instalacao/catalogo";
import { estadoParaTela } from "@/lib/instalacao/config";

import { ParaCopiar } from "./_copiar";

export const metadata = { title: "Redes sociais da plataforma" };
export const dynamic = "force-dynamic";

/**
 * O app do Instagram e o do TikTok são da INSTALAÇÃO: cadastrados uma vez aqui, todas as
 * empresas conectam a conta delas com um clique, sem ver chave nenhuma. O Telegram não
 * tem app: cada empresa cria o próprio robô em Conexões.
 */
export default async function Page() {
  const usuario = await loadAuthUser();
  if (!usuario?.is_platform_admin) notFound();
  const idioma = normalizarIdioma(usuario.locale);
  const t = (s: string) => traduzir(s, idioma);

  const linhas = await Promise.all(
    CATALOGO_DA_INSTALACAO.filter((d) => d.telaDona === "redes").map(async (definicao) => ({
      definicao,
      estado: await estadoParaTela(definicao.chave, definicao.natureza === "segredo"),
    })),
  );
  const campos = (grupo: "instagram" | "tiktok") =>
    linhas
      .filter((l) => l.definicao.chave.toLowerCase().startsWith(grupo))
      .map((linha) => <CampoEditavel key={linha.definicao.chave} linha={linha} idioma={idioma} />);

  let enderecos: Record<"instagramVolta" | "instagramAviso" | "tiktokVolta", string> | null = null;
  try {
    enderecos = {
      instagramVolta: enderecoDaVolta("instagram"),
      instagramAviso: enderecoDoWebhook("instagram"),
      tiktokVolta: enderecoDaVolta("tiktok"),
    };
  } catch {
    enderecos = null;
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-6">
      <header>
        <h1 className="text-2xl font-semibold">{t("Redes sociais")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Cadastre uma vez o app de cada rede. Depois, cada empresa conecta a conta dela em Conexões, sem ver chave nenhuma.")}
        </p>
      </header>
      {!enderecos && (
        <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
          {t("O endereço público da instalação (com https) ainda não foi configurado.")}
        </p>
      )}

      <section className="flex flex-col gap-4 rounded-lg border border-border p-5">
        <h2 className="text-lg font-semibold">Instagram</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>{t("Entre em developers.facebook.com, abra o seu app (ou crie um do tipo Empresa) e adicione o produto Instagram.")}</li>
          <li>{t("Em “API do Instagram com login do Instagram”, copie o ID e a chave secreta do app do Instagram e cole nos campos abaixo. Não são os mesmos do app do WhatsApp.")}</li>
          <li>{t("Em “Configurar webhooks”, cole o endereço de aviso e o token de verificação e marque: messages, message_edit, messaging_postbacks, messaging_referral, messaging_seen, comments e live_comments.")}</li>
          <li>{t("Em “Configurar o login comercial do Instagram”, cole o endereço de volta.")}</li>
          <li>{t("Para testar, adicione o seu Instagram como testador do app. Para os seus clientes usarem, peça a Análise do app com as permissões instagram_business_basic, instagram_business_manage_messages e instagram_business_manage_comments.")}</li>
        </ol>
        {enderecos && (
          <div className="flex flex-col gap-3">
            <ParaCopiar rotulo={t("Endereço de aviso (webhook)")} valor={enderecos.instagramAviso} />
            <ParaCopiar rotulo={t("Token de verificação")} valor={tokenDeVerificacao()} />
            <ParaCopiar rotulo={t("Endereço de volta (redirecionamento)")} valor={enderecos.instagramVolta} />
          </div>
        )}
        {campos("instagram")}
      </section>

      <section className="flex flex-col gap-4 rounded-lg border border-border p-5">
        <h2 className="text-lg font-semibold">TikTok</h2>
        <p className="text-sm text-muted-foreground">
          {t("O TikTok só libera as mensagens depois de analisar a sua empresa, e isso pode levar semanas. Peça antes de prometer a clientes.")}
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>{t("Entre em business-api.tiktok.com, cadastre-se como desenvolvedor e crie um app com a permissão de contas do TikTok.")}</li>
          <li>{t("Com o app aprovado, peça o acesso à Business Messaging API e responda ao questionário que eles mandam por e-mail.")}</li>
          <li>{t("No app, cole o endereço de volta no campo de redirecionamento da conta (account holder).")}</li>
          <li>{t("Copie o ID, a chave secreta e o link de autorização da conta (account holder authorization URL) e cole nos campos abaixo.")}</li>
        </ol>
        {enderecos && <ParaCopiar rotulo={t("Endereço de volta (redirecionamento)")} valor={enderecos.tiktokVolta} />}
        {campos("tiktok")}
      </section>

      <section className="flex flex-col gap-2 rounded-lg border border-border p-5">
        <h2 className="text-lg font-semibold">Telegram</h2>
        <p className="text-sm text-muted-foreground">
          {t("Não precisa de nada aqui. Cada empresa cria o próprio robô no Telegram e cola o token em Conexões › Redes sociais.")}
        </p>
      </section>
    </div>
  );
}
