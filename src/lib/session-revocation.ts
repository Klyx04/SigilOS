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
 *
 * Portée : la révocation vaut **jusqu'à la prochaine connexion réussie** de
 * l'utilisateur (le login efface le marqueur pour les comptes conservés, ex.
 * déauth Discord ou archivage de guilde). Une suppression de `User` crée un
 * nouveau CUID : l'ancien cookie reste bloqué.
 */
import { logger } from "@/lib/logger";

export const SESSION_REVOCATION_TTL_SECONDS = 7 * 24 * 60 * 60;
const REDIS_OP_TIMEOUT_MS = 800;

function withRedisTimeout<T>(promise: Promise<T>, ms = REDIS_OP_TIMEOUT_MS): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("redis timeout")), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

export function sessionRevocationKey(userId: string): string {
    return `auth:revoked:user:${userId}`;
}

/** Marque toutes les sessions de l'utilisateur comme révoquées. Best-effort (jamais bloquant). */
export async function revokeUserSessions(userId: string): Promise<void> {
    if (!userId) return;
    try {
        const { redis } = await import("@/lib/redis");
        await withRedisTimeout(redis.set(sessionRevocationKey(userId), "1", "EX", SESSION_REVOCATION_TTL_SECONDS));
    } catch (error) {
        logger.warn("[SessionRevocation] marqueur non posé", { err: String(error) });
    }
}

/** Efface le marqueur après une reconnexion réussie (nouveau login = nouvelle session légitime). */
export async function clearUserSessionRevocation(userId: string): Promise<void> {
    if (!userId) return;
    try {
        const { redis } = await import("@/lib/redis");
        await withRedisTimeout(redis.del(sessionRevocationKey(userId)));
    } catch (error) {
        logger.warn("[SessionRevocation] marqueur non effacé", { err: String(error) });
    }
}

/**
 * La session de cet utilisateur est-elle révoquée ?
 * Fail-closed (AGENTS §5.4) : si Redis est injoignable, on refuse la session
 * plutôt que de laisser passer un éventuel cookie révoqué. La reconnexion
 * repose sur Redis disponible (même dépendance que le rate-limit).
 */
export async function isUserSessionRevoked(userId: string): Promise<boolean> {
    if (!userId) return false;
    try {
        const { redis } = await import("@/lib/redis");
        const value = await withRedisTimeout(redis.get(sessionRevocationKey(userId)));
        return value !== null;
    } catch (error) {
        // Fail-closed conservé (session refusée) ; `warn` = tracé sans Issue Sentry pour
        // un timeout Redis transitoire (mesure du 26/12/2026 : 1 événement isolé).
        logger.warn("[SessionRevocation] lecture impossible — session refusée (fail-closed)", { err: String(error) });
        return true;
    }
}
