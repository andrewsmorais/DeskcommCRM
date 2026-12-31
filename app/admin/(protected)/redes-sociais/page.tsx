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
 * O app da Meta (Instagram e Messenger) e o do TikTok são da INSTALAÇÃO: cadastrados uma vez aqui, todas as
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
  const campos = (grupo: "instagram" | "facebook" | "tiktok") =>
    linhas
      .filter((l) => l.definicao.chave.toLowerCase().startsWith(grupo))
      .map((linha) => <CampoEditavel key={linha.definicao.chave} linha={linha} idioma={idioma} />);

  let enderecos: Record<"instagramVolta" | "instagramAviso" | "facebookVolta" | "facebookAviso" | "tiktokVolta", string> | null = null;
  try {
    enderecos = {
      instagramVolta: enderecoDaVolta("instagram"),
      instagramAviso: enderecoDoWebhook("instagram"),
      facebookVolta: enderecoDaVolta("facebook"),
      facebookAviso: enderecoDoWebhook("facebook"),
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
          <li>{t("Entre em developers.facebook.com/apps e clique em Criar app. Escolha o caso de uso “Gerenciar mensagens e conteúdo no Instagram” e o seu portfólio empresarial.")}</li>
          <li>{t("Em business.facebook.com/settings, confira se o seu Instagram está nesse portfólio. Se ele estiver ligado a uma Página do Facebook, ela precisa estar no mesmo portfólio.")}</li>
          <li>{t("De volta ao app, em Casos de uso › Personalizar › Permissões, adicione business_management, pages_show_list e instagram_manage_comments.")}</li>
          <li>{t("Em “Configuração da API com login unificado”, crie uma configuração a partir do modelo. Marque contas do Instagram e Páginas, e as permissões instagram_basic, instagram_manage_messages, instagram_manage_comments, business_management e pages_show_list.")}</li>
          <li>{t("Confira se a configuração mostra a etiqueta “Instagram Login Compatible”. Sem ela, o cliente não vê a opção de entrar com o Instagram: crie outra configuração a partir do modelo.")}</li>
          <li>{t("Na mesma tela, cole o endereço de volta em URL de redirecionamento.")}</li>
          <li>{t("Copie o ID da configuração e, em Configurações do app › Básico, o ID do app e a chave secreta. Cole os três nos campos abaixo.")}</li>
          <li>{t("Em Funções do app, adicione o seu Instagram como testador e aceite o convite no Instagram, em Configurações › Permissões de sites › Apps e sites. Depois publique o app.")}</li>
          <li>{t("Com isso a sua conta já funciona. Para os seus clientes conectarem a deles, peça à Meta a Análise do app com acesso avançado às mesmas permissões.")}</li>
        </ol>
        {enderecos && (
          <div className="flex flex-col gap-3">
            <ParaCopiar rotulo={t("Endereço de volta (redirecionamento)")} valor={enderecos.instagramVolta} />
            <p className="text-sm text-muted-foreground">
              {t("O sistema cadastra o recebimento das mensagens sozinho. Os dois abaixo só servem se a Meta pedir.")}
            </p>
            <ParaCopiar rotulo={t("Endereço de aviso (webhook)")} valor={enderecos.instagramAviso} />
            <ParaCopiar rotulo={t("Token de verificação")} valor={tokenDeVerificacao()} />
          </div>
        )}
        {campos("instagram")}
      </section>

      <section className="flex flex-col gap-4 rounded-lg border border-border p-5">
        <h2 className="text-lg font-semibold">Messenger</h2>
        <p className="text-sm text-muted-foreground">
          {t("Usa o mesmo app da Meta do Instagram. Falta só uma segunda configuração de login.")}
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>{t("No mesmo app, adicione o caso de uso “Interagir com clientes no Messenger”.")}</li>
          <li>{t("Em Casos de uso › Personalizar › Permissões, adicione pages_messaging, pages_manage_metadata, pages_read_engagement, pages_read_user_content e pages_manage_engagement.")}</li>
          <li>{t("Em “Login do Facebook para Empresas” › Configurações, crie uma configuração com token de acesso de usuário do sistema, sem data para vencer. Em ativos, marque Páginas. Em permissões, marque as cinco acima, business_management e pages_show_list.")}</li>
          <li>{t("Ainda no Login do Facebook para Empresas, cole o endereço de volta em “URIs de redirecionamento do OAuth válidos”.")}</li>
          <li>{t("Copie o ID dessa configuração e cole no campo abaixo.")}</li>
        </ol>
        {enderecos && (
          <div className="flex flex-col gap-3">
            <ParaCopiar rotulo={t("Endereço de volta (redirecionamento)")} valor={enderecos.facebookVolta} />
            <p className="text-sm text-muted-foreground">
              {t("O sistema cadastra o recebimento das mensagens sozinho. Os dois abaixo só servem se a Meta pedir.")}
            </p>
            <ParaCopiar rotulo={t("Endereço de aviso (webhook)")} valor={enderecos.facebookAviso} />
            <ParaCopiar rotulo={t("Token de verificação")} valor={tokenDeVerificacao()} />
          </div>
        )}
        {campos("facebook")}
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
