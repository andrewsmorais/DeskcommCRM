"use client";
import type { ReactNode } from "react";
import { TrilhoDoMenu } from "@/components/shell/TrilhoDoMenu";
import { TopBar } from "@/components/shell/TopBar";
import { BarraDeProgressoNavegacao } from "@/components/shell/BarraDeProgressoNavegacao";
import { useSinalDePresenca } from "@/hooks/atendimento/useSinalDePresenca";
import { useInboundMessageAlerts } from "@/hooks/notifications/useInboundMessageAlerts";
import { useInboundCallAlerts } from "@/hooks/calls/useInboundCallAlerts";
import { useCrmAlerts } from "@/hooks/notifications/useCrmAlerts";
import { useNotifyOpenFromServiceWorker } from "@/lib/notifications/notify_open";
import { estiloDaReserva, useOcupacaoDoRodape } from "@/lib/ui/rodape-ocupado";

interface AppShellProps {
  sidebarCollapsed: boolean;
  /**
   * A pessoa pode atender (agent+)? Vem do papel resolvido no layout, e não de
   * uma consulta desta casca.
   *
   * Só quem atende emite o sinal de presença: o roster que a tela Equipe mostra
   * é agent+, e a rota do sinal exige o mesmo papel. `viewer` batendo colheria
   * 403 a cada minuto em nome de ninguém.
   */
  podeAtender: boolean;
  children: ReactNode;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- ver o comentário do layout abaixo
export function AppShell({ sidebarCollapsed, podeAtender, children }: AppShellProps) {
  useInboundMessageAlerts();
  useInboundCallAlerts();
  useCrmAlerts();
  useNotifyOpenFromServiceWorker();
  // O SINAL DE PRESENÇA (issue #996) sai daqui porque presença é "esta aba
  // está aberta" — não "a pessoa está na tela Equipe". Quem atende passa o dia
  // no Inbox e na Agenda; um emissor amarrado à tela de gestão diria que só o
  // gerente está presente.
  useSinalDePresenca(podeAtender);
  // O que as peças fixas do rodapé declararam ocupar agora (issue #1305). Sem
  // chamada nenhuma é ZERO, e aí o `<main>` fica exatamente como sempre foi —
  // o `p-6` inteiro é rodapé. Com o painel de chamada na tela, é ele que
  // decide a faixa que o conteúdo perde, e ninguém mais mede isso por fora.
  const ocupacaoDoRodape = useOcupacaoDoRodape();
  return (
    <div className="flex min-h-screen w-full flex-col bg-background">
      <BarraDeProgressoNavegacao />
      {/*
        Design de 09/12/2026 (a prévia aprovada pelo dono): o topo atravessa a
        tela inteira e, embaixo dele, a coluna de ícones à esquerda e o conteúdo.

        A coluna é `sticky` e ocupa lugar na linha — nunca `fixed` com margem do
        lado de cá, que era a SEGUNDA medida da mesma coisa e a que discordava,
        deixando a barra por cima da lista de conversas.

        `min-w-0` na coluna de conteúdo é o que a deixa ENCOLHER: um item de flex
        nasce com `min-width: auto` e empurrava a página inteira para o lado
        quando havia um bloco largo (abas, tabela).

        `sidebarCollapsed` (o cookie do antigo "Recolher") não decide mais nada
        no computador: a coluna já é só ícones. Fica aceito para não quebrar a
        assinatura de quem chama.
      */}
      <TopBar />
      <div className="flex min-w-0 flex-1 gap-0 md:gap-3 md:pl-4">
        <TrilhoDoMenu />
        <div className="flex min-w-0 flex-1 flex-col">
        {/*
          O RODAPÉ DESCONTA O QUE AS PEÇAS FIXAS OCUPAM (issue #1305).

          `estiloDaReserva` devolve `undefined` quando não há peça registrada —
          nenhum estilo, o `p-6` de sempre —, e um `padding-bottom` que consome
          `--rodape-ocupado` quando há. O que ele descontou está também no
          atributo `data-rodape-ocupado`: é por ali que o gate mede esta faixa
          sem depender de o jsdom computar `var()` (ele não computa), e é o que
          aparece no inspetor quando alguém pergunta quanto o rodapé perdeu.
        */}
        <main
          className="flex-1 overflow-auto p-6"
          style={estiloDaReserva(ocupacaoDoRodape)}
          data-rodape-ocupado={ocupacaoDoRodape}
        >
          {children}
        </main>
        </div>
      </div>
    </div>
  );
}
