const MARCAS = ["whatsapp", "instagram", "tiktok", "telegram"] as const;
/** A marca a partir de `conversations.channel` (onde só a conversa está à mão, como no card). */
export function marcaDaConversa(canal: string | null | undefined): ReturnType<typeof channelBrand> {
  if (canal === "facebook") return "messenger";
  if (canal === "webchat") return "site";
  return MARCAS.find((m) => m === canal) ?? "unknown";
}

/** Display identity belongs to the network, never to the transport vendor. */
export function channelBrand(
  session?: { provider?: string | null; social_platform?: string | null } | null,
) {
  switch (session?.provider) {
    case "waha":
    case "meta_cloud":
    case "zernio":
    case "datafy":
    case "wacalls":
      return "whatsapp";
    case "zernio_social":
      if (session.social_platform === "instagram") return "instagram";
      if (session.social_platform === "facebook") return "messenger";
      return "unknown";
    case "webchat":
      return "site";
    case "facebook":
      return "messenger";
    case "instagram":
    case "tiktok":
    case "telegram":
      return session.provider;
    default:
      return "unknown";
  }
}
