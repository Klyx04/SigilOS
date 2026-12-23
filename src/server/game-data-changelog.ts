/**
 * Lot 2 ter — construction et publication de l'édition changelog Discord d'un snapshot client.
 *
 *   · calcule les cartes visibles en **fusionnant en flux** les NDJSON gz du snapshot cible et
 *     du snapshot précédent (triés par clé) — jamais tout en mémoire (worker 512 Mo) ;
 *   · ne montre que les champs utiles (les `name_id`/`description_id` et champs techniques qui
 *     changent en masse ne produisent aucune carte) ;
 *   · pré-rend les pages Discord Components V2 et les stocke dans
 *     `private_uploads/game-data/changelogs/<snapshotId>.json` ;
 *   · publication **automatique** seulement si changements réels, **zéro anomalie** et salon
 *     configuré (`GAME_DATA_CHANGELOG_CHANNEL_ID`) ; anomalie ⇒ brouillon + publication
 *     manuelle depuis God. Re-publication = édition du message existant (`patchChannelMessage`).
 */

import { createReadStream } from "fs";
import { compose } from "stream";
import { createGunzip } from "zlib";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
    clientSnapshotTransportManifestSchema,
    type GameDataClientDatasetName,
} from "@/lib/game-data-client-snapshots";
import {
    CHANGELOG_CATEGORY_IDS,
    CHANGELOG_MAX_CARDS_PER_CATEGORY,
    CHANGELOG_MAX_CARDS_PER_DATASET,
    CHANGELOG_REMOVED_GROUP_THRESHOLD,
    GAME_DATA_CHANGELOG_CHANNEL_ENV,
    buildChangelogCard,
    buildChangelogMessagePayload,
    buildRemovedGroupCard,
    emptyChangelogLookups,
    paginateChangelogCards,
    validateChangelogPayload,
    type ChangelogCard,
    type ChangelogCategoryId,
    type ChangelogMessagePayload,
    type ChangelogLookups,
} from "@/lib/game-data-changelog-discord";
import { clientSnapshotDatasetPath, clientSnapshotFileExists } from "@/server/game-data-snapshot-storage";
import {
    acquireChangelogPublishLock,
    readChangelogEdition,
    writeChangelogEdition,
    type GameDataChangelogEdition,
} from "@/server/game-data-changelog-store";
import { patchChannelMessageOutcome, postChannelMessage } from "@/server/discord";
import { isDiscordSnowflake } from "@/lib/discord-ids";
import { getAppBaseUrl } from "@/lib/utils";

type SnapshotRef = { clientVersion: string; snapshotSha256: string };
type JsonRecord = Record<string, unknown>;

const DATASET_ORDER: readonly GameDataClientDatasetName[] = [
    "items",
    "item_sets",
    "maps",
    "dungeons",
    "dungeon_maps",
    "monsters",
    "monster_races",
    "monster_super_races",
    "spells",
    "spell_levels",
    "spell_states",
    "spell_types",
    "quests",
    "quest_steps",
    "quest_objectives",
    "quest_categories",
    "quest_objective_types",
    "achievements",
    "achievement_objectives",
    "achievement_rewards",
    "achievement_categories",
    "world_maps",
    "super_areas",
    "areas",
    "subareas",
    "effects",
    "characteristics",
    "item_types",
    "item_super_types",
    "recipes",
    "breeds",
];

const MAX_JSON_LINE_BYTES = 4 * 1024 * 1024;

/** Origine unique du site (`getAppBaseUrl` — jamais de lecture directe de l'env ni d'URL en dur). */
export function resolveChangelogBaseUrl(): string {
    return getAppBaseUrl().replace(/\/+$/, "");
}

export function getConfiguredChangelogChannelId(
    env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): string | null {
    const raw = String(env[GAME_DATA_CHANGELOG_CHANNEL_ENV] ?? "").trim();
    return isDiscordSnowflake(raw) ? raw : null;
}

async function* streamNdjsonRecords(filePath: string): AsyncGenerator<JsonRecord> {
    const stream = compose(createReadStream(filePath), createGunzip());
    let buffer: Buffer = Buffer.alloc(0);
    let oversized = false;
    const parseLine = (lineBuffer: Buffer): JsonRecord | null => {
        let line = lineBuffer;
        if (line.length > 0 && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
        if (line.length === 0) return null;
        try {
            const parsed: unknown = JSON.parse(line.toString("utf8"));
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as JsonRecord) : null;
        } catch {
            return null;
        }
    };
    for await (const chunk of stream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        buffer = buffer.length > 0 ? Buffer.concat([buffer, buf]) : buf;
        let newline = buffer.indexOf(0x0a);
        while (newline !== -1) {
            if (!oversized) {
                const record = parseLine(buffer.subarray(0, newline));
                if (record) yield record;
            }
            oversized = false;
            buffer = buffer.subarray(newline + 1);
            newline = buffer.indexOf(0x0a);
        }
        if (buffer.length > MAX_JSON_LINE_BYTES) {
            oversized = true;
            buffer = Buffer.alloc(0);
        }
    }
    if (!oversized && buffer.length > 0) {
        const record = parseLine(buffer);
        if (record) yield record;
    }
}

function asNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function applyLookups(
    lookups: ChangelogLookups,
    snapshot: SnapshotRef,
    overwrite: boolean,
): Promise<void> {
    const forEach = async (dataset: GameDataClientDatasetName, fn: (record: JsonRecord) => void): Promise<void> => {
        try {
            const filePath = clientSnapshotDatasetPath(snapshot.clientVersion, snapshot.snapshotSha256, dataset);
            if (!(await clientSnapshotFileExists(filePath))) return;
            for await (const record of streamNdjsonRecords(filePath)) fn(record);
        } catch (error) {
            logger.warn("[GameDataChangelog] lecture lookup impossible", {
                dataset,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    };
    const fillName = (map: Map<number, string>, dataset: GameDataClientDatasetName, nameKeys: string[] = ["name"]) =>
        forEach(dataset, (record) => {
            const id = asNumber(record.id);
            if (id === null) return;
            if (!overwrite && map.has(id)) return;
            for (const key of nameKeys) {
                const name = asString(record[key]);
                if (name) {
                    map.set(id, name);
                    return;
                }
            }
        });

    await fillName(lookups.itemSets, "item_sets");
    await fillName(lookups.items, "items");
    await fillName(lookups.spells, "spells");
    await fillName(lookups.spellTypes, "spell_types", ["long_name", "short_name"]);
    await fillName(lookups.maps, "maps");
    await fillName(lookups.subareas, "subareas");
    await fillName(lookups.areas, "areas");
    await fillName(lookups.superAreas, "super_areas");
    await fillName(lookups.worldMaps, "world_maps");
    await fillName(lookups.dungeons, "dungeons");
    await fillName(lookups.quests, "quests");
    await fillName(lookups.questCategories, "quest_categories");
    await fillName(lookups.achievements, "achievements");
    await fillName(lookups.monsterRaces, "monster_races");
    await fillName(lookups.monsterSuperRaces, "monster_super_races");
    await fillName(lookups.characteristics, "characteristics");

    await forEach("item_types", (record) => {
        const id = asNumber(record.id);
        if (id === null) return;
        if (!overwrite && lookups.itemTypes.has(id)) return;
        const name = asString(record.name);
        if (!name) return;
        lookups.itemTypes.set(id, { name, superTypeId: asNumber(record.super_type_id) });
    });
    await forEach("item_super_types", (record) => {
        const id = asNumber(record.id);
        const positions = record.possible_positions;
        if (id !== null && Array.isArray(positions) && positions.length > 0) {
            lookups.equipmentSuperTypes.add(id);
        }
    });
    await forEach("effects", (record) => {
        const id = asNumber(record.id);
        if (id === null) return;
        if (!overwrite && lookups.effects.has(id)) return;
        lookups.effects.set(id, {
            id,
            description: asString(record.description) ?? "",
            characteristic: asNumber(record.characteristic),
            isInPercent: asNumber(record.is_in_percent) === 1,
            operator: asString(record.characteristic_operator),
        });
    });
}

function compareKeys(a: unknown, b: unknown): number {
    const aIsNumber = typeof a === "number";
    const bIsNumber = typeof b === "number";
    if (aIsNumber && bIsNumber) return (a as number) - (b as number);
    if (aIsNumber) return -1;
    if (bIsNumber) return 1;
    const sa = String(a ?? "");
    const sb = String(b ?? "");
    return sa < sb ? -1 : sa > sb ? 1 : 0;
}

interface CardAccumulator {
    /** Clé `dataset:catégorie` — un dataset partagé (items → équipements/ressources) ne
     *  doit pas affamer une catégorie avec le quota d'une autre. */
    keptByDataset: Map<string, number>;
    keptByCategory: Map<ChangelogCategoryId, number>;
    cardsByCategory: Map<ChangelogCategoryId, ChangelogCard[]>;
    allCards: ChangelogCard[];
    totalByCategory: Map<ChangelogCategoryId, number>;
    overflowByCategory: Map<ChangelogCategoryId, number>;
}

function createAccumulator(): CardAccumulator {
    return {
        keptByDataset: new Map(),
        keptByCategory: new Map(),
        cardsByCategory: new Map(),
        allCards: [],
        totalByCategory: new Map(),
        overflowByCategory: new Map(),
    };
}

function pushCard(
    acc: CardAccumulator,
    dataset: GameDataClientDatasetName,
    card: ChangelogCard,
    weight = 1,
): void {
    const category = card.category;
    acc.totalByCategory.set(category, (acc.totalByCategory.get(category) ?? 0) + weight);
    const datasetKey = `${dataset}:${category}`;
    const keptDataset = acc.keptByDataset.get(datasetKey) ?? 0;
    const keptCategory = acc.keptByCategory.get(category) ?? 0;
    if (keptDataset >= CHANGELOG_MAX_CARDS_PER_DATASET || keptCategory >= CHANGELOG_MAX_CARDS_PER_CATEGORY) {
        acc.overflowByCategory.set(category, (acc.overflowByCategory.get(category) ?? 0) + weight);
        return;
    }
    acc.keptByDataset.set(datasetKey, keptDataset + 1);
    acc.keptByCategory.set(category, keptCategory + 1);
    acc.allCards.push(card);
    const list = acc.cardsByCategory.get(category) ?? [];
    list.push(card);
    acc.cardsByCategory.set(category, list);
}

async function mergeDatasetCards(opts: {
    dataset: GameDataClientDatasetName;
    key: string;
    newSnapshot: SnapshotRef;
    oldSnapshot: SnapshotRef;
    lookups: ChangelogLookups;
    baseUrl: string;
    acc: CardAccumulator;
}): Promise<void> {
    const { dataset, key, newSnapshot, oldSnapshot, lookups, baseUrl, acc } = opts;
    const newPath = clientSnapshotDatasetPath(newSnapshot.clientVersion, newSnapshot.snapshotSha256, dataset);
    const oldPath = clientSnapshotDatasetPath(oldSnapshot.clientVersion, oldSnapshot.snapshotSha256, dataset);
    const [hasNew, hasOld] = await Promise.all([
        clientSnapshotFileExists(newPath),
        clientSnapshotFileExists(oldPath),
    ]);
    if (!hasNew && !hasOld) return;

    // Suppressions massives : tamponnées par catégorie puis regroupées en une carte
    // (« 755 retraits — Succès ») au lieu d'une rafale de cartes « Retiré » identiques.
    const removedBuffer = new Map<ChangelogCategoryId, ChangelogCard[]>();
    const flushRemoved = (): void => {
        for (const [category, removedCards] of removedBuffer) {
            if (removedCards.length > CHANGELOG_REMOVED_GROUP_THRESHOLD) {
                pushCard(acc, dataset, buildRemovedGroupCard(dataset, category, removedCards), removedCards.length);
            } else {
                for (const card of removedCards) pushCard(acc, dataset, card);
            }
        }
        removedBuffer.clear();
    };
    const emit = (changeType: "NEW" | "MODIFIED" | "REMOVED", newRecord: JsonRecord | null, oldRecord: JsonRecord | null): void => {
        const record = newRecord ?? oldRecord;
        if (!record) return;
        const keyValue = record[key];
        if (keyValue === undefined || keyValue === null) return;
        const card = buildChangelogCard({
            dataset,
            key: String(keyValue),
            changeType,
            before: changeType === "NEW" ? null : oldRecord,
            after: changeType === "REMOVED" ? null : newRecord,
            lookups,
            baseUrl,
        });
        if (!card) return;
        if (changeType === "REMOVED") {
            const list = removedBuffer.get(card.category) ?? [];
            list.push(card);
            removedBuffer.set(card.category, list);
            return;
        }
        pushCard(acc, dataset, card);
    };

    if (!hasOld) {
        for await (const record of streamNdjsonRecords(newPath)) emit("NEW", record, null);
        return;
    }
    if (!hasNew) {
        for await (const record of streamNdjsonRecords(oldPath)) emit("REMOVED", null, record);
        flushRemoved();
        return;
    }

    const newIter = streamNdjsonRecords(newPath);
    const oldIter = streamNdjsonRecords(oldPath);
    let nextNew = await newIter.next();
    let nextOld = await oldIter.next();
    let guard = 0;
    while (!nextNew.done || !nextOld.done) {
        guard += 1;
        if (guard > 2_000_000) {
            logger.warn("[GameDataChangelog] fusion interrompue (garde)", { dataset });
            break;
        }
        if (nextNew.done) {
            emit("REMOVED", null, nextOld.value);
            nextOld = await oldIter.next();
            continue;
        }
        if (nextOld.done) {
            emit("NEW", nextNew.value, null);
            nextNew = await newIter.next();
            continue;
        }
        const newRecord = nextNew.value;
        const oldRecord = nextOld.value;
        const cmp = compareKeys(newRecord[key], oldRecord[key]);
        if (cmp === 0) {
            if (JSON.stringify(newRecord) !== JSON.stringify(oldRecord)) emit("MODIFIED", newRecord, oldRecord);
            nextNew = await newIter.next();
            nextOld = await oldIter.next();
        } else if (cmp < 0) {
            emit("NEW", newRecord, null);
            nextNew = await newIter.next();
        } else {
            emit("REMOVED", null, oldRecord);
            nextOld = await oldIter.next();
        }
    }
    flushRemoved();
}

export function pickDefaultChangelogCategory(edition: GameDataChangelogEdition): ChangelogCategoryId {
    const specific = edition.categories.find(
        (category) =>
            category.id !== "all" &&
            category.count > 0 &&
            (edition.pages[category.id]?.length ?? 0) > 0,
    );
    if (specific) return specific.id;
    if (edition.pages.all && edition.pages.all.length > 0) return "all";
    return edition.categories[0]?.id ?? "all";
}

/** Construit (ou relit) l'édition pré-rendue d'un snapshot COMPLETE avec changements.
 *  Renvoie `null` si aucun changement **affichable** ne reste après filtrage du bruit. */
export async function buildClientSnapshotChangelogEdition(
    snapshotId: string,
    opts: { force?: boolean } = {},
): Promise<GameDataChangelogEdition | null> {
    const snapshot = await db.gameDataSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snapshot) throw new Error("Snapshot introuvable");
    if (snapshot.status !== "COMPLETE") throw new Error("Snapshot non clôturé");
    if (!snapshot.hasChanges) throw new Error("Aucun changement à publier");

    const existing = await readChangelogEdition(snapshotId);
    if (existing?.status === "PUBLISHED" && !opts.force) return existing;

    const manifest = clientSnapshotTransportManifestSchema.parse(snapshot.manifest);
    const fromSha = manifest.diff?.from?.snapshot_sha256 ?? null;
    const fromVersion = manifest.diff?.from?.version ?? null;
    if (!fromSha || !fromVersion) throw new Error("Snapshot sans version précédente");
    const previous = await db.gameDataSnapshot.findUnique({ where: { snapshotSha256: fromSha } });
    if (!previous || previous.status !== "COMPLETE") {
        throw new Error("Snapshot précédent introuvable (rétention)");
    }

    const lookups = emptyChangelogLookups();
    await applyLookups(lookups, snapshot, true);
    await applyLookups(lookups, previous, false);

    const baseUrl = resolveChangelogBaseUrl();
    const datasetKeys = new Map<string, string>();
    for (const meta of manifest.datasets) datasetKeys.set(meta.name, meta.key);
    const changedDatasets = new Set(
        Object.entries(manifest.diff?.datasets ?? {})
            .filter(([, summary]) => summary.added + summary.removed + summary.modified > 0)
            .map(([name]) => name),
    );
    const orderedDatasets = [
        ...DATASET_ORDER.filter((name) => changedDatasets.has(name)),
        ...Array.from(changedDatasets).filter((name) => !DATASET_ORDER.includes(name as GameDataClientDatasetName)),
    ];

    const acc = createAccumulator();
    for (const dataset of orderedDatasets) {
        const key = datasetKeys.get(dataset);
        if (!key) continue;
        await mergeDatasetCards({
            dataset: dataset as GameDataClientDatasetName,
            key,
            newSnapshot: { clientVersion: snapshot.clientVersion, snapshotSha256: snapshot.snapshotSha256 },
            oldSnapshot: { clientVersion: previous.clientVersion, snapshotSha256: previous.snapshotSha256 },
            lookups,
            baseUrl,
            acc,
        });
    }

    // Somme des poids réels (une carte regroupée « 15 retraits » pèse 15 changements).
    const totalAll = Array.from(acc.totalByCategory.values()).reduce((sum, value) => sum + value, 0);
    if (totalAll === 0) {
        logger.info("[GameDataChangelog] aucun changement affichable après filtrage du bruit", {
            snapshotId,
            clientVersion: snapshot.clientVersion,
        });
        return null;
    }
    const categories: { id: ChangelogCategoryId; count: number }[] = [{ id: "all", count: totalAll }];
    for (const id of CHANGELOG_CATEGORY_IDS) {
        if (id === "all") continue;
        const count = acc.totalByCategory.get(id) ?? 0;
        if (count > 0) categories.push({ id, count });
    }

    const dateIso = snapshot.completedAt ? snapshot.completedAt.toISOString() : new Date().toISOString();
    const pages: Partial<Record<ChangelogCategoryId, ChangelogMessagePayload[]>> = {};
    const totalOverflow = Array.from(acc.overflowByCategory.values()).reduce((sum, value) => sum + value, 0);
    for (const category of categories) {
        if (category.count === 0) continue;
        const categoryCards = category.id === "all" ? acc.allCards : acc.cardsByCategory.get(category.id) ?? [];
        const pageGroups = paginateChangelogCards(categoryCards);
        const overflowCount =
            category.id === "all" ? totalOverflow : acc.overflowByCategory.get(category.id) ?? 0;
        const payloads = pageGroups.map((group, pageIndex) =>
            buildChangelogMessagePayload(
                {
                    snapshotId,
                    fromVersion,
                    toVersion: snapshot.clientVersion,
                    dateIso,
                    baseUrl,
                    category: category.id,
                    categories,
                    pageIndex,
                    pageCount: pageGroups.length,
                    totalCount: category.count,
                    overflowCount,
                },
                group,
            ),
        );
        for (const payload of payloads) {
            const validation = validateChangelogPayload(payload);
            if (!validation.ok) {
                throw new Error(`Payload changelog invalide : ${validation.errors.slice(0, 3).join(" ; ")}`);
            }
        }
        pages[category.id] = payloads;
    }

    const overflowByCategory: Partial<Record<ChangelogCategoryId, number>> = {};
    for (const [category, count] of acc.overflowByCategory) overflowByCategory[category] = count;

    const edition: GameDataChangelogEdition = {
        schema: 1,
        snapshotId,
        clientVersion: snapshot.clientVersion,
        fromVersion,
        snapshotSha256: snapshot.snapshotSha256,
        generatedAt: new Date().toISOString(),
        status: "DRAFT",
        // Rafraîchissement d'un message déjà publié : on conserve channelId/messageId pour
        // patcher le message existant au lieu d'en reposter un.
        channelId: opts.force && existing ? existing.channelId : null,
        messageId: opts.force && existing ? existing.messageId : null,
        publishedAt: opts.force && existing ? existing.publishedAt : null,
        lastError: null,
        totalCount: totalAll,
        overflowByCategory,
        categories,
        pages,
        branchMismatch: Boolean(
            previous.environment && snapshot.environment && previous.environment !== snapshot.environment,
        ),
    };
    await writeChangelogEdition(edition);
    logger.info("[GameDataChangelog] édition construite", {
        snapshotId,
        clientVersion: snapshot.clientVersion,
        totalCount: totalAll,
        categories: categories.map((category) => `${category.id}:${category.count}`).join(","),
    });
    return edition;
}

export type ChangelogEnsureResult = {
    status: "published" | "already-published" | "draft" | "skipped";
    edition: GameDataChangelogEdition | null;
    messageId: string | null;
    reason?: "no-changes" | "no-visible-changes" | "anomaly" | "no-channel" | "locked" | "branch-mismatch";
};

function boundedError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return message.slice(0, 300);
}

/**
 * Construit l'édition si besoin puis publie (auto : bloquée si anomalie ou salon absent ;
 * manuelle : salon obligatoire, anomalie autorisée car action humaine explicite).
 *
 * Verrou fichier par snapshot (`acquireChangelogPublishLock`) : le worker (auto) et le bouton
 * God (manuel) ne peuvent pas poster deux messages en parallèle. Si le verrou est pris :
 *   · auto → `skipped` (`locked`) sans bruit ;
 *   · manuel → erreur explicite « publication déjà en cours ».
 *
 * `buildClientSnapshotChangelogEdition` peut renvoyer `null` (changements uniquement « bruit »
 * après filtrage) : auto → `skipped` (`no-visible-changes`), manuel → erreur claire.
 */
export async function ensurePublishedClientChangelog(
    snapshotId: string,
    opts: { auto: boolean; refresh?: boolean; allowBranchMismatch?: boolean },
): Promise<ChangelogEnsureResult> {
    const refresh = opts.refresh === true && !opts.auto;
    const snapshot = await db.gameDataSnapshot.findUnique({
        where: { id: snapshotId },
        select: { id: true, status: true, hasChanges: true, anomaly: true, clientVersion: true },
    });
    if (!snapshot) throw new Error("Snapshot introuvable");
    if (snapshot.status !== "COMPLETE") throw new Error("Snapshot non clôturé");
    if (!snapshot.hasChanges) {
        return { status: "skipped", edition: null, messageId: null, reason: "no-changes" };
    }

    const existingBeforeLock = await readChangelogEdition(snapshotId);
    if (existingBeforeLock?.status === "PUBLISHED" && !refresh) {
        return { status: "already-published", edition: existingBeforeLock, messageId: existingBeforeLock.messageId };
    }

    const release = await acquireChangelogPublishLock(snapshotId);
    if (!release) {
        if (opts.auto) {
            return { status: "skipped", edition: existingBeforeLock, messageId: null, reason: "locked" };
        }
        throw new Error("Publication du changelog déjà en cours — réessaie dans un instant.");
    }

    try {
        // Relecture sous verrou : un autre processus a pu publier juste avant.
        const existing = await readChangelogEdition(snapshotId);
        if (existing?.status === "PUBLISHED" && !refresh) {
            return { status: "already-published", edition: existing, messageId: existing.messageId };
        }

        const channelId = getConfiguredChangelogChannelId();
        const ensureDraft = async (): Promise<GameDataChangelogEdition | null> =>
            refresh || !existing
                ? await buildClientSnapshotChangelogEdition(snapshotId, { force: refresh })
                : existing;

        if (opts.auto && snapshot.anomaly) {
            const edition = await ensureDraft();
            if (!edition) {
                return { status: "skipped", edition: null, messageId: null, reason: "no-visible-changes" };
            }
            return { status: "draft", edition, messageId: null, reason: "anomaly" };
        }
        if (opts.auto && !channelId) {
            const edition = await ensureDraft();
            if (!edition) {
                return { status: "skipped", edition: null, messageId: null, reason: "no-visible-changes" };
            }
            return { status: "draft", edition, messageId: null, reason: "no-channel" };
        }
        if (!channelId) {
            throw new Error(`Salon changelog non configuré (${GAME_DATA_CHANGELOG_CHANNEL_ENV})`);
        }

        const edition = await ensureDraft();
        if (!edition) {
            if (opts.auto) {
                return { status: "skipped", edition: null, messageId: null, reason: "no-visible-changes" };
            }
            throw new Error("Aucun changement affichable à publier (seuls des champs techniques ont changé).");
        }
        // Diff entre deux branches du client (stable ↔ bêta) : jamais publié automatiquement
        // (les deux branches n'ont pas le même contenu → faux « retirés » massifs) ; le clic
        // manuel God exige une confirmation explicite (`allowBranchMismatch`).
        if (edition.branchMismatch === true) {
            if (opts.auto) {
                return { status: "draft", edition, messageId: null, reason: "branch-mismatch" };
            }
            if (opts.allowBranchMismatch !== true) {
                throw new Error(
                    "Changement de branche du client (stable ↔ bêta) : confirme la publication manuelle.",
                );
            }
        }
        const defaultCategory = pickDefaultChangelogCategory(edition);
        const payload = edition.pages[defaultCategory]?.[0];
        if (!payload) throw new Error("Pages du changelog absentes");

        try {
            let messageId = edition.messageId;
            if (messageId && edition.channelId !== channelId) messageId = null;
            if (messageId) {
                const outcome = await patchChannelMessageOutcome(
                    channelId,
                    messageId,
                    payload as unknown as Record<string, unknown>,
                );
                if (!outcome.ok) {
                    if (!outcome.notFound) {
                        // Échec transitoire (5xx/réseau/403) : NE PAS reposter (doublon) —
                        // statut FAILED, le retry re-patchera le même message.
                        throw new Error(
                            `Édition du message Discord impossible${outcome.status ? ` (HTTP ${outcome.status})` : ""}`,
                        );
                    }
                    // 404 = message supprimé manuellement → nouveau message autorisé.
                    const posted = await postChannelMessage(channelId, payload as unknown as Record<string, unknown>);
                    if (!posted) throw new Error("Discord n'a pas renvoyé d'identifiant de message");
                    messageId = posted;
                }
            } else {
                const posted = await postChannelMessage(channelId, payload as unknown as Record<string, unknown>);
                if (!posted) throw new Error("Discord n'a pas renvoyé d'identifiant de message");
                messageId = posted;
            }
            edition.channelId = channelId;
            edition.messageId = messageId;
            edition.status = "PUBLISHED";
            edition.publishedAt = new Date().toISOString();
            edition.lastError = null;
            await writeChangelogEdition(edition);
            logger.info("[GameDataChangelog] édition publiée", {
                snapshotId,
                clientVersion: snapshot.clientVersion,
                category: defaultCategory,
            });
            return { status: "published", edition, messageId };
        } catch (error) {
            edition.status = "FAILED";
            edition.lastError = boundedError(error);
            await writeChangelogEdition(edition).catch(() => undefined);
            throw error;
        }
    } finally {
        await release();
    }
}
