/**
 * Página PÚBLICA para onde o banco devolve quem pagou (ou desistiu) no link do
 * agente (0589). Não tem efeito nenhum: o pagamento é registrado pelo AVISO do
 * banco e pela conferência, nunca por esta visita — qualquer um pode abrir este
 * endereço. Ela só diz à pessoa que pode voltar para a conversa.
 */
import { traduzir } from "@/lib/i18n/dicionario";

export const metadata = { title: "Pagamento" };

export default function PagamentoConcluidoPage() {
  const t = (texto: string) => traduzir(texto, "pt-BR");
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{t("Tudo certo por aqui")}</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {t(
            "Se você concluiu o pagamento, ele é confirmado automaticamente em instantes. Pode fechar esta página e voltar para a conversa no WhatsApp.",
          )}
        </p>
      </div>
    </main>
  );
}
