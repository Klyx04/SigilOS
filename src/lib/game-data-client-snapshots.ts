/**
 * Snapshots du client Dofus (outil privé `client-siphon`, Lot 2) — contrat **pur**
 * partagé entre les routes d'ingestion, le worker et God.
 *
 * Une seule source de vérité pour :
 *   · la liste des datasets extraits du client (+ compléments) et leurs libellés FR ;
 *   · les bornes de transport (manifeste, fichiers gzip, changements) ;
 *   · les schémas Zod du manifeste et des lignes de `changes.ndjson` ;
 *   · la rétention (2 dernières versions complètes, brouillons expirés) ;
 *   · les chemins de stockage bornés (`private_uploads/game-data/snapshots/...`).
 *
 * Aucun import serveur (Prisma, fs, logger) ici : testable et importable partout.
 */

import { z } from "zod";

export const GAME_DATA_CLIENT_DATASET_NAMES = [
    "item_super_types",
    "item_types",
    "effects",
    "characteristics",
    "items",
    "item_sets",
    "recipes",
    "monster_super_races",
    "monster_races",
    "monsters",
    "spell_types",
    "breeds",
    "spells",
    "spell_variants",
    "spell_levels",
    "spell_states",
    "world_maps",
    "super_areas",
    "areas",
    "subareas",
    "maps",
    "dungeons",
    "dungeon_maps",
    "quest_categories",
    "quest_objective_types",
    "quests",
    "quest_steps",
    "quest_objectives",
    "achievement_categories",
    "achievement_objectives",
    "achievements",
    "achievement_rewards",
    "quest_step_rewards",
    "jobs",
    "skills",
    "npcs",
    "challenges",
    "npc_shops",
] as const;

export type GameDataClientDatasetName = (typeof GAME_DATA_CLIENT_DATASET_NAMES)[number];

/** Libellés FR (God, modale Journal). */
export const GAME_DATA_CLIENT_DATASET_LABEL: Record<GameDataClientDatasetName, string> = {
    item_super_types: "Super-types d'objets",
    item_types: "Types d'objets",
    effects: "Effets",
    characteristics: "Caractéristiques",
    items: "Objets & ressources",
    item_sets: "Panoplies",
    recipes: "Recettes",
    monster_super_races: "Super-races de monstres",
    monster_races: "Races de monstres",
    monsters: "Monstres",
    spell_types: "Types de sorts",
    breeds: "Classes",
    spells: "Sorts",
    spell_variants: "Variantes de sorts",
    spell_levels: "Niveaux de sorts",
    spell_states: "États de sorts",
    world_maps: "Mondes",
    super_areas: "Super-zones",
    areas: "Zones",
    subareas: "Sous-zones",
    maps: "Cartes",
    dungeons: "Donjons",
    dungeon_maps: "Salles de donjon",
    quest_categories: "Catégories de quêtes",
    quest_objective_types: "Types d'objectifs",
    quests: "Quêtes",
    quest_steps: "Étapes de quêtes",
    quest_objectives: "Objectifs de quêtes",
    achievement_categories: "Catégories de succès",
    achievement_objectives: "Objectifs de succès",
    achievements: "Succès",
    achievement_rewards: "Récompenses de succès",
    quest_step_rewards: "Récompenses d'étapes de quêtes",
    jobs: "Métiers",
    skills: "Compétences des métiers",
    npcs: "PNJ",
    challenges: "Challenges",
    npc_shops: "Échanges PNJ (complément)",
};

const CLIENT_DATASET_SET = new Set<string>(GAME_DATA_CLIENT_DATASET_NAMES);

export function isGameDataClientDatasetName(value: unknown): value is GameDataClientDatasetName {
    return typeof value === "string" && CLIENT_DATASET_SET.has(value);
}

/** Bornes de transport (miroir des constantes de l'outil privé + marges serveur). */
export const GAME_DATA_SNAPSHOT_RETENTION_COUNT = 2;
export const GAME_DATA_SNAPSHOT_DRAFT_MAX_AGE_HOURS = 24 * 7;
export const GAME_DATA_SNAPSHOT_MAX_DATASETS = 40;
export const GAME_DATA_SNAPSHOT_MAX_MANIFEST_BYTES = 256 * 1024;
export const GAME_DATA_SNAPSHOT_MAX_DATASET_GZIP_BYTES = 4 * 1024 * 1024;
export const GAME_DATA_SNAPSHOT_MAX_CHANGES_GZIP_BYTES = 4 * 1024 * 1024;
export const GAME_DATA_SNAPSHOT_MAX_NDJSON_BYTES = 128 * 1024 * 1024;
export const GAME_DATA_SNAPSHOT_MAX_CHANGES_NDJSON_BYTES = 16 * 1024 * 1024;
export const GAME_DATA_SNAPSHOT_MAX_COUNT = 2_000_000;
export const GAME_DATA_SNAPSHOT_MAX_CHANGE_ENTRIES = 20_000;
export const GAME_DATA_SNAPSHOT_MAX_ANOMALIES = 40;
export const GAME_DATA_SNAPSHOT_MAX_LINE_BYTES = 8 * 1024;

export const GAME_DATA_SNAPSHOT_STATUSES = ["RECEIVING", "COMPLETE"] as const;
export type GameDataSnapshotStatus = (typeof GAME_DATA_SNAPSHOT_STATUSES)[number];

export const GAME_DATA_SNAPSHOT_DATASETS_SUBDIR = "datasets";
export const GAME_DATA_SNAPSHOT_CHANGES_FILENAME = "changes.ndjson.gz";
export const GAME_DATA_SNAPSHOT_MANIFEST_FILENAME = "transport-manifest.json";

const VERSION_RE = /^\d+(?:\.\d+){1,3}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const KEY_RE = /^[a-z][a-z0-9_]{0,40}$/;

export function isSafeClientVersion(value: unknown): value is string {
    return typeof value === "string" && value.length <= 40 && VERSION_RE.test(value);
}

export function isSha256Hex(value: unknown): value is string {
    return typeof value === "string" && SHA256_RE.test(value);
}

export const sha256Schema = z.string().regex(SHA256_RE, "sha256 hex 64 attendu");
export const clientVersionSchema = z
    .string()
    .max(40)
    .refine((value) => VERSION_RE.test(value), "version client invalide");

const boundedText = (max: number) => z.string().max(max);
const nullableText = (max: number) => z.string().max(max).nullable().optional();

export const clientSnapshotClientSchema = z.object({
    version: clientVersionSchema,
    build_date: nullableText(64),
    config_url: nullableText(300),
    environment: nullableText(40),
    unity_version: nullableText(40),
});

export const clientSnapshotDiffSummarySchema = z.object({
    old_count: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    new_count: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    added: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    removed: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    modified: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    schema_changed: z.boolean().optional(),
});

export type ClientSnapshotDiffSummary = z.infer<typeof clientSnapshotDiffSummarySchema>;

const datasetDiffMapSchema = z
    .record(z.string().max(60), clientSnapshotDiffSummarySchema)
    .refine(
        (value) =>
            Object.keys(value).length <= GAME_DATA_SNAPSHOT_MAX_DATASETS &&
            Object.keys(value).every((key) => isGameDataClientDatasetName(key)),
        "datasets de diff inconnus",
    );

export const clientSnapshotAnomalySchema = z.object({
    dataset: z.string().max(60),
    reason: boundedText(240),
});

export const clientSnapshotDiffSchema = z.object({
    from: z
        .object({
            version: clientVersionSchema,
            snapshot_sha256: sha256Schema.nullable(),
            generated_at: nullableText(64),
        })
        .nullable(),
    to: z.object({
        version: clientVersionSchema,
        snapshot_sha256: sha256Schema.nullable(),
        generated_at: nullableText(64),
    }),
    anomaly: z.boolean(),
    anomalies: z.array(clientSnapshotAnomalySchema).max(GAME_DATA_SNAPSHOT_MAX_ANOMALIES),
    datasets: datasetDiffMapSchema,
});

export type ClientSnapshotDiff = z.infer<typeof clientSnapshotDiffSchema>;

export const clientSnapshotDatasetMetaSchema = z.object({
    name: z.enum(GAME_DATA_CLIENT_DATASET_NAMES),
    key: z.string().regex(KEY_RE, "clé de dataset invalide"),
    schema_version: z.number().int().min(1).max(20),
    count: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    sha256: sha256Schema,
    source_root: nullableText(100),
    source_sha256: sha256Schema.nullable().optional(),
    content_sha256: sha256Schema,
    gzip_sha256: sha256Schema,
    gzip_bytes: z.number().int().min(1).max(GAME_DATA_SNAPSHOT_MAX_DATASET_GZIP_BYTES),
    ndjson_bytes: z.number().int().min(1).max(GAME_DATA_SNAPSHOT_MAX_NDJSON_BYTES),
});

export type ClientSnapshotDatasetMeta = z.infer<typeof clientSnapshotDatasetMetaSchema>;

export const clientSnapshotChangesDatasetMetaSchema = z.object({
    count: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    total: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    truncated: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    added: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    removed: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
    modified: z.number().int().min(0).max(GAME_DATA_SNAPSHOT_MAX_COUNT),
});

export const clientSnapshotChangesMetaSchema = z.object({
    content_sha256: sha256Schema,
    gzip_sha256: sha256Schema,
    gzip_bytes: z.number().int().min(1).max(GAME_DATA_SNAPSHOT_MAX_CHANGES_GZIP_BYTES),
    ndjson_bytes: z.number().int().min(1).max(GAME_DATA_SNAPSHOT_MAX_CHANGES_NDJSON_BYTES),
    count: z.number().int().min(1).max(GAME_DATA_SNAPSHOT_MAX_CHANGE_ENTRIES),
    datasets: z
        .record(z.string().max(60), clientSnapshotChangesDatasetMetaSchema)
        .refine(
            (value) =>
                Object.keys(value).length <= GAME_DATA_SNAPSHOT_MAX_DATASETS &&
                Object.keys(value).every((key) => isGameDataClientDatasetName(key)),
            "datasets de changements inconnus",
        ),
});

export type ClientSnapshotChangesMeta = z.infer<typeof clientSnapshotChangesMetaSchema>;

export const clientSnapshotTransportManifestSchema = z
    .object({
        transport_schema: z.literal(1),
        created_at: boundedText(64),
        tool: z.object({
            name: boundedText(60),
            version: boundedText(20),
        }),
        client: clientSnapshotClientSchema,
        snapshot_schema: z.number().int().min(1).max(20),
        snapshot_sha256: sha256Schema,
        generated_at: nullableText(64),
        datasets: z
            .array(clientSnapshotDatasetMetaSchema)
            .min(1)
            .max(GAME_DATA_SNAPSHOT_MAX_DATASETS),
        diff: clientSnapshotDiffSchema.nullable().optional(),
        changes: clientSnapshotChangesMetaSchema.nullable().optional(),
    })
    .superRefine((manifest, ctx) => {
        const names = manifest.datasets.map((dataset) => dataset.name);
        if (new Set(names).size !== names.length) {
            ctx.addIssue({ code: "custom", message: "dataset dupliqué dans le manifeste", path: ["datasets"] });
            return;
        }
        const hasDiffChanges = clientSnapshotDiffHasChanges(manifest.diff ?? null);
        if (hasDiffChanges) {
            if (!manifest.changes) {
                ctx.addIssue({
                    code: "custom",
                    message: "diff non vide sans journal de changements",
                    path: ["changes"],
                });
                return;
            }
            const unknown = Object.keys(manifest.changes.datasets).filter((key) => !names.includes(key as never));
            if (unknown.length > 0) {
                ctx.addIssue({
                    code: "custom",
                    message: `changements pour des datasets absents du manifeste : ${unknown.join(", ")}`,
                    path: ["changes"],
                });
            }
        }
    });

export type ClientSnapshotTransportManifest = z.infer<typeof clientSnapshotTransportManifestSchema>;

/** Ligne de `changes.ndjson` (validée une par une en flux par le worker). */
export const clientSnapshotChangeEntrySchema = z.object({
    dataset: z.enum(GAME_DATA_CLIENT_DATASET_NAMES),
    entityType: z.string().max(40),
    entityId: z.string().max(80),
    entityName: z.string().max(160).nullable().optional(),
    changeType: z.enum(["NEW", "MODIFIED", "REMOVED"]),
    fields: z
        .record(
            z.string().max(80),
            z.object({
                before: z.unknown(),
                after: z.unknown(),
            }),
        )
        .refine((value) => Object.keys(value).length <= 12, "trop de champs")
        .nullable()
        .optional(),
});

export type ClientSnapshotChangeEntry = z.infer<typeof clientSnapshotChangeEntrySchema>;

/** Le diff contient-il au moins un vrai changement (ajout, retrait ou modification) ? */
export function clientSnapshotDiffHasChanges(diff: ClientSnapshotDiff | null | undefined): boolean {
    if (!diff) return false;
    return Object.values(diff.datasets).some(
        (summary) => summary.added > 0 || summary.removed > 0 || summary.modified > 0,
    );
}

/** Compteurs dérivés du manifeste (colonnes dénormalisées de `GameDataSnapshot`). */
export function summarizeClientSnapshotManifest(manifest: ClientSnapshotTransportManifest): {
    datasetCount: number;
    totalRecords: number;
    totalGzipBytes: number;
    hasChanges: boolean;
    anomaly: boolean;
    anomalies: { dataset: string; reason: string }[];
    diffFromVersion: string | null;
} {
    const diff = manifest.diff ?? null;
    return {
        datasetCount: manifest.datasets.length,
        totalRecords: manifest.datasets.reduce((sum, dataset) => sum + dataset.count, 0),
        totalGzipBytes: manifest.datasets.reduce((sum, dataset) => sum + dataset.gzip_bytes, 0),
        hasChanges: clientSnapshotDiffHasChanges(diff),
        anomaly: diff?.anomaly === true,
        anomalies: diff?.anomalies ?? [],
        diffFromVersion: diff?.from?.version ?? null,
    };
}

/** Segments relatifs de stockage d'un snapshot (validés : version + sha256 + dataset allowlist). */
export function clientSnapshotStorageSegments(clientVersion: string, snapshotSha256: string): string[] {
    if (!isSafeClientVersion(clientVersion)) throw new Error("version client invalide");
    if (!isSha256Hex(snapshotSha256)) throw new Error("snapshot_sha256 invalide");
    return ["game-data", "snapshots", clientVersion, snapshotSha256.slice(0, 12)];
}

export function clientSnapshotDatasetFilename(datasetName: string): string {
    if (!isGameDataClientDatasetName(datasetName)) throw new Error("dataset inconnu");
    return `${datasetName}.ndjson.gz`;
}

// ---------------------------------------------------------------------------
// Vues God (sérialisables, types purs — importables par les composants client)
// ---------------------------------------------------------------------------

export interface GameDataClientSnapshotDatasetView {
    name: GameDataClientDatasetName;
    label: string;
    count: number;
    schemaVersion: number;
    recordKey: string;
    gzipBytes: number;
    ndjsonBytes: number;
    receivedAt: string;
}

export interface GameDataClientSnapshotDiffRow {
    name: GameDataClientDatasetName;
    label: string;
    oldCount: number;
    newCount: number;
    added: number;
    removed: number;
    modified: number;
}

export interface GameDataChangelogEditionSummary {
    status: "DRAFT" | "PUBLISHED" | "FAILED";
    publishedAt: string | null;
    lastError: string | null;
    totalCount: number;
    /** Diff entre deux branches du client (ex. stable `release` → bêta `beta`) : auto bloquée. */
    branchMismatch: boolean;
}

export interface GameDataClientSnapshotView {
    id: string;
    clientVersion: string;
    environment: string;
    unityVersion: string | null;
    buildDate: string | null;
    status: string;
    snapshotSha256: string;
    toolVersion: string | null;
    datasetCount: number;
    totalRecords: number;
    totalGzipBytes: number;
    diffFromVersion: string | null;
    hasChanges: boolean;
    anomaly: boolean;
    anomalies: { dataset: string; reason: string }[];
    diffDatasets: GameDataClientSnapshotDiffRow[];
    changesCount: number | null;
    journaledAt: string | null;
    journaledCount: number;
    receivedAt: string;
    completedAt: string | null;
    datasets: GameDataClientSnapshotDatasetView[];
    /** Lot 2 ter — édition changelog Discord pré-rendue (null si aucune). */
    changelog: GameDataChangelogEditionSummary | null;
}

export interface PrunableSnapshotRow {
    id: string;
    status: string;
    snapshotSha256: string;
    clientVersion: string;
    completedAt: Date | null;
    receivedAt: Date;
    createdAt: Date;
}

/**
 * Rétention bornée : garde les `keep` dernières versions COMPLETE (par completedAt/createdAt)
 * et supprime les brouillons RECEIVING plus vieux que `draftMaxAgeHours`.
 * Retourne les lignes à supprimer (la purge disque suit les mêmes shas/versions).
 */
export function selectClientSnapshotsToPrune(
    rows: readonly PrunableSnapshotRow[],
    opts: { keep?: number; draftMaxAgeHours?: number; now?: Date } = {},
): PrunableSnapshotRow[] {
    const keep = opts.keep ?? GAME_DATA_SNAPSHOT_RETENTION_COUNT;
    const draftMaxAgeMs = (opts.draftMaxAgeHours ?? GAME_DATA_SNAPSHOT_DRAFT_MAX_AGE_HOURS) * 3600 * 1000;
    const now = (opts.now ?? new Date()).getTime();
    const prune: PrunableSnapshotRow[] = [];

    const complete = rows
        .filter((row) => row.status === "COMPLETE")
        .sort((a, b) => {
            const ta = (a.completedAt ?? a.createdAt).getTime();
            const tb = (b.completedAt ?? b.createdAt).getTime();
            return tb - ta;
        });
    for (const row of complete.slice(Math.max(0, keep))) prune.push(row);

    for (const row of rows) {
        if (row.status !== "RECEIVING") continue;
        if (now - row.receivedAt.getTime() > draftMaxAgeMs) prune.push(row);
    }
    return prune;
}
