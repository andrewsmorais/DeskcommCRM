/** Estado que os `vi.mock` do teste do comentário compartilham (o mock sobe antes dos imports). */
import type { SupabaseClient } from "@supabase/supabase-js";

export const bancoDoTeste: { atual: SupabaseClient | null } = { atual: null };
export const efeitos: unknown[] = [];
