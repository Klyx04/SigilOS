"use server";

/**
 * Quêtes rattachées à une **tuile HD** de la carte du monde (interne ou publique).
 *
 * Pourquoi une action dédiée : les anciennes actions `getQuestsByZone` /
 * `getQuestsAndGuidesByPosition` cherchaient par nom (flou) ou scannaient toutes les
 * `guideSequence` sans auth ni validation. Ici la clé est le `mapId` exact (repli
 * `posX`/`posY` si la tuile n'a aucun résultat), l'entrée est bornée par Zod et la
 * réponse est un DTO léger, neutre en public (aucune donnée de guilde).
 */
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
    buildQuestTileIndex,
    buildQuestTileLookupKeys,
    isValidTileCoordinate,
    resolveTileMapIds,
    type QuestTileIndex,
} from "@/lib/quest-tile-location";
import { getWorldmapData } from "@/server/game/worldmap-data";
import { assertGuildMemberAccess } from "@/server/guild-access";

const MAX_QUESTS = 30;
/** Marge de lecture pour dédupliquer les quêtes répétées dans plusieurs chaînes. */
const QUERY_LIMIT = MAX_QUESTS * 2;
const MAX_OBJECTIVES = 3;
const OBJECTIVE_TEXT_MAX = 300;
const MAX_MAP_ID = 2_000_000_000;
const MAX_POS = 10_000;
const MAX_WORLD = 999;

const inputSchema = z.object({
    mapId: z.coerce.number().int().positive().max(MAX_MAP_ID).optional(),
    // Accepté pour le contexte d'appel (la table des quêtes n'a pas de colonne subAreaId).
    subAreaId: z.coerce.number().int().positive().max(MAX_MAP_ID).optional(),
    posX: z.coerce.number().int().min(-MAX_POS).max(MAX_POS).optional(),
    posY: z.coerce.number().int().min(-MAX_POS).max(MAX_POS).optional(),
    worldId: z.coerce.number().int().min(1).max(MAX_WORLD).optional(),
    guildId: z.string().trim().min(1).max(80).optional(),
    isPublic: z.boolean().optional(),
});

/** Index worldmap mémoïsé par objet (getWorldmapData recharge déjà au changement de mtime). */
const tileIndexCache = new WeakMap<object, QuestTileIndex>();

function getWorldmapTileIndex(): QuestTileIndex | null {
    const data = getWorldmapData();
    if (!data || !Array.isArray(data.maps)) return null;
    let index = tileIndexCache.get(data);
    if (!index) {
        index = buildQuestTileIndex(data.maps as unknown[]);
        tileIndexCache.set(data, index);
    }
    return index;
}

export interface MapTileQuestObjective {
    title: string | null;
    text: string;
}

export interface MapTileQuest {
    id: string;
    name: string;
    zone: string | null;
    npcSubArea: string | null;
    questType: string;
    stepOrder: number;
    mapId: number | null;
    posX: number;
    posY: number;
    isDungeon: boolean;
    isOptional: boolean;
    objectives: MapTileQuestObjective[];
    chain: {
        sectionName: string | null;
        sectionType: string | null;
        dofus: {
            name: string | null;
            nameShort: string | null;
            imageUrl: string | null;
            color: string | null;
            slug: string | null;
        } | null;
    } | null;
}

export interface MapTileQuestsPayload {
    quests: MapTileQuest[];
    total: number;
}

type ActionResponse<T> = { success: boolean; error?: string; data?: T };

const questSelect = {
    id: true,
    name: true,
    zone: true,
    npcSubArea: true,
    questType: true,
    stepOrder: true,
    mapId: true,
    posX: true,
    posY: true,
    isDungeon: true,
    isOptional: true,
    objectives: true,
    chain: {
        select: {
            sectionName: true,
            sectionType: true,
            dofus: {
                select: {
                    name: true,
                    nameShort: true,
                    imageUrl: true,
                    color: true,
                    slug: true,
                },
            },
        },
    },
} as const;

function localized(value: unknown): string {
    if (value == null) return "";
    if (typeof value === "string") return value.trim();
    if (typeof value === "object" && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        const raw = record.fr ?? record.en ?? Object.values(record).find((entry) => typeof entry === "string");
        return typeof raw === "string" ? raw.trim() : "";
    }
    return "";
}

function truncateText(value: string): string {
    const text = value.trim();
    if (text.length <= OBJECTIVE_TEXT_MAX) return text;
    return `${text.slice(0, OBJECTIVE_TEXT_MAX - 1)}…`;
}

function parseObjectives(raw: unknown): unknown[] {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

/**
 * Parse `objectives` (tableau de chaînes ou d'objets V2/V3) et ne garde que les
 * objectifs locaux : lorsqu'un objectif déclare un `mapId`, il doit correspondre à
 * la tuile demandée. Borne le nombre (3) et la longueur des textes (300).
 */
function normalizeObjectives(
    raw: unknown,
    requestedMapId?: number,
    allowedMapIds?: ReadonlySet<number>,
): MapTileQuestObjective[] {
    const out: MapTileQuestObjective[] = [];
    const allowed =
        allowedMapIds && allowedMapIds.size > 0
            ? allowedMapIds
            : requestedMapId
                ? new Set([requestedMapId])
                : null;
    for (const candidate of parseObjectives(raw)) {
        if (out.length >= MAX_OBJECTIVES) break;
        if (candidate == null) continue;

        if (typeof candidate === "string") {
            const text = truncateText(candidate);
            if (text) out.push({ title: null, text });
            continue;
        }
        if (typeof candidate !== "object" || Array.isArray(candidate)) continue;

        const record = candidate as Record<string, unknown>;
        const parameters = record.parameters && typeof record.parameters === "object" && !Array.isArray(record.parameters)
            ? (record.parameters as Record<string, unknown>)
            : null;
        const rawMapId = Number(record.mapId ?? parameters?.mapId);
        const objectiveMapId = Number.isInteger(rawMapId) && rawMapId > 0 ? rawMapId : null;
        if (allowed && objectiveMapId && !allowed.has(objectiveMapId)) continue;

        const title = truncateText(localized(record.title));
        const textSource = record.text ?? record.description ?? record.label ?? (title ? undefined : record.name);
        const text = truncateText(localized(textSource));
        if (!title && !text) continue;

        if (title && text) out.push({ title, text });
        else out.push({ title: null, text: title || text });
    }
    return out;
}

function toQuestDto(
    row: any,
    requestedMapId?: number,
    allowedMapIds?: ReadonlySet<number>,
): MapTileQuest {
    const chain = row?.chain && typeof row.chain === "object" ? row.chain : null;
    const dofus = chain?.dofus && typeof chain.dofus === "object" ? chain.dofus : null;
    const stepOrder = Number(row?.stepOrder);

    return {
        id: String(row?.id ?? ""),
        name: String(row?.name ?? ""),
        zone: typeof row?.zone === "string" ? row.zone : null,
        npcSubArea: typeof row?.npcSubArea === "string" ? row.npcSubArea : null,
        questType: String(row?.questType ?? "QUEST"),
        stepOrder: Number.isFinite(stepOrder) ? Math.trunc(stepOrder) : 0,
        mapId: Number.isInteger(row?.mapId) ? row.mapId : null,
        posX: Number.isFinite(Number(row?.posX)) ? Math.trunc(Number(row.posX)) : 0,
        posY: Number.isFinite(Number(row?.posY)) ? Math.trunc(Number(row.posY)) : 0,
        isDungeon: row?.isDungeon === true,
        isOptional: row?.isOptional === true,
        objectives: normalizeObjectives(row?.objectives, requestedMapId, allowedMapIds),
        chain: chain
            ? {
                sectionName: typeof chain.sectionName === "string" ? chain.sectionName : null,
                sectionType: typeof chain.sectionType === "string" ? chain.sectionType : null,
                dofus: dofus
                    ? {
                        name: typeof dofus.name === "string" ? dofus.name : null,
                        nameShort: typeof dofus.nameShort === "string" ? dofus.nameShort : null,
                        imageUrl: typeof dofus.imageUrl === "string" ? dofus.imageUrl : null,
                        color: typeof dofus.color === "string" ? dofus.color : null,
                        slug: typeof dofus.slug === "string" ? dofus.slug : null,
                    }
                    : null,
            }
            : null,
    };
}

function normalizeQuestName(value: unknown): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

/** Déduplique une même quête répétée dans plusieurs chaînes (id ou nom normalisé). */
function dedupeQuestRows(rows: any[]): any[] {
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const out: any[] = [];
    for (const row of rows) {
        if (out.length >= MAX_QUESTS) break;
        const id = String(row?.id ?? "");
        const name = normalizeQuestName(row?.name);
        if (id && seenIds.has(id)) continue;
        if (name && seenNames.has(name)) continue;
        if (id) seenIds.add(id);
        if (name) seenNames.add(name);
        out.push(row);
    }
    return out;
}

export async function getMapTileQuests(input: {
    mapId?: number;
    subAreaId?: number;
    posX?: number;
    posY?: number;
    worldId?: number;
    guildId?: string;
    isPublic?: boolean;
}): Promise<ActionResponse<MapTileQuestsPayload>> {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Tuile invalide" };

    const { mapId, posX, posY, worldId, guildId, isPublic = false } = parsed.data;

    // Les données de jeu sont publiques ; un `guildId` n'est vérifié que hors mode
    // public (même modèle fail-closed que `getWorldmapDungeonFiche`). Aucune donnée
    // de guilde n'est lue ni renvoyée ici : le contrôle ne sert qu'au lien interne.
    const requestedGuildId = guildId && guildId !== "public" && !isPublic ? guildId : null;
    if (requestedGuildId) {
        try {
            const access = await assertGuildMemberAccess(requestedGuildId);
            if (!access.ok) return { success: false, error: access.error };
        } catch {
            return { success: false, error: "Accès refusé." };
        }
    }

    if (mapId === undefined && (posX === undefined || posY === undefined)) {
        return { success: true, data: { quests: [], total: 0 } };
    }

    try {
        const orderBy = [{ stepOrder: "asc" as const }, { name: "asc" as const }];
        let rows: any[] = [];
        const allowedMapIds = new Set<number>();

        if (worldId !== undefined) {
            // Chemin carte du monde : on rassemble en une requête bornée les clés de
            // tuile/carte backfillées, les coordonnées `coords` (avant backfill) et
            // les mapIds cliquables résolus depuis `worldmap.json`.
            const or: any[] = [];
            for (const key of buildQuestTileLookupKeys({ worldId, x: posX, y: posY, mapId })) {
                or.push({ tileKeys: { has: key } });
            }
            if (mapId !== undefined) {
                or.push({ mapId });
                allowedMapIds.add(mapId);
            }
            if (posX !== undefined && posY !== undefined && isValidTileCoordinate(worldId, posX, posY)) {
                or.push({ coords: { equals: { x: posX, y: posY, worldId } } });
                // Quelques entrées historiques n'ont pas de `worldId` dans `coords`
                // (toutes dans le monde 1 — mesuré le 30/12/2026 : 5 entrées).
                if (worldId === 1) {
                    or.push({ coords: { equals: { x: posX, y: posY } } });
                }
                const tileMapIds = resolveTileMapIds(getWorldmapTileIndex(), worldId, posX, posY);
                if (tileMapIds.length > 0) {
                    or.push({ mapId: { in: tileMapIds } });
                    for (const id of tileMapIds) allowedMapIds.add(id);
                }
            }
            if (or.length > 0) {
                rows = await db.dofusQuestEntry.findMany({
                    where: { OR: or },
                    select: questSelect,
                    take: QUERY_LIMIT,
                    orderBy,
                });
            }
        } else if (mapId !== undefined) {
            // Appels historiques sans `worldId` : comportement conservé (mapId exact,
            // repli `posX/posY` seulement si vide).
            rows = await db.dofusQuestEntry.findMany({
                where: { mapId },
                select: questSelect,
                take: MAX_QUESTS,
                orderBy,
            });
            if (rows.length === 0 && posX !== undefined && posY !== undefined) {
                rows = await db.dofusQuestEntry.findMany({
                    where: { posX, posY },
                    select: questSelect,
                    take: MAX_QUESTS,
                    orderBy,
                });
            }
        } else if (posX !== undefined && posY !== undefined) {
            rows = await db.dofusQuestEntry.findMany({
                where: { posX, posY },
                select: questSelect,
                take: MAX_QUESTS,
                orderBy,
            });
        }

        const uniqueRows = dedupeQuestRows(rows);
        const allowed = allowedMapIds.size > 0 ? allowedMapIds : undefined;
        const quests = uniqueRows.map((row) => toQuestDto(row, mapId, allowed));
        return { success: true, data: { quests, total: quests.length } };
    } catch (error) {
        logger.error("[getMapTileQuests] Error:", { error });
        return { success: false, error: "Erreur lors du chargement des quêtes" };
    }
}
