"use client";

/**
 * Grupos de contatos (pedido do dono, 09/12/2026): criar grupo por planilha,
 * juntar dois ou mais grupos num novo, excluir grupo e mandar uma campanha
 * para vários grupos de uma vez.
 *
 * O grupo é a ETIQUETA do contato (migration 0580). A campanha recebe os
 * grupos marcados no filtro "com alguma etiqueta" — a união deles — pela URL
 * `/app/campaigns/new?grupos=...`; o filtro aceita até 10.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { Megaphone, Trash, UploadSimple, UsersThree } from "@/lib/ui/icons";

interface Grupo {
  nome: string;
  contatos: number;
}

/** O filtro "com alguma etiqueta" da campanha aceita até 10. */
const TETO_DE_GRUPOS_NA_CAMPANHA = 10;

async function lerErro(res: Response, padrao: string): Promise<string> {
  const corpo = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return corpo?.error?.message ?? padrao;
}

export function GruposDeContatos() {
  const t = useT();
  const [grupos, setGrupos] = useState<Grupo[] | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [juntando, setJuntando] = useState(false);
  const [nomeNovo, setNomeNovo] = useState("");
  const [paraExcluir, setParaExcluir] = useState<Grupo | null>(null);
  const [importando, setImportando] = useState(false);
  const [grupoDaPlanilha, setGrupoDaPlanilha] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const res = await fetch("/api/v1/campaign-groups", { cache: "no-store" });
    if (!res.ok) {
      toast.error(await lerErro(res, t("Não consegui ler os grupos agora.")));
      setGrupos([]);
      return;
    }
    const corpo = (await res.json()) as { data: Grupo[] };
    setGrupos(corpo.data);
  }, [t]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (grupos ?? []).filter((g) => !q || g.nome.toLowerCase().includes(q));
  }, [grupos, busca]);

  const selecionados = Array.from(marcados);
  const alternar = (nome: string) =>
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(nome)) novo.delete(nome);
      else novo.add(nome);
      return novo;
    });

  async function juntar() {
    setOcupado(true);
    try {
      const res = await fetch("/api/v1/campaign-groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ acao: "juntar", origens: selecionados, nome: nomeNovo.trim() }),
      });
      if (!res.ok) {
        toast.error(await lerErro(res, t("Não consegui juntar os grupos agora.")));
        return;
      }
      toast.success(t("Grupo criado com os contatos dos grupos escolhidos."));
      setJuntando(false);
      setNomeNovo("");
      setMarcados(new Set([nomeNovo.trim()]));
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (!paraExcluir) return;
    setOcupado(true);
    try {
      const res = await fetch("/api/v1/campaign-groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ acao: "excluir", nome: paraExcluir.nome }),
      });
      if (!res.ok) {
        toast.error(await lerErro(res, t("Não consegui excluir o grupo agora.")));
        return;
      }
      toast.success(t("Grupo excluído. Os contatos continuam na sua lista."));
      setMarcados((atual) => {
        const novo = new Set(atual);
        novo.delete(paraExcluir.nome);
        return novo;
      });
      setParaExcluir(null);
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  async function importar() {
    if (!arquivo || !grupoDaPlanilha.trim()) return;
    setOcupado(true);
    try {
      const form = new FormData();
      form.set("file", arquivo);
      form.set("grupo", grupoDaPlanilha.trim());
      const res = await fetch("/api/v1/contacts/import", { method: "POST", body: form });
      if (!res.ok) {
        toast.error(await lerErro(res, t("Não consegui importar a planilha.")));
        return;
      }
      const corpo = (await res.json()) as {
        data: { imported: number; adicionados_ao_grupo?: number; errors: unknown[] };
      };
      const total = corpo.data.imported + (corpo.data.adicionados_ao_grupo ?? 0);
      toast.success(`${t("Contatos no grupo")}: ${total}`);
      if (corpo.data.errors.length > 0) {
        toast.warning(`${t("Linhas com problema")}: ${corpo.data.errors.length}`);
      }
      setImportando(false);
      setArquivo(null);
      setGrupoDaPlanilha("");
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  const linkDaCampanha =
    selecionados.length > 0 && selecionados.length <= TETO_DE_GRUPOS_NA_CAMPANHA
      ? `/app/campaigns/new?grupos=${encodeURIComponent(selecionados.join(","))}`
      : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Grupos de contatos")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("Junte contatos em grupos e mande uma campanha para um ou vários grupos de uma vez.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/app/campaigns">{t("Campanhas")}</Link>
          </Button>
          <Button onClick={() => setImportando(true)}>
            <UploadSimple className="mr-2 h-4 w-4" aria-hidden />
            {t("Criar grupo por planilha")}
          </Button>
        </div>
      </div>

      <Card className="flex flex-wrap items-center gap-2 p-3">
        <span className="text-sm text-muted-foreground">
          {t("Selecionados")}: {selecionados.length}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={selecionados.length < 2}
            onClick={() => setJuntando(true)}
          >
            <UsersThree className="mr-2 h-4 w-4" aria-hidden />
            {t("Juntar num grupo novo")}
          </Button>
          {linkDaCampanha ? (
            <Button size="sm" asChild>
              <Link href={linkDaCampanha}>
                <Megaphone className="mr-2 h-4 w-4" aria-hidden />
                {t("Campanha para os selecionados")}
              </Link>
            </Button>
          ) : (
            <Button size="sm" disabled>
              <Megaphone className="mr-2 h-4 w-4" aria-hidden />
              {t("Campanha para os selecionados")}
            </Button>
          )}
        </div>
        {selecionados.length > TETO_DE_GRUPOS_NA_CAMPANHA ? (
          <p className="w-full text-xs text-warning-fg">
            {t("Uma campanha aceita até 10 grupos. Junte alguns num grupo novo e escolha ele.")}
          </p>
        ) : null}
      </Card>

      <Input
        placeholder={t("Buscar grupo")}
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        className="max-w-xs"
      />

      {grupos === null ? (
        <div className="space-y-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : visiveis.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          {grupos.length === 0
            ? t("Nenhum grupo ainda. Crie o primeiro com uma planilha, ou dê uma etiqueta aos contatos na lista de Contatos.")
            : t("Nenhum grupo com esse nome.")}
        </Card>
      ) : (
        <ul className="divide-y rounded-lg border" data-testid="lista-de-grupos">
          {visiveis.map((g) => (
            <li key={g.nome} className="flex items-center gap-3 px-4 py-3">
              <input
                type="checkbox"
                aria-label={`${t("Selecionar")} ${g.nome}`}
                checked={marcados.has(g.nome)}
                onChange={() => alternar(g.nome)}
                className="h-4 w-4"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{g.nome}</p>
                <p className="text-xs text-muted-foreground">
                  {g.contatos} {g.contatos === 1 ? t("contato") : t("contatos")}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${t("Excluir grupo")} ${g.nome}`}
                onClick={() => setParaExcluir(g)}
              >
                <Trash className="h-4 w-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={juntando} onOpenChange={(aberto) => !ocupado && setJuntando(aberto)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Juntar num grupo novo")}</DialogTitle>
            <DialogDescription>
              {t("Todo contato de qualquer um dos grupos escolhidos entra no grupo novo. Os grupos de origem continuam.")}
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm">{selecionados.join(" + ")}</p>
          <div className="space-y-1">
            <Label htmlFor="nome-do-grupo-novo">{t("Nome do grupo novo")}</Label>
            <Input
              id="nome-do-grupo-novo"
              maxLength={40}
              value={nomeNovo}
              onChange={(e) => setNomeNovo(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setJuntando(false)} disabled={ocupado}>
              {t("Cancelar")}
            </Button>
            <Button onClick={juntar} disabled={ocupado || !nomeNovo.trim()}>
              {t("Juntar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paraExcluir !== null} onOpenChange={(aberto) => !aberto && !ocupado && setParaExcluir(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("Excluir grupo")} &ldquo;{paraExcluir?.nome}&rdquo;?
            </DialogTitle>
            <DialogDescription>
              {t("Os contatos continuam na sua lista; eles só saem deste grupo.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setParaExcluir(null)} disabled={ocupado}>
              {t("Cancelar")}
            </Button>
            <Button variant="destructive" onClick={excluir} disabled={ocupado}>
              {t("Excluir grupo")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importando} onOpenChange={(aberto) => !ocupado && setImportando(aberto)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Criar grupo por planilha")}</DialogTitle>
            <DialogDescription>
              {t("Envie um arquivo .csv com nome e telefone. Quem ainda não é contato vira contato; quem já é entra no grupo do mesmo jeito.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="grupo-da-planilha">{t("Nome do grupo")}</Label>
              <Input
                id="grupo-da-planilha"
                maxLength={40}
                value={grupoDaPlanilha}
                onChange={(e) => setGrupoDaPlanilha(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="arquivo-da-planilha">{t("Planilha (.csv)")}</Label>
              <Input
                id="arquivo-da-planilha"
                type="file"
                accept=".csv,text/csv,.vcf"
                onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportando(false)} disabled={ocupado}>
              {t("Cancelar")}
            </Button>
            <Button onClick={importar} disabled={ocupado || !arquivo || !grupoDaPlanilha.trim()}>
              {ocupado ? t("Importando…") : t("Importar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
