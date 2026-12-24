import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { revokeUserSessions } from "@/lib/session-revocation";

/**
 * #223 P3.2 — Révocation de session Auth.js sur `APPLICATION_DEAUTHORIZED`.
 *
 * Quand un utilisateur retire l'autorisation SigilOS depuis Discord, le webhook
 * events reçoit `APPLICATION_DEAUTHORIZED`. On fait alors de l'hygiène de compte :
 *   1. On **efface les tokens** OAuth du `Account` Discord sans supprimer la ligne :
 *      le lien Discord → `User` survit, donc une réautorisation ultérieure retrouve
 *      le même compte et ses profils (une suppression de `Account` recréait un
 *      second `User` orphelin au prochain login).
 *   2. On révoque les sessions Auth.js (table + marqueur Redis lu par le JWT).
 *   3. On n'archive **plus** les profils ACTIVE : un simple retrait d'autorisation
 *      Discord n'est pas un départ de guilde.
 *
 * BEST-EFFORT : ne throw jamais (l'ACK 204 du webhook doit toujours partir).
 */

export type DiscordDeauthorizeResult =
    | { revoked: true; userId: string }
    | { revoked: false; reason: "invalid-discord-id" | "no-account" | "error" };

export async function revokeDiscordAccountSession(discordUserId: string): Promise<DiscordDeauthorizeResult> {
    // Snowflakes Discord : 15 à 21 chiffres décimaux. Tout le reste est refusé (fail-closed).
    if (!discordUserId || !/^\d{15,21}$/.test(discordUserId)) {
        logger.warn("[DiscordAccountHygiene] discordUserId invalide, ignoré");
        return { revoked: false, reason: "invalid-discord-id" };
    }

    try {
        const account = await db.account.findFirst({
            where: { provider: "discord", providerAccountId: discordUserId },
            select: { userId: true },
        });

        if (!account) {
            logger.info("[DiscordAccountHygiene] Aucun compte SigilOS lié à ce discordId (no-op)");
            return { revoked: false, reason: "no-account" };
        }

        const userId = account.userId;

        // 1. Effacer les tokens sans supprimer la ligne Account (le lien vers User reste,
        //    donc une reconnexion retrouve le même compte au lieu d'en recréer un).
        await db.account.updateMany({
            where: { userId, provider: "discord" },
            data: {
                access_token: null,
                refresh_token: null,
                id_token: null,
                expires_at: null,
                scope: null,
            },
        });

        // 2. Invalidation des sessions (DB + marqueur JWT lu par le callback `jwt`).
        await db.session.deleteMany({ where: { userId } });
        await revokeUserSessions(userId);

        logger.warn("[DiscordAccountHygiene] Session Discord révoquée", { discordUserId, userId });
        return { revoked: true, userId };
    } catch (error) {
        logger.error("[DiscordAccountHygiene] Échec de la révocation (best-effort):", { error });
        return { revoked: false, reason: "error" };
    }
}
