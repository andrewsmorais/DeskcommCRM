import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { revogarChaveDeLeitura } from "@/app/actions/admin/chaveDeLeitura";
import { listarChaves } from "@/lib/admin/chave-de-leitura";
import { comandoDoHermes } from "@/lib/admin/comando-do-hermes";
import { FERRAMENTAS_DO_DONO } from "@/lib/admin/mcp-do-dono";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { loadAuthUser } from "@/lib/auth/server";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";

import { CriarChave } from "./_criar-chave";

export const metadata = { title: "Assistente do dono — Admin Plataforma" };
export const dynamic = "force-dynamic";

const O_QUE_ELE_FAZ: Record<(typeof FERRAMENTAS_DO_DONO)[number], string> = {
  resumo_da_plataforma: "Os números de hoje: quem está usando, assinaturas, atrasados, cancelados, reembolsos, planos, gasto de IA e pagamentos por mês.",
  buscar_pessoa: "Acha um cliente pelo nome, e-mail, telefone ou CPF/CNPJ (o CPF sai escondido no meio).",
  historico_da_pessoa: "O histórico de um cliente: plano, pagamentos, cancelamento, reembolso e uso do sistema.",
  pessoas_online: "Quantas pessoas estão usando o sistema agora, nas últimas 24 horas e nos últimos 7 dias.",
  clientes_no_periodo:
    "Assinantes num período: quem entrou, assinou, cancelou ou foi reembolsado, por plano e por situação, com a lista se você pedir.",
  linha_do_tempo:
    "Números por hora, dia, semana ou mês: cadastros, assinaturas, cancelamentos, reembolsos, gasto de IA, mensagens e perguntas da Ajuda.",
  gasto_de_ia: "Quanto a IA custou num período, por modelo e por empresa.",
  uso_da_plataforma:
    "O que aconteceu nas empresas num período: mensagens, contatos, vendas ganhas e perdidas, casos e números conectados. Só números.",
  receita_e_lucro: "Receita mensal e anual, churn, custo de IA em reais, custos fixos e lucro líquido.",
  origem_dos_clientes: "De onde vieram os clientes: Google, anúncio, WhatsApp, indicação ou direto.",
};

/**
 * A chave da porta só de leitura do painel do dono, para o assistente do dono
 * (Hermes no Telegram). A página mostra o que ele consegue ler, as chaves
 * criadas (só o começo de cada uma) e o passo a passo para ligar no Hermes.
 */
export default async function AssistenteDoDonoPage() {
  const { platformAdmin } = await requirePlatformAdmin();
  const usuario = await loadAuthUser();
  const idioma = usuario?.idioma ?? IDIOMA_PADRAO;
  const t = (texto: string) => traduzir(texto, idioma);
  const tag = tagDeIdioma(idioma);
  const quando = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(tag, { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—";

  const endereco = `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/api/plataforma/mcp`;
  const chaves = await listarChaves();
  const podeMexer = platformAdmin.scope === "full";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Assistente do dono")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Uma chave para o seu assistente (Hermes, no Telegram) consultar o painel do dono. Ele só LÊ: não manda mensagem, não reembolsa, não cancela e não apaga nada.")}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("O que o assistente consegue ler")}</CardTitle>
          <CardDescription>{t("Cada consulta dele fica registrada na auditoria. O texto das conversas dos clientes fica de fora.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {FERRAMENTAS_DO_DONO.map((f) => (
              <li key={f}>
                <code className="text-xs">{f}</code> — {t(O_QUE_ELE_FAZ[f])}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Criar uma chave")}</CardTitle>
          <CardDescription>{t("A chave aparece uma vez só. Guarde e cole no Hermes, nunca num chat.")}</CardDescription>
        </CardHeader>
        <CardContent>
          {podeMexer ? (
            <CriarChave endereco={endereco} />
          ) : (
            <p className="text-sm text-muted-foreground">{t("Só um dono da plataforma com acesso completo cria chaves.")}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Chaves criadas")}</CardTitle>
        </CardHeader>
        <CardContent>
          {chaves === null ? (
            <p role="alert" className="text-sm text-warning-fg">
              {t("Não consegui ler as chaves agora.")}
            </p>
          ) : chaves.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">{t("Nenhuma chave ainda.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Nome")}</TableHead>
                  <TableHead>{t("Começo da chave")}</TableHead>
                  <TableHead>{t("Criada em")}</TableHead>
                  <TableHead>{t("Último uso")}</TableHead>
                  <TableHead>{t("Situação")}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {chaves.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>
                      <code className="text-xs">{c.token_prefix}…</code>
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">{quando(c.created_at)}</TableCell>
                    <TableCell className="text-xs tabular-nums">{quando(c.last_used_at)}</TableCell>
                    <TableCell>
                      {c.revoked_at ? (
                        <Badge variant="secondary">{t("Revogada")}</Badge>
                      ) : (
                        <Badge>{t("Ativa")}</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {!c.revoked_at && podeMexer ? (
                        <form action={revogarChaveDeLeitura}>
                          <input type="hidden" name="id" value={c.id} />
                          <Button type="submit" size="sm" variant="outline">
                            {t("Revogar")}
                          </Button>
                        </form>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Como ligar no Hermes")}</CardTitle>
          <CardDescription>{t("Na VPS, com a chave copiada. Não cole a chave em nenhum chat.")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>{t("1. Entre na VPS pelo PowerShell (ssh root@IP-DA-VPS).")}</p>
          <p>{t("2. Cole o comando abaixo. Quando aparecer \"Chave:\", cole a chave e aperte Enter uma vez.")}</p>
          <pre className="overflow-x-auto rounded-md border bg-muted p-3 text-xs">{comandoDoHermes(endereco)}</pre>
          <p>{t("3. Deve aparecer \"ligado\". Depois rode: systemctl --user restart hermes-gateway")}</p>
          <p>{t("4. Em \"hermes tools\", ligue as ferramentas de MCP para a plataforma Telegram, se estiverem desligadas.")}</p>
          <p>{t("5. No Telegram, pergunte ao bot: \"quantas assinaturas ativas eu tenho?\"")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
