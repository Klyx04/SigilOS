/**
 * Catalogue de **cartes tactiques client** (règles pures) — construit depuis les datasets du
 * snapshot Dofus `dungeon_maps` (844 salles) et `dungeons` (207 donjons, 205 avec salles).
 *
 * Remplace la dépendance Dofensive pour les cartes/salles des fiches boss / titans / avis :
 *  - grille `cells[row][col]` : 0 = sol, 1 = trou, 2 = obstacle (même convention que Dofensive) ;
 *  - convention Dofus prouvée : `blue` = défenseurs/monstres (`allyCells`), `red` = attaquants
 *    /joueurs (`enemyCells`) — identique au registre statique `client-maps-registry` ;
 *  - une même salle peut avoir plusieurs layouts (ex. « Normal » vide + layout jouable) : on
 *    garde celui qui porte des placements (rouge/bleu), jamais la variante vide ;
 *  - la salle du boss est le palier ordinal le plus haut (« Cinquième salle »…), sinon la salle
 *    dont le nom porte un boss du donjon, sinon la dernière salle jouable.
 *
 * Module **PUR** (aucun import serveur/fs/Prisma) : le chargement du snapshot vit dans
 * `src/server/game/client-dungeon-catalog.ts` (cache mémoire + lecture disque).
 */

import { layoutToCells } from "./client-maps-registry";
import type { DofensiveDungeonInfo, DofensiveMapData, DofensiveMapLite } from "@/lib/dofensive-api";

const MAX_ROOM_CELL_IDS = 1024;
const MAX_DUNGEON_IDS_PER_ROOM = 8;
const MAX_BOSSES_PER_DUNGEON = 16;
const MAX_MAP_IDS_PER_DUNGEON = 64;
const MAX_NAME_LENGTH = 200;

export interface ClientDungeonRoomRecord {
    id: number;
    name: string;
    dungeonIds: number[];
    blocked: number[];
    holes: number[];
    red: number[];
    blue: number[];
    cellsCount: number;
    posX: number | null;
    posY: number | null;
    subAreaId: number | null;
}

export interface ClientDungeonRecord {
    id: number;
    name: string;
    bossIds: number[];
    bossNames: string[];
    mapIds: number[];
}

export interface ClientDungeonIndex {
    roomsById: Map<number, ClientDungeonRoomRecord>;
    roomsByDungeonId: Map<number, ClientDungeonRoomRecord[]>;
    dungeonsById: Map<number, ClientDungeonRecord>;
    dungeons: ClientDungeonRecord[];
    subareaNames: Map<number, string>;
}

export interface ClientDungeonRoomEntry {
    room: ClientDungeonRoomRecord;
    name: string;
    ordinal: number | null;
    isBoss: boolean;
}

export interface ClientDungeonLookupOptions {
    dofensiveMonsterName?: string | null;
    dofensiveDungeonName?: string | null;
}

export interface ClientBossMonsterEntry {
    id: number;
    name: string;
    imageUrl: string;
    isBoss: true;
}

function toInt(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Math.trunc(Number(value));
    return null;
}

function toText(value: unknown, maxLength = MAX_NAME_LENGTH): string {
    if (typeof value !== "string") return "";
    return value.trim().slice(0, maxLength);
}

function parseIntList(value: unknown, maxLength: number, minValue: number): number[] {
    if (!Array.isArray(value)) return [];
    const out: number[] = [];
    for (const raw of value.slice(0, maxLength)) {
        const n = toInt(raw);
        if (n !== null && n >= minValue) out.push(n);
    }
    return out;
}

function parseOptionalInt(value: unknown): number | null {
    const n = toInt(value);
    return n === null ? null : n;
}

export function parseClientDungeonRoomRecord(raw: unknown): ClientDungeonRoomRecord | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const id = toInt(record.id);
    if (id === null || id <= 0) return null;
    const dungeonIds = [...new Set(parseIntList(record.dungeon_ids ?? record.dungeonIds, MAX_DUNGEON_IDS_PER_ROOM, 1))];
    if (dungeonIds.length === 0) return null;
    return {
        id,
        name: toText(record.name),
        dungeonIds,
        blocked: parseIntList(record.blocked, MAX_ROOM_CELL_IDS, 0),
        holes: parseIntList(record.holes, MAX_ROOM_CELL_IDS, 0),
        red: parseIntList(record.red, MAX_ROOM_CELL_IDS, 0),
        blue: parseIntList(record.blue, MAX_ROOM_CELL_IDS, 0),
        cellsCount: Math.max(0, Math.min(1024, parseOptionalInt(record.cells_count ?? record.cellsCount) ?? 0)),
        posX: parseOptionalInt(record.pos_x ?? record.posX),
        posY: parseOptionalInt(record.pos_y ?? record.posY),
        subAreaId: parseOptionalInt(record.sub_area_id ?? record.subAreaId),
    };
}

export function parseClientDungeonRecord(raw: unknown): ClientDungeonRecord | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const id = toInt(record.id);
    const name = toText(record.name);
    if (id === null || id <= 0 || !name) return null;
    const bossIds = parseIntList(record.bosses ?? record.bossIds, MAX_BOSSES_PER_DUNGEON, 1);
    const rawBossNames = Array.isArray(record.boss_names ?? record.bossNames)
        ? (record.boss_names ?? record.bossNames) as unknown[]
        : [];
    const bossNames = bossIds.map((_, index) => toText(rawBossNames[index], 160));
    return {
        id,
        name,
        bossIds,
        bossNames,
        mapIds: parseIntList(record.map_ids ?? record.mapIds, MAX_MAP_IDS_PER_DUNGEON, 1),
    };
}

export function buildClientDungeonIndex(
    roomsRaw: readonly unknown[],
    dungeonsRaw: readonly unknown[],
    subareasRaw: readonly unknown[] = [],
): ClientDungeonIndex {
    const roomsById = new Map<number, ClientDungeonRoomRecord>();
    const roomsByDungeonId = new Map<number, ClientDungeonRoomRecord[]>();
    const dungeonsById = new Map<number, ClientDungeonRecord>();
    const dungeons: ClientDungeonRecord[] = [];
    const subareaNames = new Map<number, string>();

    for (const raw of subareasRaw) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const record = raw as Record<string, unknown>;
        const id = toInt(record.id);
        const name = toText(record.name, 160);
        if (id !== null && id > 0 && name) subareaNames.set(id, name);
    }
    for (const raw of dungeonsRaw) {
        const dungeon = parseClientDungeonRecord(raw);
        if (!dungeon || dungeonsById.has(dungeon.id)) continue;
        dungeonsById.set(dungeon.id, dungeon);
        dungeons.push(dungeon);
    }
    for (const raw of roomsRaw) {
        const room = parseClientDungeonRoomRecord(raw);
        if (!room || roomsById.has(room.id)) continue;
        roomsById.set(room.id, room);
        for (const dungeonId of room.dungeonIds) {
            const list = roomsByDungeonId.get(dungeonId) ?? [];
            list.push(room);
            roomsByDungeonId.set(dungeonId, list);
        }
    }
    return { roomsById, roomsByDungeonId, dungeonsById, dungeons, subareaNames };
}

/** Normalise un libellé (minuscules, sans accents, ponctuation → espaces). */
function normalizeLabel(value: string): string {
    return String(value ?? "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

const FRENCH_ORDINALS: Record<string, number> = {
    premiere: 1,
    deuxieme: 2,
    troisieme: 3,
    quatrieme: 4,
    cinquieme: 5,
    sixieme: 6,
    septieme: 7,
    huitieme: 8,
    neuvieme: 9,
    dixieme: 10,
    onzieme: 11,
    douzieme: 12,
    treizieme: 13,
    quatorzieme: 14,
    quinzieme: 15,
    seizieme: 16,
    "dix septieme": 17,
    "dix huitieme": 18,
    "dix neuvieme": 19,
    vingtieme: 20,
};

function roomOrdinal(name: string): number | null {
    const normalized = normalizeLabel(name);
    if (!normalized) return null;
    const words = normalized.match(
        /\b(premiere|deuxieme|troisieme|quatrieme|cinquieme|sixieme|septieme|huitieme|neuvieme|dixieme|onzieme|douzieme|treizieme|quatorzieme|quinzieme|seizieme|dix septieme|dix huitieme|dix neuvieme|vingtieme)\s+salle\b/,
    );
    if (words) {
        const ordinal = FRENCH_ORDINALS[words[1]];
        if (ordinal) return ordinal;
    }
    const numeric = normalized.match(/\b(\d{1,2})(?:eme|ere|er|e)\s+salle\b/);
    if (numeric) {
        const ordinal = Number(numeric[1]);
        if (Number.isFinite(ordinal) && ordinal > 0) return ordinal;
    }
    return null;
}

const BOSS_STOP_WORDS = new Set([
    "de",
    "du",
    "des",
    "la",
    "le",
    "les",
    "d",
    "l",
    "en",
    "au",
    "aux",
    "et",
    "sur",
    "pour",
    "avec",
    "sans",
    "un",
    "une",
]);

function significantTokens(value: string): string[] {
    return normalizeLabel(value)
        .split(" ")
        .filter((token) => token.length >= 4 && !BOSS_STOP_WORDS.has(token));
}

function roomLayoutScore(room: ClientDungeonRoomRecord): number {
    let score = 0;
    if (room.red.length > 0 && room.blue.length > 0) score += 4;
    else if (room.red.length > 0 || room.blue.length > 0) score += 2;
    if (room.blocked.length > 0) score += 1;
    return score;
}

function isBetterLayout(candidate: ClientDungeonRoomRecord, current: ClientDungeonRoomRecord): boolean {
    const scoreDiff = roomLayoutScore(candidate) - roomLayoutScore(current);
    if (scoreDiff !== 0) return scoreDiff > 0;
    return candidate.id > current.id;
}

/**
 * Salles d'un donjon, dédupliquées (meilleur layout par nom), ordonnées et marquées `isBoss`.
 * Les salles sans nom (données client partielles) ne sont jamais fusionnées entre elles.
 */
export function selectClientDungeonRooms(index: ClientDungeonIndex, dungeonId: number): ClientDungeonRoomEntry[] {
    const dungeon = index.dungeonsById.get(dungeonId);
    const rooms = index.roomsByDungeonId.get(dungeonId) ?? [];
    const byName = new Map<string, ClientDungeonRoomRecord>();
    for (const room of rooms) {
        const key = normalizeLabel(room.name) || `__id_${room.id}`;
        const current = byName.get(key);
        if (!current || isBetterLayout(room, current)) byName.set(key, room);
    }
    const entries: ClientDungeonRoomEntry[] = [...byName.values()].map((room) => ({
        room,
        name: room.name || (dungeon ? dungeon.name : `Salle #${room.id}`),
        ordinal: roomOrdinal(room.name),
        isBoss: false,
    }));
    const hasOrdinal = entries.some((entry) => entry.ordinal !== null);
    entries.sort((a, b) => {
        if (hasOrdinal) {
            if (a.ordinal !== null && b.ordinal !== null && a.ordinal !== b.ordinal) return a.ordinal - b.ordinal;
            if (a.ordinal !== null && b.ordinal === null) return -1;
            if (a.ordinal === null && b.ordinal !== null) return 1;
        }
        return a.room.id - b.room.id;
    });

    const placementEntries = entries.filter((entry) => entry.room.red.length > 0 || entry.room.blue.length > 0);
    const bossPool = placementEntries.length > 0 ? placementEntries : entries;
    const ordinalEntries = entries.filter((entry) => entry.ordinal !== null);
    if (ordinalEntries.length > 0) {
        const maxOrdinal = Math.max(...ordinalEntries.map((entry) => entry.ordinal as number));
        for (const entry of entries) {
            if (entry.ordinal === maxOrdinal) entry.isBoss = true;
        }
    } else {
        // Un token présent dans le nom du donjon (« Test » dans « Antre Test ») matcherait
        // toutes les salles préfixées du nom du donjon : on l'exclut des tokens de boss.
        const dungeonTokens = new Set(significantTokens(dungeon?.name ?? ""));
        const bossTokens = new Set(
            (dungeon?.bossNames ?? [])
                .flatMap((bossName) => significantTokens(bossName))
                .filter((token) => !dungeonTokens.has(token)),
        );
        const matchedByName = entries.filter((entry) => {
            if (bossTokens.size === 0) return false;
            const normalized = normalizeLabel(entry.name);
            return [...bossTokens].some((token) => normalized.includes(token));
        });
        if (matchedByName.length > 0) {
            for (const entry of matchedByName) entry.isBoss = true;
        } else if (bossPool.length > 0) {
            bossPool[bossPool.length - 1].isBoss = true;
        }
    }
    return entries;
}

function isBossRoomInDungeon(index: ClientDungeonIndex, dungeonId: number, roomId: number): boolean {
    return selectClientDungeonRooms(index, dungeonId).some((entry) => entry.room.id === roomId && entry.isBoss);
}

/** Convertit une salle client en `DofensiveMapData` (même forme que le registre statique). */
export function getClientDungeonMapData(index: ClientDungeonIndex, mapId: number): DofensiveMapData | null {
    const room = index.roomsById.get(mapId);
    if (!room) return null;
    const primaryDungeonId = room.dungeonIds.find((id) => index.dungeonsById.has(id)) ?? room.dungeonIds[0] ?? null;
    const dungeon = primaryDungeonId !== null ? index.dungeonsById.get(primaryDungeonId) : undefined;
    const isBossMap = room.dungeonIds.some((dungeonId) => isBossRoomInDungeon(index, dungeonId, room.id));
    const subareaName = room.subAreaId !== null ? (index.subareaNames.get(room.subAreaId) ?? null) : null;
    return {
        id: room.id,
        name: room.name || (dungeon ? dungeon.name : `Salle #${room.id}`),
        subarea:
            room.subAreaId !== null && subareaName
                ? { id: room.subAreaId, name: subareaName }
                : null,
        dungeon: dungeon
            ? { id: dungeon.id, name: dungeon.name }
            : primaryDungeonId !== null
              ? { id: primaryDungeonId, name: `Donjon #${primaryDungeonId}` }
              : null,
        isBossMap,
        coordinates:
            room.posX !== null && room.posY !== null ? { x: room.posX, y: room.posY } : null,
        cells: layoutToCells({ blocked: room.blocked, holes: room.holes }),
        allyCells: [...room.blue],
        enemyCells: [...room.red],
    };
}

function preferStableDungeons(candidates: ClientDungeonRecord[]): ClientDungeonRecord[] {
    return [...candidates].sort((a, b) => {
        const aAdventure = /\(aventure\)/i.test(a.name) ? 1 : 0;
        const bAdventure = /\(aventure\)/i.test(b.name) ? 1 : 0;
        if (aAdventure !== bAdventure) return aAdventure - bAdventure;
        return a.id - b.id;
    });
}

/** Retrouve un donjon du snapshot par nom (ou alias) ; `null` si le nom fourni ne matche rien. */
export function findClientDungeonForBoss(
    index: ClientDungeonIndex,
    bossName: string,
    dungeonName?: string,
    opts?: ClientDungeonLookupOptions,
): ClientDungeonRecord | null {
    const requested = [dungeonName, opts?.dofensiveDungeonName]
        .map((value) => normalizeLabel(String(value ?? "")))
        .filter(Boolean);
    const stableDungeons = preferStableDungeons(index.dungeons);

    if (requested.length > 0) {
        for (const req of requested) {
            const exact = stableDungeons.find((dungeon) => normalizeLabel(dungeon.name) === req);
            if (exact) return exact;
        }
        const loose = stableDungeons.find((dungeon) => {
            const name = normalizeLabel(dungeon.name);
            return requested.some(
                (req) => req.length >= 4 && (name === req || name.includes(req) || req.includes(name)),
            );
        });
        if (loose) return loose;
        // Libellé de donjon DB différent du snapshot (ex. renommage/alias) : on tente le boss
        // plutôt que d'échouer alors que le snapshot couvre le donjon.
    }

    const bossKeys = [bossName, opts?.dofensiveMonsterName]
        .map((value) => normalizeLabel(String(value ?? "")))
        .filter(Boolean);
    if (bossKeys.length === 0) return null;

    const byBossName = stableDungeons.find((dungeon) =>
        dungeon.bossNames.some((name) => bossKeys.includes(normalizeLabel(name))),
    );
    if (byBossName) return byBossName;

    const loose = stableDungeons.find((dungeon) => {
        const name = normalizeLabel(dungeon.name);
        return bossKeys.some((key) => {
            if (key.length < 4) return false;
            if (name.includes(key) || key.includes(name)) return true;
            return dungeon.bossNames.some((boss) => {
                const normalizedBoss = normalizeLabel(boss);
                return normalizedBoss.length >= 4 && (normalizedBoss.includes(key) || key.includes(normalizedBoss));
            });
        });
    });
    return loose ?? null;
}

/** Donjon + salles du snapshot client, même forme que `DofensiveDungeonInfo` (sans réseau). */
export function getClientDungeonInfoForBoss(
    index: ClientDungeonIndex,
    bossName: string,
    dungeonName?: string,
    opts?: ClientDungeonLookupOptions,
): DofensiveDungeonInfo | null {
    const dungeon = findClientDungeonForBoss(index, bossName, dungeonName, opts);
    if (!dungeon) return null;
    const rooms = selectClientDungeonRooms(index, dungeon.id);
    const maps: DofensiveMapLite[] = rooms.map((entry) => ({
        id: entry.room.id,
        name: entry.name,
        isBoss: entry.isBoss,
        fromClient: true,
    }));
    const requestedBossKeys = [bossName, opts?.dofensiveMonsterName]
        .map((value) => normalizeLabel(String(value ?? "")))
        .filter(Boolean);
    const matchedBossPosition = dungeon.bossNames.findIndex((name) => {
        const normalized = normalizeLabel(name);
        return (
            normalized &&
            requestedBossKeys.some(
                (key) => key === normalized || (key.length >= 4 && (normalized.includes(key) || key.includes(normalized))),
            )
        );
    });
    const bossMonsterId =
        matchedBossPosition >= 0
            ? (dungeon.bossIds[matchedBossPosition] ?? dungeon.bossIds[0] ?? null)
            : (dungeon.bossIds[0] ?? null);
    return {
        dungeonId: dungeon.id,
        dungeonName: dungeon.name,
        maps,
        monsters: dungeon.bossIds.map((id, position) => ({
            id,
            name: dungeon.bossNames[position] || `Boss #${id}`,
        })),
        bossMonsterId,
    };
}

/** Boss du donjon (repli local des « monstres de salle ») — image servie par le proxy interne. */
export function getClientDungeonBossMonsters(
    index: ClientDungeonIndex,
    bossName: string,
    dungeonName?: string,
    bossMonsterId?: number | null,
): ClientBossMonsterEntry[] {
    const safeBossId = toInt(bossMonsterId);
    let dungeon: ClientDungeonRecord | null = null;
    if (safeBossId !== null && safeBossId > 0) {
        const candidates = preferStableDungeons(index.dungeons.filter((candidate) => candidate.bossIds.includes(safeBossId)));
        if (candidates.length > 0) {
            const requested = normalizeLabel(String(dungeonName ?? ""));
            if (requested) {
                dungeon =
                    candidates.find((candidate) => {
                        const name = normalizeLabel(candidate.name);
                        return name === requested || (requested.length >= 4 && (name.includes(requested) || requested.includes(name)));
                    }) ?? null;
            }
            if (!dungeon) dungeon = candidates[0] ?? null;
        }
    }
    if (!dungeon) dungeon = findClientDungeonForBoss(index, bossName, dungeonName);
    if (!dungeon) return [];
    return dungeon.bossIds.map((id, position) => ({
        id,
        name: dungeon.bossNames[position] || `Boss #${id}`,
        imageUrl: `/api/assets-dofus/monsters/${id}`,
        isBoss: true as const,
    }));
}
