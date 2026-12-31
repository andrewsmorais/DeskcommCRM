"use client";

import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { lerConfig, type ConfigDe } from "@/lib/chatbot/passos";

type Config = ConfigDe<"inicio_rede">;
type Rede = "instagram" | "facebook" | "tiktok" | "telegram";
export interface Conta {
  id: string;
  rede: Rede;
  nome: string | null;
  usuario: string | null;
}
interface Publicacao {
  id: string;
  legenda: string;
  imagem: string | null;
  link: string | null;
}

const SELECT =
  "h-9 w-full rounded-md border border-border bg-background px-2 text-sm outline-hidden focus:border-primary";

export const ROTULO_DO_GATILHO: Record<Config["gatilho"], string> = {
  comentario: "Comentou numa publicação",
  ao_vivo: "Comentou na live",
  resposta_story: "Respondeu ao seu story",
  mencao_story: "Mencionou você num story",
  link: "Abriu o link da conversa",
};

const GATILHOS = Object.keys(ROTULO_DO_GATILHO) as Config["gatilho"][];

/** O endereço que abre a conversa já avisando de onde a pessoa veio. */
export function linkDaConversa(conta: Pick<Conta, "rede" | "usuario">, codigo: string): string | null {
  if (!conta.usuario || !codigo) return null;
  if (conta.rede === "instagram") return `https://ig.me/m/${conta.usuario}?ref=${codigo}`;
  if (conta.rede === "facebook") return `https://m.me/${conta.usuario}?ref=${codigo}`;
  if (conta.rede === "telegram") return `https://t.me/${conta.usuario}?start=${codigo}`;
  return null;
}

const emLista = (texto: string, max: number) =>
  texto.split(",").map((p) => p.trim()).filter(Boolean).slice(0, max);

/** O painel do passo "Iniciar pelas redes sociais". */
export function InicioPelaRede({
  dados,
  aplicar,
}: {
  dados: Record<string, unknown>;
  aplicar: (parcial: Record<string, unknown>) => void;
}) {
  const t = useT();
  const tag = useTagDeIdioma();
  const c = lerConfig("inicio_rede", dados);
  const consulta = useQuery({
    queryKey: ["redes-diretas"],
    queryFn: async () => (await apiClient.get<{ data: { contas: Conta[] } }>("/api/v1/channels/redes")).data,
  });
  const contas = (consulta.data?.contas ?? []).filter((x) =>
    c.gatilho === "link"
      ? x.rede !== "tiktok"
      : x.rede === "instagram" || (c.gatilho === "comentario" && x.rede === "facebook"),
  );
  const contaDasPublicacoes = c.channel_session_id ?? (contas.length === 1 ? contas[0]!.id : null);
  const comPalavras = c.gatilho !== "link" && c.gatilho !== "mencao_story";

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="rede-gatilho">{t("O que faz começar")}</Label>
        <select
          id="rede-gatilho"
          className={SELECT}
          value={c.gatilho}
          onChange={(e) => aplicar({ gatilho: e.target.value })}
        >
          {GATILHOS.map((g) => (
            <option key={g} value={g}>
              {t(ROTULO_DO_GATILHO[g])}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="rede-conta">{t("Conta")}</Label>
        <select
          id="rede-conta"
          className={SELECT}
          value={c.channel_session_id ?? ""}
          onChange={(e) => aplicar({ channel_session_id: e.target.value || null, publicacao_ids: [] })}
        >
          <option value="">{t("Qualquer conta conectada")}</option>
          {contas.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nome ?? x.usuario}
            </option>
          ))}
        </select>
        {consulta.isSuccess && contas.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {t("Nenhuma conta conectada ainda. Conecte em Conexões › Redes sociais.")}
          </p>
        )}
      </div>

      {c.gatilho === "comentario" && (
        <div className="space-y-1.5">
          <Label htmlFor="rede-publicacoes">{t("Em quais publicações")}</Label>
          <select
            id="rede-publicacoes"
            className={SELECT}
            value={c.publicacoes}
            onChange={(e) =>
              aplicar({
                publicacoes: e.target.value,
                proxima_desde: e.target.value === "proxima" ? new Date().toISOString() : null,
              })
            }
          >
            <option value="todas">{t("Em todas")}</option>
            <option value="proxima">{t("Só na próxima que eu publicar")}</option>
            <option value="escolhidas">{t("Só nas que eu marcar")}</option>
          </select>
          {c.publicacoes === "proxima" && c.proxima_desde && (
            <p className="text-xs text-muted-foreground">
              {t("Vale para a primeira publicação postada depois de")} {new Date(c.proxima_desde).toLocaleString(tag, { dateStyle: "short", timeStyle: "short" })}.
            </p>
          )}
          {c.publicacoes === "escolhidas" &&
            (contaDasPublicacoes ? (
              <Publicacoes
                conta={contaDasPublicacoes}
                marcadas={c.publicacao_ids}
                aoMudar={(ids) => aplicar({ publicacao_ids: ids })}
              />
            ) : (
              <p className="text-xs text-muted-foreground">{t("Escolha a conta para ver as publicações.")}</p>
            ))}
        </div>
      )}

      {comPalavras && (
        <div className="space-y-1.5">
          <Label htmlFor="rede-palavras">{t("Palavras (opcional)")}</Label>
          <Input
            id="rede-palavras"
            defaultValue={c.palavras.join(", ")}
            placeholder={t("quero, eu quero, link")}
            onBlur={(e) => aplicar({ palavras: emLista(e.target.value, 20) })}
          />
          <p className="text-xs text-muted-foreground">
            {t("Separe com vírgula. Vazio = começa com qualquer texto. Maiúsculas e acentos não importam.")}
          </p>
        </div>
      )}

      {c.gatilho === "comentario" && (
        <div className="space-y-1.5">
          <Label htmlFor="rede-respostas">{t("Resposta pública (opcional)")}</Label>
          <Textarea
            id="rede-respostas"
            rows={4}
            defaultValue={c.respostas_publicas.join("\n")}
            placeholder={t("Te mandei no direct, {{usuario}}!")}
            onBlur={(e) =>
              aplicar({
                respostas_publicas: e.target.value
                  .split("\n")
                  .map((l) => l.trim().slice(0, 300))
                  .filter(Boolean)
                  .slice(0, 5),
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            {t("Uma por linha, até 5. Sai uma por vez, sorteada. {{usuario}} vira o @ de quem comentou (no Facebook, o nome).")}
          </p>
        </div>
      )}

      {c.gatilho === "link" && (
        <div className="space-y-1.5">
          <Label htmlFor="rede-codigo">{t("Código do link")}</Label>
          <Input
            id="rede-codigo"
            defaultValue={c.codigo}
            placeholder="promocao"
            onBlur={(e) => aplicar({ codigo: e.target.value.trim().replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 64) })}
          />
          {contas.map((x) => {
            const link = linkDaConversa(x, c.codigo);
            return link ? (
              <code key={x.id} className="block break-all rounded-md border border-border bg-muted px-2 py-1 text-xs">
                {link}
              </code>
            ) : null;
          })}
          <p className="text-xs text-muted-foreground">
            {t("Use este endereço na bio, num anúncio ou num QR code. Quem abrir começa por este fluxo.")}
          </p>
        </div>
      )}

      {(c.gatilho === "comentario" || c.gatilho === "ao_vivo") && (
        <p className="rounded-md border border-border p-3 text-xs">
          {t(
            "Regra da Meta: quem comentou recebe uma mensagem só, até responder. Comece com “Pedir para escolher” (por exemplo, com o botão “Quero o link”).",
          )}
        </p>
      )}
    </>
  );
}

export function Publicacoes({
  conta,
  marcadas,
  aoMudar,
}: {
  conta: string;
  marcadas: string[];
  aoMudar: (ids: string[]) => void;
}) {
  const t = useT();
  const consulta = useQuery({
    queryKey: ["publicacoes-da-rede", conta],
    queryFn: async () =>
      (await apiClient.get<{ data: { publicacoes: Publicacao[] } }>(`/api/v1/channels/redes/publicacoes?canal=${conta}`))
        .data.publicacoes,
  });
  if (consulta.isLoading) return <p className="text-xs text-muted-foreground">{t("Buscando as publicações…")}</p>;
  if (consulta.error)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-xs text-destructive">
          {t("Não foi possível buscar as publicações.")}
        </p>
        <Button size="sm" variant="outline" onClick={() => void consulta.refetch()}>
          {t("Tentar de novo")}
        </Button>
      </div>
    );
  const lista = consulta.data ?? [];
  if (lista.length === 0) return <p className="text-xs text-muted-foreground">{t("Esta conta ainda não tem publicações.")}</p>;
  return (
    <div className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto" data-testid="publicacoes-da-rede">
      {lista.map((p) => {
        const marcada = marcadas.includes(p.id);
        return (
          <label
            key={p.id}
            title={p.legenda || undefined}
            className={`relative cursor-pointer overflow-hidden rounded-md border ${marcada ? "border-primary ring-2 ring-primary" : "border-border"}`}
          >
            <input
              type="checkbox"
              className="absolute left-1.5 top-1.5 z-10"
              checked={marcada}
              aria-label={p.legenda || t("Publicação sem legenda")}
              onChange={() => aoMudar(marcada ? marcadas.filter((x) => x !== p.id) : [...marcadas, p.id].slice(0, 50))}
            />
            {p.imagem ? (
              // eslint-disable-next-line @next/next/no-img-element -- miniatura da CDN da Meta, com endereço que vence
              <img src={p.imagem} alt="" className="aspect-square w-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <span className="flex aspect-square items-center p-2 pt-6 text-[11px] leading-tight">
                {p.legenda.slice(0, 60) || t("Vídeo")}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
