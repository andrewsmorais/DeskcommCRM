"use client";

import {
  ChatCircle,
  Globe,
  InstagramLogo,
  MessengerLogo,
  TelegramLogo,
  TiktokLogo,
  WhatsappLogo,
} from "@/lib/ui/icons";
import { channelBrand, marcaDaConversa } from "@/lib/channels/presentation";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";
import type { ChannelSummary } from "@/hooks/inbox/useConversationsRealtime";

const brands = {
  whatsapp: { Icon: WhatsappLogo, label: "WhatsApp", color: "text-[#128c4a] dark:text-[#25d366]" },
  instagram: { Icon: InstagramLogo, label: "Instagram", color: "text-[#c13584] dark:text-[#f472b6]" },
  messenger: { Icon: MessengerLogo, label: "Messenger", color: "text-[#0866ff] dark:text-[#60a5fa]" },
  tiktok: { Icon: TiktokLogo, label: "TikTok", color: "text-foreground" },
  telegram: { Icon: TelegramLogo, label: "Telegram", color: "text-[#1d8fc7] dark:text-[#5bbdf0]" },
  site: { Icon: Globe, label: "Chat do site", color: "text-[#4f46e5] dark:text-[#a5b4fc]" },
  unknown: { Icon: ChatCircle, label: "Canal", color: "text-muted-foreground" },
};

export function ChannelLogo({ channel, canal, size = 18, className }: {
  channel?: ChannelSummary | null;
  /** `conversations.channel`, para quem não tem a conexão à mão. */
  canal?: string | null;
  size?: number;
  className?: string;
}) {
  const t = useT();
  const { Icon, label, color } = brands[canal ? marcaDaConversa(canal) : channelBrand(channel)];
  // Marca de terceiro fica como está; rótulo nosso passa pela tradução.
  const name = label === "Canal" || label === "Chat do site" ? t(label) : label;
  return <span role="img" aria-label={name} title={name} className={cn("inline-flex shrink-0 items-center justify-center", color, className)}>
    <Icon size={size} weight="fill" aria-hidden />
  </span>;
}
