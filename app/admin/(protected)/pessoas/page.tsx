import { randomUUID } from "node:crypto";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROTULO_DA_SITUACAO, ROTULO_DO_PLANO } from "@/lib/admin/metricas";
import { buscarPessoas, termoValido, tipoDoTermo, TERMO_MINIMO, type OndeAchou } from "@/lib/admin/painel-do-dono";
import { audit } from "@/lib/audit";
import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";
import { loadAuthUser } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";

export const metadata = { title: "Buscar pessoa — Admin Plataforma" };
export const dynamic = "force-dynamic";

const ONDE: Record<OndeAchou, string> = {
  empresa: "Nome da empresa",
  documento: "CPF/CNPJ",
  email: "E-mail",
  nome: "Nome",
  telefone: "Telefone",
  pagador_asaas: "Pagador no Asaas",
};

/**
 * Buscar uma pessoa por nome, e-mail, telefone ou CPF/CNPJ (pedido do dono,
 * 15/12/2026). É a porta dos dados pessoais de TODAS as empresas: o gate se
 * repete aqui, e toda busca vira `platform_admin.pessoa_buscada` na auditoria —
 * com o TIPO do termo e quantos resultados vieram, nunca o termo (que é o
 * próprio dado pessoal).
 */
export default async function BuscarPessoaPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requirePlatformAdmin();
  const usuario = await loadAuthUser();
  const idioma = usuario?.idioma ?? IDIOMA_PADRAO;
  const t = (texto: string) => traduzir(texto, idioma);
  const tag = tagDeIdioma(idioma);

  const { q } = await searchParams;
  const termo = termoValido(q);
  const leitura = termo ? await buscarPessoas(termo, 50) : null;

  if (termo && leitura?.ok) {
    void audit({
      action: "platform_admin.pessoa_buscada",
      actorUserId: ctx.user.id,
      actingAsPlatformAdmin: true,
      bypassedRls: true,
      resourceType: "organization",
      requestId: randomUUID(),
      metadata: { tipo_do_termo: tipoDoTermo(termo), resultados: leitura.dados.total },
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Buscar pessoa")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Ache um cliente pelo nome, e-mail, telefone, CPF ou CNPJ e veja o histórico inteiro dele.")}
        </p>
      </div>

      <form method="get" action="/admin/pessoas" className="flex flex-wrap items-end gap-3" role="search">
        <label className="min-w-64 flex-1 space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">{t("Nome, e-mail, telefone, CPF ou CNPJ")}</span>
          <Input
            name="q"
            defaultValue={q ?? ""}
            maxLength={120}
            autoFocus
            placeholder={t("Ex.: Maria, maria@email.com, 123.456.789-09")}
          />
        </label>
        <Button type="submit">{t("Buscar")}</Button>
      </form>

      {q && !termo ? (
        <p className="text-sm text-muted-foreground">
          {t("Digite pelo menos")} {TERMO_MINIMO} {t("letras ou números.")}
        </p>
      ) : null}

      {leitura && !leitura.ok ? (
        <p role="alert" className="rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-fg">
          {t("Não consegui buscar agora. Tente de novo em instantes.")}
        </p>
      ) : null}

      {leitura?.ok ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("Resultados")} ({leitura.dados.total.toLocaleString(tag)})
            </CardTitle>
            {leitura.dados.total > leitura.dados.resultados.length ? (
              <CardDescription>
                {t("Mostrando os")} {leitura.dados.resultados.length} {t("mais recentes. Refine a busca para achar os outros.")}
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent>
            {leitura.dados.resultados.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t("Ninguém encontrado com essa busca.")}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Empresa")}</TableHead>
                    <TableHead>{t("Contato")}</TableHead>
                    <TableHead>{t("CPF/CNPJ")}</TableHead>
                    <TableHead>{t("Plano")}</TableHead>
                    <TableHead>{t("Situação")}</TableHead>
                    <TableHead>{t("Achado em")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leitura.dados.resultados.map((r) => (
                    <TableRow key={r.organization_id}>
                      <TableCell>
                        <Link href={`/admin/pessoas/${r.organization_id}`} className="font-medium text-primary hover:underline">
                          {r.empresa}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {t("Entrou em")} {new Date(r.entrou_em).toLocaleDateString(tag)}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">
                        {r.nome ? <p className="font-medium">{r.nome}</p> : null}
                        {r.email ? <p>{r.email}</p> : null}
                        {r.telefone ? <p>{r.telefone}</p> : null}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">{r.documento ?? "—"}</TableCell>
                      <TableCell>{ROTULO_DO_PLANO[r.plano] ?? r.plano}</TableCell>
                      <TableCell>{t(ROTULO_DA_SITUACAO[r.situacao] ?? r.situacao)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {(r.onde ?? []).map((o) => t(ONDE[o] ?? o)).join(", ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
