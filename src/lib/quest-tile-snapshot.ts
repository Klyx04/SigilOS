/**
 * Index **pur** quêtes → tuiles HD depuis le snapshot client (`quests`,
 * `quest_steps`, `quest_objectives`).
 *
 * Pourquoi ce module : `DofusQuestEntry` ne couvre que les chaînes curatées
 * (554 quêtes uniques sur ~1 998 `GameQuest`). Le snapshot client porte, pour
 * chaque quête, sa carte de départ (`start_position[].map_id`) et les cartes
 * de ses objectifs (`quest_objectives.map_id`), ce qui permet d'afficher
 * toutes les quêtes sur leur tuile sans inventer de localisation.
 *
 * Règles :
 *  - seules les cartes positives/connues (ou intérieures projetées par
 *    `resolveMapLocation`, comme le backfill `DofusQuestEntry`) produisent des
 *    clés de tuile ; une carte absente de `worldmap.json` reste ignorée ;
 *  - une quête sans aucune carte résolue n'entre dans aucun index ;
 *  - les clés suivent exactement le format de `quest-tile-location`
 *    (`worldId:x:y`, `map:<canonical>`, `map:<résolue>`), bornées par
 *    `MAX_TILE_KEYS`.
 */

import {
    MAX_TILE_KEYS,
    canonicalMapIdForTile,
    mapKey,
    resolveMapLocation,
    type QuestTileIndex,
} from "@/lib/quest-tile-location";

export interface QuestTileSnapshotDatasets {
    quests?: readonly unknown[];
    quest_steps?: readonly unknown[];
    quest_objectives?: readonly unknown[];
}

export interface QuestTileSnapshotMeta {
    id: number;
    name: string;
    levelMin: number | null;
    levelMax: number | null;
    /** `type` client : 0 secondaire · 1 découverte · 2 principale · 3 primordiale. */
    type: number;
    /** `repeatType` client : 0 unique · 1 répétable · 3 journalière événementielle. */
    repeatType: number;
    isEvent: boolean;
}

export interface QuestTileSnapshotIndex {
    /** Clé de tuile ou de carte → identifiants de quêtes (dédupliqués, triés). */
    byKey: Map<string, number[]>;
    quests: Map<number, QuestTileSnapshotMeta>;
}

function toRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function toPositiveInt(value: unknown): number | null {
    if (typeof value === "number") {
        return Number.isInteger(value) && value > 0 ? value : null;
    }
    if (typeof value === "string" && value.trim() !== "") {
        const n = Number(value);
        return Number.isInteger(n) && n > 0 ? n : null;
    }
    return null;
}

function toIntOr(value: unknown, fallback: number): number {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function asArray(value: unknown): unknown[] {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    if (value && typeof value === "object") return [value];
    return [];
}

function addMapKeys(tileIndex: QuestTileIndex, mapId: number, keys: Set<string>): void {
    const resolved = resolveMapLocation(tileIndex, mapId);
    if (!resolved) return;
    keys.add(mapKey(resolved.mapId));
    if (!resolved.tileKey || resolved.worldId == null) return;
    keys.add(resolved.tileKey);
    const canonical = canonicalMapIdForTile(tileIndex, resolved.worldId, resolved.x, resolved.y);
    if (canonical != null) keys.add(mapKey(canonical));
}

/**
 * Construit l'index des quêtes du snapshot client. Les lignes malformées sont
 * ignorées silencieusement ; chaque quête est bornée à `MAX_TILE_KEYS` clés.
 */
export function buildQuestTileSnapshotIndex(
    datasets: QuestTileSnapshotDatasets,
    tileIndex: QuestTileIndex,
): QuestTileSnapshotIndex {
    const quests = new Map<number, QuestTileSnapshotMeta>();
    const startMapIds = new Map<number, Set<number>>();
    const addStartMap = (questId: number, mapId: number) => {
        const set = startMapIds.get(questId) ?? new Set<number>();
        set.add(mapId);
        startMapIds.set(questId, set);
    };

    for (const raw of datasets.quests ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const id = toPositiveInt(row.id);
        const name = typeof row.name === "string" ? row.name.trim() : "";
        if (!id || !name || quests.has(id)) continue;
        quests.set(id, {
            id,
            name: name.slice(0, 200),
            levelMin: toPositiveInt(row.level_min ?? row.levelMin),
            levelMax: toPositiveInt(row.level_max ?? row.levelMax),
            type: toIntOr(row.type, 0),
            repeatType: toIntOr(row.repeat_type ?? row.repeatType, 0),
            isEvent: row.is_event === true || row.is_event === 1 || row.isEvent === true || row.isEvent === 1,
        });
        for (const startRaw of asArray(row.start_position ?? row.startPosition)) {
            const start = toRecord(startRaw);
            if (!start) continue;
            const mapId = toPositiveInt(start.map_id ?? start.mapId);
            if (mapId) addStartMap(id, mapId);
        }
    }

    const questByStep = new Map<number, number>();
    for (const raw of datasets.quest_steps ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const stepId = toPositiveInt(row.id);
        const questId = toPositiveInt(row.quest_id ?? row.questId);
        if (stepId && questId && quests.has(questId)) questByStep.set(stepId, questId);
    }

    const objectiveMapIds = new Map<number, Set<number>>();
    const addObjectiveMap = (questId: number, mapId: number) => {
        const set = objectiveMapIds.get(questId) ?? new Set<number>();
        set.add(mapId);
        objectiveMapIds.set(questId, set);
    };
    for (const raw of datasets.quest_objectives ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const mapId = toPositiveInt(row.map_id ?? row.mapId);
        if (!mapId) continue;
        const stepId = toPositiveInt(row.step_id ?? row.stepId);
        const questId = stepId ? questByStep.get(stepId) : null;
        if (questId) addObjectiveMap(questId, mapId);
    }

    const byKeySets = new Map<string, Set<number>>();
    const recordQuest = (questId: number, mapIds: Set<number> | undefined) => {
        if (!mapIds || mapIds.size === 0) return;
        const keys = new Set<string>();
        for (const mapId of mapIds) {
            if (keys.size >= MAX_TILE_KEYS) break;
            addMapKeys(tileIndex, mapId, keys);
        }
        for (const key of keys) {
            const bucket = byKeySets.get(key) ?? new Set<number>();
            bucket.add(questId);
            byKeySets.set(key, bucket);
        }
    };
    for (const questId of quests.keys()) {
        recordQuest(questId, startMapIds.get(questId));
        recordQuest(questId, objectiveMapIds.get(questId));
    }

    const byKey = new Map<string, number[]>();
    for (const [key, ids] of byKeySets) {
        byKey.set(key, [...ids].sort((a, b) => a - b));
    }
    return { byKey, quests };
}

/** Identifiants de quêtes trouvés pour les clés demandées (dédupliqués). */
export function getSnapshotQuestIdsForKeys(
    index: QuestTileSnapshotIndex | null | undefined,
    keys: readonly string[],
): number[] {
    if (!index) return [];
    const ids = new Set<number>();
    for (const key of keys) {
        for (const id of index.byKey.get(key) ?? []) ids.add(id);
    }
    return [...ids].sort((a, b) => a - b);
}
