#!/usr/bin/env -S npx tsx
/**
 * **Backfill des localisations de quêtes → tuiles HD** (`DofusQuestEntry.tileKeys`,
 * `mapId`, `posX`, `posY`).
 *
 * Mesure locale du 30/12/2026 : 921 entrées `DofusQuestEntry`, `mapId` non nul
 * sur **0**, `coords` sur 431 (dont 421 résolues dans `worldmap.json`), carte de
 * départ `GameQuest.imageUrl` sur 781 entrées liées, et `objectifs.mapId` sur
 * 0. Sans backfill, l'onglet « Quêtes » d'une tuile HD interrogeait `mapId` et
 * affichait 0 partout.
 *
 * Sources (dans l'ordre, dédupliquées par la règle pure
 * `src/lib/quest-tile-location.ts`) :
 *  1. `DofusQuestEntry.coords` (`{ x, y, worldId }`, objectif DofusDB) ;
 *  2. `DofusQuestEntry.positions[]` ;
 *  3. `GameQuest.imageUrl` (carte de départ DofusDB) ;
 *  4. `GameQuest.contentJson` objectifs porteurs d'un `mapId` ;
 *  5. `DofusQuestEntry.objectives` porteurs d'un `mapId` ;
 *  6. `rush-quest-positions.json` **en repli seulement** si rien d'autre.
 *
 * **Dry-run par défaut** ; `--apply` écrit. Idempotent : un second passage ne
 * trouve plus rien à modifier. Aucune écriture hors des lignes `entryKind = QUEST`.
 *
 *   npx -y tsx scripts/backfill-dofus-quest-locations.ts
 *   npx -y tsx scripts/backfill-dofus-quest-locations.ts --apply
 *
 * Sur le VPS, dans le conteneur ops (mêmes variables env que l'app) :
 *   docker compose ... run --rm -T ops-beta npx -y tsx scripts/backfill-dofus-quest-locations.ts --apply
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

import { db } from "../src/lib/prisma";
import { logger } from "../src/lib/logger";
import { questMapIdFromImageUrl } from "../src/lib/quest-minimap";
import {
    buildQuestTileIndex,
    extractObjectiveMapIds,
    extractQuestLocation,
} from "../src/lib/quest-tile-location";

const apply = process.argv.includes("--apply");

interface WorldmapFile {
    maps?: unknown[];
}

interface GameQuestSpatialInfo {
    imageMapId: number | null;
    objectiveMapIds: number[];
}

interface RowToUpdate {
    id: string;
    name: string;
    beforeTileKeys: string[];
    tileKeys: string[];
    mapId: number | null;
    posX: number;
    posY: number;
}

function parseGameQuestObjectives(raw: unknown): number[] {
    if (!raw || typeof raw !== "object") return [];
    const steps = (raw as { steps?: unknown }).steps;
    if (!Array.isArray(steps)) return [];
    const objectives: unknown[] = [];
    for (const step of steps) {
        if (!step || typeof step !== "object") continue;
        const list = (step as { objectives?: unknown }).objectives;
        if (Array.isArray(list)) objectives.push(...list);
    }
    return extractObjectiveMapIds(objectives);
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

async function main() {
    const worldmapPath = path.join(process.cwd(), "public", "game-data", "worldmap.json");
    const rushPath = path.join(process.cwd(), "src", "data", "rush-quest-positions.json");
    const worldmap = JSON.parse(fs.readFileSync(worldmapPath, "utf8")) as WorldmapFile;
    const rushPositions = JSON.parse(fs.readFileSync(rushPath, "utf8")) as Record<string, unknown>;
    const index = buildQuestTileIndex(worldmap.maps ?? []);

    const rows = await db.dofusQuestEntry.findMany({
        where: { entryKind: "QUEST" },
        select: {
            id: true,
            name: true,
            coords: true,
            positions: true,
            objectives: true,
            dofusdbId: true,
            mapId: true,
            posX: true,
            posY: true,
            tileKeys: true,
        },
    });

    const gameQuests = await db.gameQuest.findMany({
        where: { dofusDbId: { not: null } },
        select: { dofusDbId: true, imageUrl: true, contentJson: true },
    });
    const spatialByQuestId = new Map<number, GameQuestSpatialInfo>();
    for (const quest of gameQuests) {
        if (quest.dofusDbId == null) continue;
        const id = Number(quest.dofusDbId);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        const existing = spatialByQuestId.get(id) ?? { imageMapId: null, objectiveMapIds: [] };
        const imageMapId = questMapIdFromImageUrl(quest.imageUrl);
        if (imageMapId != null && existing.imageMapId == null) existing.imageMapId = imageMapId;
        const objectiveMapIds = parseGameQuestObjectives(quest.contentJson);
        if (objectiveMapIds.length > 0) {
            existing.objectiveMapIds = [...new Set([...existing.objectiveMapIds, ...objectiveMapIds])];
        }
        spatialByQuestId.set(id, existing);
    }

    const updates: RowToUpdate[] = [];
    const sourceCounts: Record<string, number> = {};
    const tilesBefore = new Set<string>();
    const tilesAfter = new Set<string>();
    let coveredBefore = 0;
    let coveredAfter = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const row of rows) {
        const currentKeys = Array.isArray(row.tileKeys) ? [...row.tileKeys] : [];
        if (currentKeys.length > 0) coveredBefore++;
        for (const key of currentKeys) if (!key.startsWith("map:")) tilesBefore.add(key);

        const spatial = row.dofusdbId != null ? spatialByQuestId.get(Number(row.dofusdbId)) : undefined;
        const rushPosition =
            row.dofusdbId != null ? rushPositions[String(row.dofusdbId)] : undefined;
        const location = extractQuestLocation(
            {
                coords: row.coords,
                positions: row.positions,
                objectives: row.objectives,
                imageMapId: spatial?.imageMapId ?? null,
                contentObjectiveMapIds: spatial?.objectiveMapIds ?? [],
            },
            index,
            { rushPosition },
        );

        if (location.tileKeys.length === 0 || !location.primary) {
            skipped++;
            continue;
        }
        coveredAfter++;
        const primarySource = location.locations[0]?.source ?? "inconnue";
        sourceCounts[primarySource] = (sourceCounts[primarySource] ?? 0) + 1;

        const desiredKeys = [...new Set(location.tileKeys)].sort();
        for (const key of desiredKeys) if (!key.startsWith("map:")) tilesAfter.add(key);
        const currentSorted = [...currentKeys].sort();
        const desiredMapId = location.primary.mapId;
        const desiredPosX = location.primary.x;
        const desiredPosY = location.primary.y;
        if (
            sameKeys(currentSorted, desiredKeys) &&
            row.mapId === desiredMapId &&
            row.posX === desiredPosX &&
            row.posY === desiredPosY
        ) {
            unchanged++;
            continue;
        }
        updates.push({
            id: row.id,
            name: row.name,
            beforeTileKeys: currentKeys,
            tileKeys: desiredKeys,
            mapId: desiredMapId,
            posX: desiredPosX,
            posY: desiredPosY,
        });
    }

    logger.info("[backfill-dofus-quest-locations] Synthèse", {
        mode: apply ? "apply" : "dry-run",
        questEntries: rows.length,
        coveredBefore,
        coveredAfter,
        tilesBefore: tilesBefore.size,
        tilesAfter: tilesAfter.size,
        unchanged,
        skipped,
        toUpdate: updates.length,
        sources: sourceCounts,
        sample: updates.slice(0, 8).map((update) => ({
            name: update.name,
            before: update.beforeTileKeys.length,
            after: update.tileKeys.length,
            mapId: update.mapId,
        })),
    });

    if (!apply) {
        logger.info("[backfill-dofus-quest-locations] Dry-run : relancer avec --apply pour écrire en base.");
        return;
    }

    let written = 0;
    for (const update of updates) {
        await db.dofusQuestEntry.update({
            where: { id: update.id },
            data: {
                tileKeys: update.tileKeys,
                mapId: update.mapId,
                posX: update.posX,
                posY: update.posY,
            },
        });
        written++;
    }
    logger.info("[backfill-dofus-quest-locations] Écriture terminée", { written });
}

main()
    .catch((error) => {
        logger.error("[backfill-dofus-quest-locations] Échec", { error });
        process.exitCode = 1;
    })
    .finally(async () => {
        await db.$disconnect();
    });
