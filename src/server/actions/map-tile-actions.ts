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
import { getSnapshotQuestIdsForKeys, type QuestTileSnapshotMeta } from "@/lib/quest-tile-snapshot";
import { NPC_QUEST_ROLE_LABEL, NPC_QUEST_ROLE_ORDER, type NpcQuestRole } from "@/lib/npc-catalog";
import { resolveNoobsUrl } from "@/lib/dofus-fiche";
import { subAreaLabel } from "@/lib/quest-minimap";
import { loadClientMonsterCatalog } from "@/lib/monster-catalog";
import {
    extractQuestObjectiveTokenIds,
    formatQuestObjectiveText,
    type QuestObjectiveTokenKind,
} from "@/lib/quest-objective-text";
import {
    QUEST_TYPE_KEYS,
    questTypeLabel,
    resolveQuestTypeKey,
    type QuestTypeKey,
} from "@/lib/quest-type-icon";
import { getWorldmapData } from "@/server/game/worldmap-data";
import { assertGuildMemberAccess } from "@/server/guild-access";
import { getClientNpcEntry, getClientQuestNpcs } from "@/server/game/npc-catalog";
import { loadQuestTileSnapshotIndex } from "@/server/game/quest-tile-snapshot";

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

export interface MapTileQuestNpc {
    npcId: number | null;
    name: string | null;
    roles: string[];
}

export interface MapTileQuest {
    id: string;
    name: string;
    zone: string | null;
    npcSubArea: string | null;
    questType: string;
    questTypeKey: QuestTypeKey;
    /** `dofus` = chaîne curatée DofusQuestEntry ; `catalogue` = snapshot client complet. */
    origin: "dofus" | "catalogue";
    levelMin: number | null;
    levelMax: number | null;
    stepOrder: number;
    mapId: number | null;
    posX: number;
    posY: number;
    isDungeon: boolean;
    isOptional: boolean;
    objectives: MapTileQuestObjective[];
    npcs: MapTileQuestNpc[];
    noobsUrl: string | null;
    dofusDbUrl: string | null;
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
    dofusdbId: true,
    npcName: true,
    externalRef: true,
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
            const text = candidate.trim();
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

        const title = localized(record.title);
        const textSource = record.text ?? record.description ?? record.label ?? (title ? undefined : record.name);
        const text = localized(textSource);
        if (!title && !text) continue;

        if (title && text) out.push({ title, text });
        else out.push({ title: null, text: title || text });
    }
    return out;
}

/**
 * Résout les jetons bruts des objectifs (`{npc,4199}`, `{item,19396}`, `{monster,…}`,
 * `{map,…}`, `{subarea,…}`, `{alteration,…}`) en noms locaux — jamais d'identifiant
 * technique ni d'accolades affichés à l'utilisateur.
 */
async function resolveObjectiveTexts(
    objectives: MapTileQuestObjective[],
): Promise<MapTileQuestObjective[]> {
    if (objectives.length === 0) return objectives;
    const wanted: Record<QuestObjectiveTokenKind, Set<number>> = {
        npc: new Set(),
        item: new Set(),
        monster: new Set(),
        map: new Set(),
        subarea: new Set(),
        alteration: new Set(),
    };
    for (const objective of objectives) {
        for (const text of [objective.title, objective.text]) {
            if (!text) continue;
            const ids = extractQuestObjectiveTokenIds(text);
            for (const kind of Object.keys(ids) as QuestObjectiveTokenKind[]) {
                for (const id of ids[kind]) wanted[kind].add(id);
            }
        }
    }

    const names: Record<QuestObjectiveTokenKind, Map<number, string>> = {
        npc: new Map(),
        item: new Map(),
        monster: new Map(),
        map: new Map(),
        subarea: new Map(),
        alteration: new Map(),
    };

    if (wanted.npc.size > 0) {
        await Promise.all([...wanted.npc].map(async (id) => {
            try {
                const entry = await getClientNpcEntry(id);
                if (entry?.name) names.npc.set(id, entry.name);
            } catch {
                // Nom introuvable : libellé générique « un PNJ » (jamais d'id brut).
            }
        }));
    }
    if (wanted.item.size > 0) {
        try {
            const rows = await db.gameItem.findMany({
                where: { ankamaId: { in: [...wanted.item] } },
                select: { ankamaId: true, name: true },
            });
            for (const row of rows) {
                if (row?.name) names.item.set(Number(row.ankamaId), row.name);
            }
        } catch {
            // Repli « un objet ».
        }
    }
    if (wanted.monster.size > 0) {
        try {
            const rows = await loadClientMonsterCatalog();
            for (const row of rows) {
                if (wanted.monster.has(row.monsterId) && row.name) {
                    names.monster.set(row.monsterId, row.name);
                }
            }
        } catch {
            // Repli « un monstre ».
        }
    }
    if (wanted.subarea.size > 0 || wanted.map.size > 0) {
        const worldmap = getWorldmapData();
        for (const id of wanted.subarea) {
            const label = subAreaLabel(worldmap, id);
            if (label) names.subarea.set(id, label);
        }
        if (worldmap && Array.isArray(worldmap.maps)) {
            const subAreaByMapId = new Map<number, number>();
            for (const raw of worldmap.maps as Record<string, unknown>[]) {
                const mapId = Math.floor(Number(raw?.id) || 0);
                const subAreaId = Math.floor(Number(raw?.subAreaId) || 0);
                if (mapId > 0 && subAreaId > 0) subAreaByMapId.set(mapId, subAreaId);
            }
            for (const id of wanted.map) {
                const label = subAreaLabel(worldmap, subAreaByMapId.get(id) ?? null);
                if (label) names.map.set(id, label);
            }
        }
    }

    return objectives
        .map((objective) => ({
            title: objective.title ? truncateText(formatQuestObjectiveText(objective.title, names)) : null,
            text: truncateText(formatQuestObjectiveText(objective.text, names)),
        }))
        .filter((objective) => Boolean(objective.title || objective.text));
}

const QUEST_TYPE_KEY_SET = new Set<string>(QUEST_TYPE_KEYS);
const MAX_QUEST_NPCS = 3;

function normalizeQuestTypeKey(raw: unknown): QuestTypeKey {
    return typeof raw === "string" && QUEST_TYPE_KEY_SET.has(raw) ? (raw as QuestTypeKey) : "secondaire";
}

function dofusDbQuestUrl(id: unknown): string | null {
    const n = typeof id === "number" ? id : Number(id);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    return `https://dofusdb.fr/fr/database/quest/${n}`;
}

function roleRank(role: NpcQuestRole): number {
    const index = NPC_QUEST_ROLE_ORDER.indexOf(role);
    return index >= 0 ? index : NPC_QUEST_ROLE_ORDER.length;
}

/** PNJ de la quête depuis l'annuaire client (snapshot) ; repli nom déclaré DofusDex. */
async function resolveTileQuestNpcs(
    questId: number | null,
    fallbackName: string | null,
): Promise<MapTileQuestNpc[]> {
    const out: MapTileQuestNpc[] = [];
    const seen = new Set<number>();
    if (questId) {
        try {
            const refs = await getClientQuestNpcs(questId);
            const sorted = [...refs].sort((a, b) => {
                const ra = a.roles.length > 0 ? roleRank(a.roles[0]) : 99;
                const rb = b.roles.length > 0 ? roleRank(b.roles[0]) : 99;
                return ra - rb;
            });
            for (const ref of sorted) {
                if (out.length >= MAX_QUEST_NPCS) break;
                if (seen.has(ref.npcId)) continue;
                seen.add(ref.npcId);
                out.push({
                    npcId: ref.npcId,
                    name: ref.name,
                    roles: ref.roles.map((role) => NPC_QUEST_ROLE_LABEL[role]),
                });
            }
        } catch {
            // Annuaire indisponible : jamais d'échec de la tuile, repli ci-dessous.
        }
    }
    if (out.length === 0 && fallbackName && fallbackName.trim()) {
        out.push({ npcId: null, name: fallbackName.trim().slice(0, 120), roles: ["PNJ"] });
    }
    return out;
}

async function toQuestDto(
    row: any,
    requestedMapId?: number,
    allowedMapIds?: ReadonlySet<number>,
): Promise<MapTileQuest> {
    const chain = row?.chain && typeof row.chain === "object" ? row.chain : null;
    const dofus = chain?.dofus && typeof chain.dofus === "object" ? chain.dofus : null;
    const stepOrder = Number(row?.stepOrder);
    const name = String(row?.name ?? "");
    const npcName = typeof row?.npcName === "string" ? row.npcName : null;
    const [npcs, objectives] = await Promise.all([
        resolveTileQuestNpcs(Number.isSafeInteger(Number(row?.dofusdbId)) ? Number(row.dofusdbId) : null, npcName),
        resolveObjectiveTexts(normalizeObjectives(row?.objectives, requestedMapId, allowedMapIds)),
    ]);

    return {
        id: String(row?.id ?? ""),
        name,
        zone: typeof row?.zone === "string" ? row.zone : null,
        npcSubArea: typeof row?.npcSubArea === "string" ? row.npcSubArea : null,
        questType: String(row?.questType ?? "QUEST"),
        questTypeKey: normalizeQuestTypeKey(row?.questType),
        origin: "dofus",
        levelMin: null,
        levelMax: null,
        stepOrder: Number.isFinite(stepOrder) ? Math.trunc(stepOrder) : 0,
        mapId: Number.isInteger(row?.mapId) ? row.mapId : null,
        posX: Number.isFinite(Number(row?.posX)) ? Math.trunc(Number(row.posX)) : 0,
        posY: Number.isFinite(Number(row?.posY)) ? Math.trunc(Number(row.posY)) : 0,
        isDungeon: row?.isDungeon === true,
        isOptional: row?.isOptional === true,
        objectives,
        npcs,
        noobsUrl: resolveNoobsUrl(name, row?.externalRef),
        dofusDbUrl: dofusDbQuestUrl(row?.dofusdbId),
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

async function toSnapshotQuestDto(meta: QuestTileSnapshotMeta): Promise<MapTileQuest> {
    const typeInput = { type: meta.type, repeatType: meta.repeatType, isEvent: meta.isEvent };
    const questTypeKey = resolveQuestTypeKey(typeInput);
    const npcs = await resolveTileQuestNpcs(meta.id, null);
    return {
        id: `game-${meta.id}`,
        name: meta.name,
        zone: null,
        npcSubArea: null,
        questType: questTypeLabel(typeInput).replace(/^Quête /, ""),
        questTypeKey,
        origin: "catalogue",
        levelMin: meta.levelMin,
        levelMax: meta.levelMax,
        stepOrder: 0,
        mapId: null,
        posX: 0,
        posY: 0,
        isDungeon: false,
        isOptional: false,
        objectives: [],
        npcs,
        noobsUrl: resolveNoobsUrl(meta.name),
        dofusDbUrl: dofusDbQuestUrl(meta.id),
        chain: null,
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
        const dofusQuests = await Promise.all(uniqueRows.map((row) => toQuestDto(row, mapId, allowed)));
        let quests = dofusQuests;

        // Complément snapshot client : toutes les quêtes du jeu localisées sur la
        // tuile (départ + objectifs), dédupliquées des chaînes DofusDex déjà listées.
        if (worldId !== undefined && quests.length < MAX_QUESTS) {
            const tileIndex = getWorldmapTileIndex();
            const snapshot = tileIndex ? await loadQuestTileSnapshotIndex(tileIndex) : null;
            if (snapshot) {
                const keys = buildQuestTileLookupKeys({ worldId, x: posX, y: posY, mapId });
                const seenNames = new Set<string>(
                    uniqueRows.map((row) => normalizeQuestName(row?.name)).filter(Boolean),
                );
                const seenIds = new Set<number>(
                    uniqueRows
                        .map((row) => Number(row?.dofusdbId))
                        .filter((n) => Number.isSafeInteger(n) && n > 0),
                );
                const extras = getSnapshotQuestIdsForKeys(snapshot, keys)
                    .map((id) => snapshot.quests.get(id))
                    .filter((meta): meta is QuestTileSnapshotMeta => {
                        if (!meta || seenIds.has(meta.id)) return false;
                        const name = normalizeQuestName(meta.name);
                        return Boolean(name) && !seenNames.has(name);
                    })
                    .sort(
                        (a, b) =>
                            (a.levelMin ?? 0) - (b.levelMin ?? 0) ||
                            a.name.localeCompare(b.name, "fr"),
                    )
                    .slice(0, MAX_QUESTS - quests.length);
                if (extras.length > 0) {
                    const extraQuests = await Promise.all(extras.map((meta) => toSnapshotQuestDto(meta)));
                    const filtered: MapTileQuest[] = [];
                    for (const quest of extraQuests) {
                        const name = normalizeQuestName(quest.name);
                        if (!name || seenNames.has(name)) continue;
                        seenNames.add(name);
                        filtered.push(quest);
                    }
                    quests = [...quests, ...filtered].slice(0, MAX_QUESTS);
                }
            }
        }

        return { success: true, data: { quests, total: quests.length } };
    } catch (error) {
        logger.error("[getMapTileQuests] Error:", { error });
        return { success: false, error: "Erreur lors du chargement des quêtes" };
    }
}
