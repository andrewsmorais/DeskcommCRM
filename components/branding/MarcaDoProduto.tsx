import { cn } from "@/lib/utils";

type Props = {
  readonly nome: string;
  readonly className?: string;
  readonly decorativo?: boolean;
};

export function SimboloDoProduto({ nome, className, decorativo = false }: Props) {
  return (
    <img
      src="/logo.png"
      alt={decorativo ? "" : nome}
      aria-hidden={decorativo}
      className={cn("shrink-0 object-contain w-8 h-8", className)}
    />
  );
}

export function LogotipoDoProduto({ nome, className, decorativo = false }: Props) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <img
        src="/logo.png"
        alt={decorativo ? "" : nome}
        aria-hidden={decorativo}
        className="shrink-0 object-contain h-full w-auto rounded-full"
      />
      {/* `translate="no"`: nome próprio — nem a interface em espanhol nem o
          tradutor do navegador podem virar "Online" em outra palavra. */}
      <span
        translate="no"
        className="text-[17px] font-semibold tracking-[-0.02em] leading-none text-foreground"
      >
        Chat<span className="text-accent">AI</span> <span className="font-normal text-muted-foreground">Online</span>
      </span>
    </div>
  );
}
