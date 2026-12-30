import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";

/**
 * Identifiants de jeu utilisés par `MiniGameStatus.gameId` (God + UI).
 * Ne pas confondre avec les noms de classe (`SigilGuesser` / `SigilBomb`).
 */
export type MiniGameId = "guesser" | "bomb" | "atelier" | "skullking";

export const MINI_GAME_IDS = {
    GUESSER: "guesser",
    BOMB: "bomb",
    // Pas de ligne `MiniGameStatus` requise : l'absence de statut vaut « actif ».
    ATELIER: "atelier",
    SKULLKING: "skullking",
} as const satisfies Record<string, MiniGameId>;

export const MINI_GAME_STATUS_CACHE_TTL_MS = 30_000;
export const DEFAULT_MINI_GAME_MAINTENANCE_MESSAGE =
    "Ce jeu est temporairement indisponible pour maintenance.";

interface CachedMiniGameStatus {
    isEnabled: boolean;
    message: string;
    expiresAt: number;
}

const statusCache = new Map<string, CachedMiniGameStatus>();

/** Utilisé par les actions God après modification et par les tests. */
export function invalidateMiniGamesStatusCache(gameId?: string) {
    if (gameId) statusCache.delete(gameId);
    else statusCache.clear();
}

/** Lecture brute des statuts (réservée aux appelants déjà autorisés côté serveur). */
export async function fetchMiniGamesStatuses() {
    return db.miniGameStatus.findMany();
}

/**
 * Disponibilité d'un jeu, avec cache process court (30 s) pour ne pas taper la
 * DB à chaque événement WebSocket. Fail-closed si la lecture échoue : on refuse
 * la partie plutôt que de laisser jouer un jeu potentiellement en maintenance.
 */
export async function getMiniGameAvailability(
    gameId: MiniGameId,
): Promise<{ isEnabled: boolean; message: string }> {
    const now = Date.now();
    const cached = statusCache.get(gameId);
    if (cached && cached.expiresAt > now) {
        return { isEnabled: cached.isEnabled, message: cached.message };
    }

    try {
        const status = await db.miniGameStatus.findUnique({
            where: { gameId },
            select: { isEnabled: true, maintenanceMsg: true },
        });
        const isEnabled = status?.isEnabled ?? true;
        const message =
            status?.maintenanceMsg?.trim() || DEFAULT_MINI_GAME_MAINTENANCE_MESSAGE;

        statusCache.set(gameId, {
            isEnabled,
            message,
            expiresAt: now + MINI_GAME_STATUS_CACHE_TTL_MS,
        });
        return { isEnabled, message };
    } catch (error) {
        logger.warn("[MiniGames] Lecture du statut de maintenance échouée — fail-closed", {
            gameId,
            error: error instanceof Error ? error.message : String(error),
        });
        statusCache.set(gameId, {
            isEnabled: false,
            message: DEFAULT_MINI_GAME_MAINTENANCE_MESSAGE,
            expiresAt: now + MINI_GAME_STATUS_CACHE_TTL_MS,
        });
        return { isEnabled: false, message: DEFAULT_MINI_GAME_MAINTENANCE_MESSAGE };
    }
}
