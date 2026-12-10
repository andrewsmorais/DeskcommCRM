"use client";
import { AlertsBell } from "./AlertsBell";
import { BotaoDeAjuda } from "./BotaoDeAjuda";
import { BotaoDoChatDaEquipe } from "./BotaoDoChatDaEquipe";
import { AvisoDePropostaEmDestaque } from "./AvisoDePropostaEmDestaque";
import { MarcaDoMenu } from "./MarcaDoMenu";
import { MobileSidebar } from "./MobileSidebar";
import { PaginasDaSecao } from "./PaginasDaSecao";
import { TenantSwitcher } from "./TenantSwitcher";
import { UserMenu } from "./UserMenu";
import { SearchTrigger } from "./SearchTrigger";

/**
 * A barra de cima do design de 09/12/2026 — a da prévia que o dono aprovou:
 * pílulas soltas sobre o fundo da tela. Da esquerda para a direita: a marca, a
 * empresa (quando há mais de uma), as telas da seção aberta, as ações (busca,
 * ajuda, chat da equipe, avisos) e a pessoa logada.
 *
 * O fundo da barra é o MESMO da tela (`bg-bg`), então ela some como faixa e só
 * as pílulas aparecem.
 */
export function TopBar() {
  return (
    <header className="flow-header sticky top-0 z-20 flex h-[var(--altura-do-topo)] shrink-0 items-center gap-2 bg-bg/95 px-3 backdrop-blur-md md:gap-3 md:px-5">
      <div className="flex min-w-0 shrink-0 items-center gap-2">
        <MobileSidebar />
        <div className="flow-pilula-da-marca hidden h-[52px] items-center rounded-full py-1.5 pr-5 pl-1.5 md:flex">
          <MarcaDoMenu collapsed={false} />
        </div>
        <TenantSwitcher />
      </div>
      <div className="flex min-w-0 flex-1 justify-center">
        <PaginasDaSecao />
      </div>
      <div className="flex min-w-0 shrink-0 items-center gap-1 md:gap-2">
        <div className="flow-pilula-de-acoes flex items-center gap-0 rounded-full p-0.5 md:gap-1 md:p-1.5">
          <SearchTrigger />
          <BotaoDeAjuda />
          <BotaoDoChatDaEquipe />
          <AlertsBell />
          <AvisoDePropostaEmDestaque />
        </div>
        <div className="flow-pilula-de-acoes flex items-center rounded-full p-0.5 md:p-1">
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
