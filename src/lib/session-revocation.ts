/**
 * Révocation serveur des sessions JWT.
 *
 * La stratégie de session est `jwt` : la table `Session` n'est pas lue par
 * Auth.js et `db.session.deleteMany` ne déconnecte personne. On pose donc un
 * marqueur Redis par utilisateur, lu dans le callback `jwt` à chaque lecture de
 * session (`auth()`), et on l'efface à une nouvelle connexion réussie.
 *
 * TTL = 7 jours : au-delà, le token Discord lui-même est expiré et le callback
 * `jwt` force déjà la reconnexion.
 */
import { logger } from "@/lib/logger";

export const SESSION_REVOCATION_TTL_SECONDS = 7 * 24 * 60 * 60;

export function sessionRevocationKey(userId: string): string {
    return `auth:revoked:user:${userId}`;
}

/** Marque toutes les sessions de l'utilisateur comme révoquées. Best-effort (jamais bloquant). */
export async function revokeUserSessions(userId: string): Promise<void> {
    if (!userId) return;
    try {
        const { redis } = await import("@/lib/redis");
        await redis.set(sessionRevocationKey(userId), "1", "EX", SESSION_REVOCATION_TTL_SECONDS);
    } catch (error) {
        logger.warn("[SessionRevocation] marqueur non posé", { err: String(error) });
    }
}

/** Efface le marqueur après une reconnexion réussie (nouveau login = nouvelle session légitime). */
export async function clearUserSessionRevocation(userId: string): Promise<void> {
    if (!userId) return;
    try {
        const { redis } = await import("@/lib/redis");
        await redis.del(sessionRevocationKey(userId));
    } catch (error) {
        logger.warn("[SessionRevocation] marqueur non effacé", { err: String(error) });
    }
}

/**
 * La session de cet utilisateur est-elle révoquée ?
 * En cas de panne Redis, on ne déconnecte pas tout le monde (fail-open sur la
 * disponibilité) mais on journalise ; les suppressions de compte restent
 * bloquées par le contrôle d'existence dans `getUserContext`.
 */
export async function isUserSessionRevoked(userId: string): Promise<boolean> {
    if (!userId) return false;
    try {
        const { redis } = await import("@/lib/redis");
        return (await redis.get(sessionRevocationKey(userId))) !== null;
    } catch (error) {
        logger.warn("[SessionRevocation] lecture impossible (fail-open disponibilité)", { err: String(error) });
        return false;
    }
}
