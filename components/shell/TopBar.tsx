"use client";
import { AlertsBell } from "./AlertsBell";
import { BotaoDeAjuda } from "./BotaoDeAjuda";
import { BotaoDoChatDaEquipe } from "./BotaoDoChatDaEquipe";
import { AvisoDePropostaEmDestaque } from "./AvisoDePropostaEmDestaque";
import { MobileSidebar } from "./MobileSidebar";
import { SecoesDoTopo } from "./SecoesDoTopo";
import { TenantSwitcher } from "./TenantSwitcher";
import { UserMenu } from "./UserMenu";
import { SearchTrigger } from "./SearchTrigger";

/**
 * A barra de cima do design de 09/12/2026: pílulas brancas soltas sobre o fundo
 * da tela — empresa à esquerda, as seções do menu no meio, as ações à direita.
 * O fundo da barra é o MESMO da tela (`bg-bg`), então ela some como faixa e só
 * as pílulas aparecem, como na referência que o dono escolheu.
 */
export function TopBar() {
  return (
    <header className="flow-header sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 bg-bg/95 px-3 py-3 backdrop-blur-md md:gap-3 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileSidebar />
        <TenantSwitcher />
      </div>
      <div className="flex min-w-0 flex-1 justify-center">
        <SecoesDoTopo />
      </div>
      <div className="flex shrink-0 items-center gap-1 rounded-full bg-surface p-1.5">
        <SearchTrigger />
        <BotaoDeAjuda />
        <BotaoDoChatDaEquipe />
        <AlertsBell />
        <AvisoDePropostaEmDestaque />
        <UserMenu />
      </div>
    </header>
  );
}
