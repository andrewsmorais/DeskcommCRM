"use client";
/**
 * Diz, ao lado do texto da campanha, o que vai no fim de cada mensagem.
 *
 * O rodapé é acrescentado no ENVIO (`lib/campanhas/rodada.ts`), não no texto
 * que a pessoa escreve — então, sem este aviso, quem escreve a campanha não
 * saberia que a frase "responda SAIR" vai junto, e poderia repeti-la (o envio
 * não duplica, mas a pessoa fica sem saber por quê) ou estranhar a mensagem
 * que chegou no próprio celular.
 */
import Link from "next/link";

import { useConfiguracaoDeCampanhas } from "@/hooks/campanhas/useConfiguracao";
import { useT } from "@/hooks/i18n/useT";

export function AvisoDoRodape() {
  const t = useT();
  const q = useConfiguracaoDeCampanhas();
  const config = q.data?.configuracao;
  // Sem a configuração (carregando, ou papel sem acesso a ela) não se afirma
  // nada: um aviso errado é pior que nenhum.
  if (!config) return null;

  return (
    <p className="rounded-md bg-surface-elevated px-3 py-2 text-sm text-muted-foreground" data-testid="aviso-do-rodape">
      {config.rodape_ligado ? (
        <>
          {t("No fim de cada mensagem vai também:")} <span className="text-text">“{config.rodape_texto}”</span>.{" "}
        </>
      ) : (
        <>{t("O rodapé para deixar de receber está desligado.")} </>
      )}
      <Link href="/app/campaigns/settings" className="underline">
        {t("Mudar em Configuração de campanhas")}
      </Link>
    </p>
  );
}
