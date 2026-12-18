import type { MissionCategoryType } from "@/lib/mission-config";
import rawData from "@/data/dofus-guild-missions.json";
import { resolveMissionArtwork } from "@/lib/mission-artwork";
import {
    detectExpeditionMode,
    normalizeExpeditionMode,
    type ExpeditionMode,
} from "@/lib/mission-payloads";

export interface OfficialGuildMission {
    id: number;
    title: string;
    category: MissionCategoryType;
    superCategoryId: number;
    rank: number;
    level: number;
    activityPoints: number;
    guildTokens: number;
    objectiveText: string;
    monsterId: number | null;
    monsterName: string | null;
    monsterLevel: number | null;
    monsterImageUrl: string | null;
    dungeonId: number | null;
    dungeonName: string | null;
    subareaId: number | null;
    subareaName: string | null;
    mapId: number | null;
    targetCount: number | null;
    isSpecial: boolean;
    contextPreset: "VULKANIA" | "NOWEL" | "HALOUINE" | "PWAK" | "AUTRE" | null;
    /** Variante d'expédition lue dans le client 3.8 (titres identiques, objectifs distincts). */
    expeditionMode?: ExpeditionMode | null;
    searchTokens: string;
}

export interface MissionsCatalogData {
    version: string;
    extractedAt: string;
    totalMissions: number;
    breakdown: {
        byCategory: Record<string, number>;
        byRank: Record<string, number>;
    };
    missions: OfficialGuildMission[];
}

const catalog = rawData as unknown as MissionsCatalogData;

/** Nombre total de missions officielles — **jamais** écrit en dur dans un écran. */
export const OFFICIAL_MISSIONS_TOTAL = catalog.missions.length;

/** Répartition par catégorie, calculée une fois depuis le catalogue (source unique). */
export const OFFICIAL_MISSION_COUNTS: Record<string, number> = catalog.missions.reduce<Record<string, number>>(
    (acc, mission) => {
        acc[mission.category] = (acc[mission.category] ?? 0) + 1;
        return acc;
    },
    {},
);

/**
 * Normalise un texte pour la recherche (minuscule, sans accents).
 */
export function normalizeSearchTerm(str: string): string {
    return str
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

/**
 * Retourne toutes les missions officielles du catalogue.
 */
export function getAllOfficialMissions(): OfficialGuildMission[] {
    return catalog.missions;
}

/**
 * Recherche dans le catalogue officiel selon divers critères.
 */
export function searchOfficialGuildMissions(options: {
    query?: string;
    category?: MissionCategoryType;
    rank?: number;
    isSpecial?: boolean;
    contextPreset?: string;
    limit?: number;
}): OfficialGuildMission[] {
    const { query, category, rank, isSpecial, contextPreset, limit = 20 } = options;
    const cleanQuery = query ? normalizeSearchTerm(query) : "";

    let results = catalog.missions;

    if (isSpecial !== undefined) {
        results = results.filter(m => m.isSpecial === isSpecial);
    }

    if (category) {
        results = results.filter(m => m.category === category);
    }

    if (rank) {
        results = results.filter(m => m.rank === rank);
    }

    if (contextPreset && contextPreset !== "AUTRE") {
        results = results.filter(m => m.contextPreset === contextPreset);
    }

    if (cleanQuery) {
        results = results.filter(m => m.searchTokens.includes(cleanQuery));
    }

    return results.slice(0, limit);
}

/**
 * Trouve une mission par son ID officiel de jeu.
 */
export function getOfficialMissionById(id: number): OfficialGuildMission | undefined {
    return catalog.missions.find(m => m.id === id);
}

/**
 * Rafraîchit un payload de mission officielle depuis le catalogue courant.
 *
 * Les missions déjà enregistrées en base peuvent porter un ancien `officialObjectiveText`
 * (ou, pour les anomalies, un ancien type issu du mappage d'avant le 18/12/2026) :
 * on réapplique les champs dérivés du catalogue côté serveur / éditeur, sans migration.
 */
export function refreshOfficialMissionPayload<
    T extends { category?: string | null; payload?: Record<string, any> | null },
>(mission: T): T {
    const payload = mission.payload ?? {};
    const officialId = payload.officialMissionId;
    if (typeof officialId !== "number") return mission;
    const official = getOfficialMissionById(officialId);
    if (!official) return mission;

    const nextPayload: Record<string, any> = {
        ...payload,
        officialObjectiveText: official.objectiveText,
    };
    if (mission.category === "ANOMALIE") {
        Object.assign(nextPayload, mapOfficialToDraftMission(official).payload, {
            officialObjectiveText: official.objectiveText,
        });
    }
    if (mission.category === "EVENT") {
        nextPayload.description = official.objectiveText;
    }
    return { ...mission, payload: nextPayload };
}

export interface DraftMissionMapped {
    title: string;
    category: MissionCategoryType;
    rank: number;
    xpReward: number;
    guildatonsReward: number;
    payload: Record<string, any>;
}

/**
 * Convertit une mission officielle du client en payload compatible avec l'éditeur de SigilOS.
 */
export function mapOfficialToDraftMission(mission: OfficialGuildMission): DraftMissionMapped {
    let payload: Record<string, any> = {};

    switch (mission.category) {
        case "DONJON":
            payload = {
                dungeonId: mission.dungeonId ? String(mission.dungeonId) : undefined,
                dungeonName: mission.dungeonName || mission.title,
                bossName: mission.monsterName || mission.title,
                level: mission.level,
                imageUrl: mission.monsterImageUrl || undefined,
                mapId: mission.mapId || undefined,
            };
            break;

        case "REGULATION":
            payload = {
                zoneId: mission.subareaId ? String(mission.subareaId) : "",
                zoneName: mission.subareaName || "",
                monsterId: mission.monsterId ? String(mission.monsterId) : undefined,
                monsterName: mission.monsterName || "",
                targetCount: mission.targetCount || 50,
                imageUrl: mission.monsterImageUrl || undefined,
            };
            break;

        case "ANOMALIE": {
            // Le client 3.8 distingue 5 familles d'anomalies (mêmes niveaux que la mission).
            const anomalyTitle = mission.title.toLowerCase();
            const canonicalRange = (level: number) =>
                level === 50 ? "50+" : level === 100 ? "100+" : String(level);
            const levelRange = canonicalRange(mission.level);
            const hasElixir = /élixir|elixir/i.test(mission.objectiveText);
            const elixir = hasElixir
                ? (/majeur/i.test(mission.objectiveText) ? "majeur"
                    : /mineur/i.test(mission.objectiveText) ? "mineur"
                        : /amélioré|ameliore/i.test(mission.objectiveText) ? "ameliore"
                            : "uchronique")
                : "aucun";
            if (anomalyTitle.includes("fragment")) {
                payload = {
                    type: "FRAGMENTS",
                    levelRange,
                    level: mission.level,
                    targetCount: mission.targetCount || 20,
                };
            } else if (anomalyTitle.includes("stabilisation de donjon")) {
                payload = {
                    type: "DONJON",
                    levelRange,
                    level: mission.level,
                    elixir: "uchronique",
                };
            } else if (anomalyTitle.includes("gardiens")) {
                payload = {
                    type: "STABILISATION",
                    levelRange,
                    level: mission.level,
                    elixir,
                };
            } else if (anomalyTitle.includes("cœur") || anomalyTitle.includes("coeur")) {
                payload = {
                    type: "BOSS",
                    levelRange,
                    level: mission.level,
                    elixir,
                };
            } else {
                payload = {
                    type: "ZONE",
                    levelRange,
                    level: mission.level,
                    elixir: "uchronique",
                };
            }
            break;
        }

        case "SONGES":
            // Détection du mode depuis le titre (Cauchemar II, Rêve, etc.)
            let difficulty: "Rêve" | "Paradoxe" | "Cauchemar" = "Cauchemar";
            if (mission.title.includes("Rêve")) difficulty = "Rêve";
            else if (mission.title.includes("Paradoxe")) difficulty = "Paradoxe";

            let songeLevel: "I" | "II" | "III" | "IV" = "II";
            if (mission.title.includes(" IV")) songeLevel = "IV";
            else if (mission.title.includes(" III")) songeLevel = "III";
            else if (mission.title.includes(" II")) songeLevel = "II";
            else if (mission.title.includes(" I")) songeLevel = "I";

            payload = {
                difficulty,
                level: songeLevel,
                tier: mission.rank,
            };
            break;

        case "EXPEDITION": {
            const mode = mission.expeditionMode
                ? normalizeExpeditionMode(mission.expeditionMode)
                : detectExpeditionMode(mission.title, mission.objectiveText);
            // Le client ne fournit pas de `dungeonId` pour une expédition : la cible
            // (monstre/boss) porte l'identité. On garde le libellé court pour éviter
            // « Expédition de Expédition de Solar » dans les aperçus.
            const targetName = mission.monsterName
                || mission.title.replace(/^Expédition\s+(?:de\s+l['’]\s*|de\s+|du\s+|des\s+|d['’]\s*)/i, "").trim()
                || mission.title;
            payload = {
                dungeonId: mission.dungeonId ? String(mission.dungeonId) : undefined,
                dungeonName: targetName,
                bossName: mission.monsterName || targetName,
                mode,
                level: mission.level,
                monsterId: mission.monsterId ? String(mission.monsterId) : undefined,
                imageUrl: mission.monsterImageUrl || undefined,
            };
            break;
        }

        case "EVENT":
            payload = {
                eventType: mission.monsterId ? "MONSTRE_SPECIAL" : "DONJON",
                contextPreset: mission.contextPreset || "AUTRE",
                dungeonName: mission.dungeonName || (mission.monsterId ? undefined : mission.title),
                bossName: mission.monsterName || undefined,
                monsterId: mission.monsterId ? String(mission.monsterId) : undefined,
                monsterName: mission.monsterName || undefined,
                level: mission.level,
                imageUrl: mission.monsterImageUrl || undefined,
                targetCount: mission.targetCount || undefined,
                description: mission.objectiveText,
            };
            break;
    }

    const artwork = resolveMissionArtwork({
        category: mission.category,
        title: mission.title,
        monsterId: mission.monsterId,
        monsterImageUrl: mission.monsterImageUrl,
    });

    return {
        title: mission.title,
        category: mission.category,
        rank: mission.rank,
        xpReward: mission.activityPoints,
        guildatonsReward: mission.guildTokens,
        payload: {
            ...payload,
            // Un seul point de décision pour le visuel ET l'épreuve : la modale d'édition
            // et l'aperçu en direct consomment exactement ce que le catalogue a résolu.
            ...(artwork.imageUrl ? { imageUrl: artwork.imageUrl } : {}),
            ...(artwork.epreuve ? { epreuve: artwork.epreuve } : {}),
            officialMissionId: mission.id,
            officialObjectiveText: mission.objectiveText,
        },
    };
}
