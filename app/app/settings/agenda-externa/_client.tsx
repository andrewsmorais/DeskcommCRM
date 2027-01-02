"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import {
  leituraSchema,
  VARIAVEIS_DO_ENVIO,
  type Chamada,
  type ConexaoEntrada,
  type ConexaoNaTela,
  type ModoDeLeitura,
} from "@/lib/agenda/externa/schema";
import { apiClient } from "@/lib/api/client";
import { CABECALHOS_DA_CHAVE, METODOS_DO_WEBHOOK } from "@/lib/chatbot/passos";
import { copyToClipboard } from "@/lib/clipboard";

type Pessoa = { id: string; nome: string };
type Form = Omit<ConexaoEntrada, "leitura" | "escrita"> & {
  leitura: NonNullable<ConexaoNaTela["leitura"]>;
  escrita: ConexaoNaTela["escrita"];
};

const MODOS: Array<{ id: ModoDeLeitura; titulo: string; texto: string }> = [
  {
    id: "ical",
    titulo: "Pelo link do calendário (mais fácil)",
    texto: "Procure na sua plataforma por “sincronizar calendário”, “exportar agenda” ou “iCal” e copie o link.",
  },
  { id: "api", titulo: "Pela API", texto: "O sistema consulta a lista de agendamentos da plataforma. Você precisa da documentação e da chave." },
  {
    id: "webhook",
    titulo: "Por aviso (webhook)",
    texto: "A plataforma avisa a cada agendamento novo, mudado ou cancelado. O que já estava marcado antes não vem.",
  },
  { id: "nenhuma", titulo: "Não ler, só mandar", texto: "O agente não fica sabendo do que for marcado lá." },
];

const CORPO = `{
  "inicio": "{{inicio}}",
  "fim": "{{fim}}",
  "servico": "{{servico}}",
  "cliente": "{{cliente_nome}}",
  "telefone": "{{cliente_telefone}}"
}`;

const vazio = (): Form => ({
  nome: "",
  owner_user_id: null,
  ativa: true,
  leitura_modo: "ical",
  leitura: leituraSchema.parse({}),
  escrita: null,
  chave: "",
  chave_cabecalho: "Authorization",
});

const SELETOR = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

function Campo({ rotulo, dica, children }: { rotulo: string; dica?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {rotulo}
      {children}
      {dica ? <span className="text-xs font-normal text-muted-foreground">{dica}</span> : null}
    </label>
  );
}

function EditorDaChamada({ nome, valor, aoMudar }: { nome: string; valor: Chamada; aoMudar: (c: Chamada) => void }) {
  const t = useT();
  return (
    <div className="grid gap-2 sm:grid-cols-[7rem_1fr]">
      <select
        aria-label={`${nome}: ${t("Método")}`}
        className={SELETOR}
        value={valor.metodo}
        onChange={(e) => aoMudar({ ...valor, metodo: e.target.value as Chamada["metodo"] })}
      >
        {METODOS_DO_WEBHOOK.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
      <Input
        aria-label={`${nome}: ${t("Endereço")}`}
        placeholder="https://"
        value={valor.url}
        onChange={(e) => aoMudar({ ...valor, url: e.target.value })}
      />
      <Textarea
        aria-label={`${nome}: ${t("Corpo (JSON)")}`}
        className="font-mono text-xs sm:col-span-2"
        rows={valor.corpo ? 7 : 2}
        placeholder={t("Corpo (JSON)")}
        value={valor.corpo}
        onChange={(e) => aoMudar({ ...valor, corpo: e.target.value })}
      />
    </div>
  );
}

function Formulario({
  inicial,
  id,
  temChave,
  pessoas,
  aoSair,
}: {
  inicial: Form;
  id: string | null;
  temChave: boolean;
  pessoas: Pessoa[];
  aoSair: (mudou: boolean) => void;
}) {
  const t = useT();
  const [f, setF] = React.useState(inicial);
  const [ocupado, setOcupado] = React.useState<"testar" | "salvar" | null>(null);
  const [teste, setTeste] = React.useState<{ total: number; proximos: { inicio: string; fim: string }[]; fuso: string } | null>(null);
  const l = f.leitura;
  const leitura = (campo: Partial<Form["leitura"]>) => setF((x) => ({ ...x, leitura: { ...x.leitura, ...campo } }));
  const escrita = (campo: Partial<NonNullable<Form["escrita"]>>) =>
    setF((x) => ({ ...x, escrita: x.escrita ? { ...x.escrita, ...campo } : null }));
  const usaChave = f.leitura_modo === "api" || f.escrita !== null;
  const leCampos = f.leitura_modo === "api" || f.leitura_modo === "webhook";

  /** Campo de chave vazio numa conexão que já tem chave = mantém a guardada. */
  const corpo = (): ConexaoEntrada => {
    const { chave, ...resto } = f;
    return { ...resto, ...(chave || !temChave ? { chave: usaChave ? chave : "" } : {}) };
  };

  async function testar() {
    setOcupado("testar");
    setTeste(null);
    try {
      const r = await apiClient.post<{ data: NonNullable<typeof teste> }>("/api/v1/agenda/externa/testar", { id, conexao: corpo() });
      setTeste(r.data);
    } catch (e) {
      showApiError(e);
    } finally {
      setOcupado(null);
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado("salvar");
    try {
      const r = await (id
        ? apiClient.patch<{ data: { leitura: { ok: boolean; erro?: string } } }>(`/api/v1/agenda/externa/${id}`, corpo())
        : apiClient.post<{ data: { leitura: { ok: boolean; erro?: string } } }>("/api/v1/agenda/externa", corpo()));
      if (r.data.leitura.ok) toast.success(t("Agenda salva."));
      else toast.warning(`${t("Salvei, mas ainda não consegui ler a agenda.")} ${r.data.leitura.erro ?? ""}`);
      aoSair(true);
    } catch (err) {
      showApiError(err);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <form onSubmit={salvar} className="flex max-w-2xl flex-col gap-6" data-testid="form-agenda-externa">
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo={t("Nome da plataforma")}>
          <Input required minLength={2} maxLength={80} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
        </Campo>
        <Campo rotulo={t("De quem é essa agenda")} dica={t("Cada profissional tem agenda própria? Ligue uma para cada um.")}>
          <select
            className={SELETOR}
            value={f.owner_user_id ?? ""}
            onChange={(e) => setF({ ...f, owner_user_id: e.target.value || null })}
          >
            <option value="">{t("De toda a empresa")}</option>
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </Campo>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{t("Como saber o que já está ocupado lá")}</legend>
        {MODOS.map((m) => (
          <label key={m.id} className="flex cursor-pointer gap-3 rounded-md border border-border p-3 text-sm has-checked:border-primary">
            <input
              type="radio"
              name="modo"
              className="mt-0.5"
              data-testid={`modo-${m.id}`}
              checked={f.leitura_modo === m.id}
              onChange={() => {
                setTeste(null);
                setF({ ...f, leitura_modo: m.id });
              }}
            />
            <span>
              <span className="block font-medium">{t(m.titulo)}</span>
              <span className="text-muted-foreground">{t(m.texto)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {f.leitura_modo === "ical" ? (
        <Campo rotulo={t("Link do calendário")}>
          <Input required placeholder="https://…/agenda.ics" value={l.url} onChange={(e) => leitura({ url: e.target.value })} />
        </Campo>
      ) : null}
      {f.leitura_modo === "api" ? (
        <Campo
          rotulo={t("Endereço que lista os agendamentos")}
          dica={`${t("Use {{de}} e {{ate}} onde a plataforma pede as datas.")} https://api.exemplo.com/agendamentos?de={{de}}&ate={{ate}}`}
        >
          <Input required placeholder="https://" value={l.url} onChange={(e) => leitura({ url: e.target.value })} />
        </Campo>
      ) : null}
      {leCampos ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo={t("Onde está a lista")} dica={t("Exemplo: data.agendamentos. Vazio se a resposta já é a lista.")}>
            <Input value={l.lista} onChange={(e) => leitura({ lista: e.target.value })} />
          </Campo>
          <Campo rotulo={t("Campo do código do agendamento")} dica={t("Exemplo: id")}>
            <Input required={f.leitura_modo === "webhook"} value={l.id} onChange={(e) => leitura({ id: e.target.value })} />
          </Campo>
          <Campo rotulo={t("Campo do início")} dica={t("Data e hora separadas? Junte com +, assim: data+hora")}>
            <Input required value={l.inicio} onChange={(e) => leitura({ inicio: e.target.value })} />
          </Campo>
          <Campo rotulo={t("Campo do fim")} dica={t("Não tem? Deixe vazio e diga a duração.")}>
            <Input value={l.fim} onChange={(e) => leitura({ fim: e.target.value })} />
          </Campo>
          {!l.fim ? (
            <Campo rotulo={t("Duração de cada um (minutos)")}>
              <Input
                type="number"
                min={5}
                max={1440}
                value={l.duracao_min}
                onChange={(e) => leitura({ duracao_min: Number(e.target.value) })}
              />
            </Campo>
          ) : null}
          <Campo rotulo={t("Campo da situação")} dica={t("Exemplo: status. Serve para saber quem cancelou.")}>
            <Input value={l.situacao} onChange={(e) => leitura({ situacao: e.target.value })} />
          </Campo>
          {l.situacao ? (
            <Campo rotulo={t("Valores que liberam o horário")} dica={t("Separe por vírgula.")}>
              <Input value={l.cancelado} onChange={(e) => leitura({ cancelado: e.target.value })} />
            </Campo>
          ) : null}
        </div>
      ) : null}

      <fieldset className="flex flex-col gap-4 border-t border-border pt-4">
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            data-testid="manda-para-la"
            checked={f.escrita !== null}
            onChange={(e) =>
              setF({
                ...f,
                escrita: e.target.checked
                  ? { marcar: { metodo: "POST", url: "", corpo: CORPO }, id_retorno: "id", remarcar: null, cancelar: null }
                  : null,
              })
            }
          />
          <span>
            <span className="block font-semibold">{t("Mandar para lá o que for marcado aqui")}</span>
            <span className="text-muted-foreground">
              {t("Precisa que a plataforma tenha API. Sem isso, o que o agente marcar fica só aqui.")}
            </span>
          </span>
        </label>
        {f.escrita ? (
          <>
            <p className="text-xs text-muted-foreground">
              {t("Você pode usar no endereço e no corpo:")} {VARIAVEIS_DO_ENVIO.map((v) => `{{${v}}}`).join(" ")}
            </p>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">{t("Para marcar")}</p>
              <EditorDaChamada nome={t("Para marcar")} valor={f.escrita.marcar} aoMudar={(marcar) => escrita({ marcar })} />
              <Campo rotulo={t("Onde vem o código na resposta")} dica={t("É com ele que o sistema cancela e remarca lá. Exemplo: id")}>
                <Input value={f.escrita.id_retorno} onChange={(e) => escrita({ id_retorno: e.target.value })} />
              </Campo>
            </div>
            {(["cancelar", "remarcar"] as const).map((qual) => {
              const valor = f.escrita![qual];
              const titulo = qual === "cancelar" ? t("Cancelar lá também") : t("Remarcar lá também");
              return (
                <div key={qual} className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={valor !== null}
                      onChange={(e) =>
                        escrita({
                          [qual]: e.target.checked
                            ? { metodo: qual === "cancelar" ? "DELETE" : "PUT", url: "", corpo: qual === "cancelar" ? "" : CORPO }
                            : null,
                        })
                      }
                    />
                    {titulo}
                  </label>
                  {valor ? (
                    <EditorDaChamada nome={titulo} valor={valor} aoMudar={(c) => escrita({ [qual]: c })} />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {qual === "cancelar"
                        ? t("Sem isso, a equipe recebe um aviso para cancelar lá à mão.")
                        : f.escrita!.cancelar
                          ? t("Sem isso, o sistema cancela o antigo e marca um novo.")
                          : t("Sem isso, a equipe recebe um aviso para remarcar lá à mão.")}
                    </p>
                  )}
                </div>
              );
            })}
          </>
        ) : null}
      </fieldset>

      {usaChave ? (
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Campo
            rotulo={t("Chave de acesso da plataforma")}
            dica={t("Se a documentação pede “Bearer”, escreva Bearer, um espaço e a chave. Ela fica guardada com cifra e não aparece de novo.")}
          >
            <Input
              type="password"
              autoComplete="off"
              placeholder={temChave ? t("Guardada. Digite só para trocar.") : ""}
              value={f.chave ?? ""}
              onChange={(e) => setF({ ...f, chave: e.target.value })}
            />
          </Campo>
          <Campo rotulo={t("Cabeçalho da chave")}>
            <select
              className={SELETOR}
              value={f.chave_cabecalho}
              onChange={(e) => setF({ ...f, chave_cabecalho: e.target.value as Form["chave_cabecalho"] })}
            >
              {CABECALHOS_DA_CHAVE.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Campo>
        </div>
      ) : null}

      {teste ? (
        <div role="status" className="rounded-md border border-border p-3 text-sm" data-testid="resultado-do-teste">
          <p className="font-medium">
            {teste.total === 0
              ? t("Consegui ler, e não há nada marcado daqui para a frente.")
              : `${t("Deu certo. Horários ocupados daqui para a frente:")} ${teste.total}`}
          </p>
          <ul className="mt-1 text-muted-foreground">
            {teste.proximos.map((p) => (
              <li key={p.inicio}>
                {new Date(p.inicio).toLocaleString("pt-BR", { timeZone: teste.fuso, dateStyle: "short", timeStyle: "short" })}
                {" – "}
                {new Date(p.fim).toLocaleTimeString("pt-BR", { timeZone: teste.fuso, timeStyle: "short" })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={ocupado !== null}>
          {ocupado === "salvar" ? t("Salvando…") : t("Salvar")}
        </Button>
        {f.leitura_modo === "ical" || f.leitura_modo === "api" ? (
          <Button type="button" variant="outline" disabled={ocupado !== null || !l.url} onClick={() => void testar()}>
            {ocupado === "testar" ? t("Testando…") : t("Testar leitura")}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={() => aoSair(false)}>
          {t("Cancelar")}
        </Button>
      </div>
    </form>
  );
}

export function AgendaExternaClient({ pessoas }: { pessoas: Pessoa[] }) {
  const t = useT();
  const [lista, setLista] = React.useState<ConexaoNaTela[] | null>(null);
  const [falhou, setFalhou] = React.useState(false);
  const [editando, setEditando] = React.useState<ConexaoNaTela | "nova" | null>(null);
  const [mexendo, setMexendo] = React.useState(false);
  const [removendo, setRemovendo] = React.useState<string | null>(null);

  const carregar = React.useCallback(async () => {
    try {
      const r = await apiClient.get<{ data: ConexaoNaTela[] }>("/api/v1/agenda/externa");
      setLista(r.data);
      setFalhou(false);
    } catch {
      setFalhou(true);
    }
  }, []);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a busca inicial
    void carregar();
  }, [carregar]);

  async function agir(acao: () => Promise<unknown>, mensagem: string) {
    setMexendo(true);
    try {
      await acao();
      toast.success(mensagem);
      await carregar();
    } catch (e) {
      showApiError(e);
    } finally {
      setMexendo(false);
    }
  }

  if (editando) {
    const c = editando === "nova" ? null : editando;
    return (
      <Formulario
        key={c?.id ?? "nova"}
        id={c?.id ?? null}
        temChave={c?.tem_chave ?? false}
        inicial={
          c
            ? {
                nome: c.nome,
                owner_user_id: c.owner_user_id,
                ativa: c.ativa,
                leitura_modo: c.leitura_modo,
                leitura: c.leitura,
                escrita: c.escrita,
                chave: "",
                chave_cabecalho: c.chave_cabecalho,
              }
            : vazio()
        }
        pessoas={pessoas}
        aoSair={(mudou) => {
          setEditando(null);
          if (mudou) void carregar();
        }}
      />
    );
  }
  if (falhou)
    return (
      <div role="alert" className="flex items-center gap-3 text-sm">
        {t("Não consegui carregar as agendas.")}
        <Button size="sm" variant="outline" onClick={() => void carregar()}>
          {t("Tentar novamente")}
        </Button>
      </div>
    );
  if (!lista) return <p className="text-sm text-muted-foreground">{t("Carregando…")}</p>;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {lista.length === 0 ? (
        <Card className="p-4 text-sm">
          <p className="font-medium">{t("Nenhuma outra plataforma ligada.")}</p>
          <p className="mt-1 text-muted-foreground">
            {t("Usa Google Agenda? A ligação dele é pelo botão “Conectar Google”, na própria Agenda.")}{" "}
            <Link href="/app/agenda" className="text-primary underline underline-offset-2">
              {t("Abrir a Agenda")}
            </Link>
          </p>
        </Card>
      ) : null}
      {lista.map((c) => (
        <Card key={c.id} className="flex flex-col gap-3 p-4" data-testid={`agenda-externa-${c.id}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{c.nome}</h2>
            {!c.ativa ? (
              <Badge variant="neutral">{t("Desligada")}</Badge>
            ) : c.situacao === "error" ? (
              <Badge variant="error">{t("Com erro")}</Badge>
            ) : c.situacao === "healthy" || c.leitura_modo === "nenhuma" ? (
              <Badge variant="success">{t("Funcionando")}</Badge>
            ) : (
              <Badge variant="neutral">{t("Esperando a primeira leitura")}</Badge>
            )}
            <span className="text-sm text-muted-foreground">
              {c.owner_user_id ? (pessoas.find((p) => p.id === c.owner_user_id)?.nome ?? "") : t("De toda a empresa")}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            {c.leitura_modo === "nenhuma" ? t("Não lê os horários de lá.") : t("Lê os horários ocupados de lá.")}{" "}
            {c.escrita ? t("Manda para lá o que é marcado aqui.") : t("Não manda nada para lá.")}
            {c.last_sync_at ? ` ${t("Última leitura:")} ${new Date(c.last_sync_at).toLocaleString("pt-BR")}` : ""}
          </p>
          {c.ativa && c.ultimo_erro ? (
            <p role="alert" className="text-sm text-error-fg">
              {t(c.ultimo_erro)}
            </p>
          ) : null}
          {c.envios_com_falha > 0 ? (
            <p role="alert" className="text-sm text-error-fg">
              {t("Agendamentos que não chegaram lá:")} {c.envios_com_falha}
            </p>
          ) : null}
          {c.leitura_modo !== "nenhuma" ? (
            <div className="text-sm">
              <p className="text-muted-foreground">
                {c.leitura_modo === "webhook"
                  ? t("Cole este endereço no webhook da plataforma:")
                  : t("Opcional: cole este endereço no webhook da plataforma para atualizar na hora.")}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1 text-xs">{c.endereco_do_aviso}</code>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void copyToClipboard(c.endereco_do_aviso).then((copiou) =>
                      copiou ? toast.success(t("Copiado.")) : toast.error(t("Não consegui copiar.")),
                    )
                  }
                >
                  {t("Copiar")}
                </Button>
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={mexendo} onClick={() => setEditando(c)}>
              {t("Editar")}
            </Button>
            {c.ativa ? (
              <Button
                size="sm"
                variant="outline"
                disabled={mexendo}
                onClick={() => void agir(() => apiClient.post(`/api/v1/agenda/externa/${c.id}/sincronizar`, {}), t("Pronto, conferi de novo."))}
              >
                {c.envios_com_falha > 0 ? t("Tentar de novo") : t("Atualizar agora")}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={mexendo}
              onClick={() =>
                void agir(
                  () =>
                    apiClient.patch(`/api/v1/agenda/externa/${c.id}`, {
                      nome: c.nome,
                      owner_user_id: c.owner_user_id,
                      ativa: !c.ativa,
                      leitura_modo: c.leitura_modo,
                      leitura: c.leitura,
                      escrita: c.escrita,
                      chave_cabecalho: c.chave_cabecalho,
                    }),
                  c.ativa ? t("Agenda desligada.") : t("Agenda ligada."),
                )
              }
            >
              {c.ativa ? t("Desligar") : t("Ligar")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={mexendo}
              onClick={() => {
                if (removendo !== c.id) return setRemovendo(c.id);
                setRemovendo(null);
                void agir(() => apiClient.delete(`/api/v1/agenda/externa/${c.id}`), t("Ligação removida."));
              }}
            >
              {removendo === c.id ? t("Confirmar: remover a ligação") : t("Remover")}
            </Button>
          </div>
        </Card>
      ))}
      <div>
        <Button onClick={() => setEditando("nova")}>{t("Ligar uma plataforma")}</Button>
      </div>
    </div>
  );
}
