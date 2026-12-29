"use server";
import { logger } from "@/lib/logger";

import { db } from "@/lib/prisma";
import { getUserContext } from "./user-actions";
import { searchQuestsLocalThenDofusDB } from "./dofus-search-actions";

// ---------------------------------------------------------------------------
// DUNGEON PICKER
// ---------------------------------------------------------------------------

export interface DungeonWithAchievements {
    id: string;
    name: string;
    bossName: string;
    level: number;
    imageUrl: string | null;
    achievements: {
        id: string;
        points: number;
        challenge: {
            id: string;
            name: string;
            slug: string;
            iconUrl: string | null;
        };
    }[];
}

/**
 * Donjon complet (avec ses succès) pour ré-éditer une annonce Services existante.
 * Même garde d'accès que le sélecteur de donjon.
 */
export async function getDungeonForEdit(
    guildId: string,
    dungeonId: string
): Promise<{ success: true; data: DungeonWithAchievements | null } | { success: false; error: string }> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }
        const id = typeof dungeonId === "string" ? dungeonId.trim() : "";
        if (!id || id.length > 100) return { success: false, error: "Donjon invalide" };

        const dungeon = await db.dungeon.findUnique({
            where: { id },
            include: {
                achievements: {
                    include: {
                        challenge: {
                            select: {
                                id: true,
                                name: true,
                                slug: true,
                                iconUrl: true,
                            },
                        },
                    },
                },
            },
        });
        return { success: true, data: (dungeon as DungeonWithAchievements | null) ?? null };
    } catch (error) {
        logger.error("[getDungeonForEdit]", error);
        return { success: false, error: "Erreur interne" };
    }
}

export async function searchDungeons(
    guildId: string,
    query?: string
): Promise<{ success: true; data: DungeonWithAchievements[] } | { success: false; error: string }> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }

        const dungeons = await db.dungeon.findMany({
            where: query
                ? {
                    OR: [
                        { name: { contains: query, mode: "insensitive" } },
                        { bossName: { contains: query, mode: "insensitive" } },
                    ],
                }
                : undefined,
            include: {
                achievements: {
                    include: {
                        challenge: {
                            select: {
                                id: true,
                                name: true,
                                slug: true,
                                iconUrl: true,
                            },
                        },
                    },
                },
            },
            orderBy: { level: "asc" },
            take: 20,
        });

        return { success: true, data: dungeons as DungeonWithAchievements[] };
    } catch (error) {
        logger.error("[searchDungeons]", error);
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// QUEST PICKER
// ---------------------------------------------------------------------------

export interface GameQuestResult {
    id: string;
    name: string;
    /** Id DofusDB de la quête — c'est la valeur que portent `GuideSequence.questDbIds`. */
    dofusDbId: number | null;
    category: string | null;
    levelMin: number | null;
    levelMax: number | null;
    imageUrl: string | null;
}

export async function searchGameQuests(
    query?: string
): Promise<{ success: true; data: GameQuestResult[] } | { success: false; error: string }> {
    try {
        const q = (query ?? "").trim();

        // GameQuest is global data — no guild isolation needed.
        // Recherche locale en priorité (on garde `levelMax` natif).
        const localQuests = await db.gameQuest.findMany({
            where: q
                ? { name: { contains: q, mode: "insensitive" } }
                : undefined,
            select: {
                id: true,
                name: true,
                dofusDbId: true,
                category: true,
                levelMin: true,
                levelMax: true,
                imageUrl: true,
            },
            orderBy: { name: "asc" },
            take: 20,
        });

        if (localQuests.length > 0 || q.length < 2) {
            // Résultat local (ou aucune recherche assez précise) → on le retourne tel quel.
            return { success: true, data: localQuests };
        }

        // Aucun résultat local → fallback en direct sur l'API DofusDB.
        const res = await searchQuestsLocalThenDofusDB(q);
        if (!res.success) return { success: false, error: res.error ?? "Recherche DofusDB impossible" };

        // `res.data` résulte d'une union de branches (local / dofusdb) → on typifie le fallback.
        const fallbackData = res.data as Array<{
            id: string;
            name: string;
            category: string | null;
            levelMin: number | null;
            imageUrl: string | null;
        }>;

        return {
            success: true,
            data: fallbackData.map((quest) => ({
                id: quest.id,
                name: quest.name,
                // Le repli DofusDB renvoie l'id de quête sous forme de chaîne : on ne le
                // convertit que s'il est numérique (sinon la fiche directe n'a pas de sens).
                dofusDbId: /^\d+$/.test(String(quest.id)) ? Number(quest.id) : null,
                category: quest.category ?? null,
                levelMin: quest.levelMin ?? null,
                // DofusDB n'expose pas levelMax dans ce fallback.
                levelMax: null,
                imageUrl: quest.imageUrl ?? null,
            })),
        };
    } catch (error) {
        logger.error("[searchGameQuests]", error);
        return { success: false, error: "Erreur interne" };
    }
}
