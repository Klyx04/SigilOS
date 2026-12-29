import { getUserGuilds } from "@/server/actions/user-actions";

/**
 * Guilde de contexte de la documentation — même source que `docs/layout.tsx`
 * (première guilde active du membre connecté). Sert à propager `guildId` aux
 * lectures `getDocBySlug` / `getAllDocs` / `getUserContext` des pages docs.
 */
export async function resolveDocsGuildId(): Promise<string | undefined> {
    const userGuilds = await getUserGuilds();
    return userGuilds[0]?.id;
}
