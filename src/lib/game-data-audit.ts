/**
 * Lot 2 bis — **audit d'obsolescence en lecture seule** : types partagés God ↔ serveur.
 *
 * Le rapport compare la base du site (tables `GameItem`, `GameItemSet`, `GameQuest`,
 * `Monster`, `Dungeon`…) au snapshot du client Dofus (stable de préférence). Il ne fait
 * **aucune écriture** : il inventorie, compte et échantillonne les écarts par famille
 * (manquants dans la base, orphelins en base, divergents sur les champs comparables).
 */

export const GAME_DATA_AUDIT_SAMPLE_LIMIT = 15;

export interface GameDataAuditSample {
    id: string;
    name?: string;
    detail?: string;
}

export interface GameDataAuditExtraMetric {
    label: string;
    value: string;
}

export interface GameDataAuditFamily {
    /** Dataset du snapshot client (ex. `items`). */
    dataset: string;
    label: string;
    /** Table(s) de la base comparée(s). */
    table: string;
    note?: string;
    snapshotCount: number;
    databaseCount: number;
    /** Hash canonique du dataset dans le snapshot de référence (manifeste). */
    snapshotHash?: string | null;
    snapshotFreshness: string | null;
    databaseFreshness: string | null;
    missingInDb: number;
    missingSample: GameDataAuditSample[];
    orphanInDb: number;
    orphanSample: GameDataAuditSample[];
    divergent: number;
    divergentSample: GameDataAuditSample[];
    metrics?: GameDataAuditExtraMetric[];
}

export interface GameDataAuditReport {
    schema: 1;
    generatedAt: string;
    snapshot: {
        id: string;
        clientVersion: string;
        environment: string;
        snapshotSha256: string;
        completedAt: string | null;
    };
    families: GameDataAuditFamily[];
    summary: {
        missingInDb: number;
        orphanInDb: number;
        divergent: number;
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isNullableString(value: unknown): value is string | null {
    return value === null || typeof value === "string";
}

function isAuditSample(value: unknown): value is GameDataAuditSample {
    if (!isRecord(value)) return false;
    if (typeof value.id !== "string") return false;
    if (value.name !== undefined && typeof value.name !== "string") return false;
    if (value.detail !== undefined && typeof value.detail !== "string") return false;
    return true;
}

function isAuditSampleList(value: unknown): value is GameDataAuditSample[] {
    return Array.isArray(value) && value.length <= GAME_DATA_AUDIT_SAMPLE_LIMIT * 4 && value.every(isAuditSample);
}

function isAuditMetric(value: unknown): boolean {
    return isRecord(value) && typeof value.label === "string" && typeof value.value === "string";
}

function isAuditFamily(value: unknown): value is GameDataAuditFamily {
    if (!isRecord(value)) return false;
    if (typeof value.dataset !== "string" || typeof value.label !== "string" || typeof value.table !== "string") {
        return false;
    }
    if (value.note !== undefined && typeof value.note !== "string") return false;
    if (!isNonNegativeInt(value.snapshotCount) || !isNonNegativeInt(value.databaseCount)) return false;
    if (value.snapshotHash !== undefined && !isNullableString(value.snapshotHash)) return false;
    if (!isNullableString(value.snapshotFreshness) || !isNullableString(value.databaseFreshness)) return false;
    if (!isNonNegativeInt(value.missingInDb) || !isNonNegativeInt(value.orphanInDb) || !isNonNegativeInt(value.divergent)) {
        return false;
    }
    if (
        !isAuditSampleList(value.missingSample) ||
        !isAuditSampleList(value.orphanSample) ||
        !isAuditSampleList(value.divergentSample)
    ) {
        return false;
    }
    if (value.metrics !== undefined && (!Array.isArray(value.metrics) || !value.metrics.every(isAuditMetric))) {
        return false;
    }
    return true;
}

export function isGameDataAuditReport(value: unknown): value is GameDataAuditReport {
    if (!isRecord(value)) return false;
    if (value.schema !== 1 || typeof value.generatedAt !== "string") return false;
    const snapshot = value.snapshot;
    if (!isRecord(snapshot)) return false;
    if (
        typeof snapshot.id !== "string" ||
        typeof snapshot.clientVersion !== "string" ||
        typeof snapshot.environment !== "string" ||
        typeof snapshot.snapshotSha256 !== "string" ||
        !isNullableString(snapshot.completedAt)
    ) {
        return false;
    }
    if (!Array.isArray(value.families) || !value.families.every(isAuditFamily)) return false;
    const summary = value.summary;
    if (!isRecord(summary)) return false;
    if (
        !isNonNegativeInt(summary.missingInDb) ||
        !isNonNegativeInt(summary.orphanInDb) ||
        !isNonNegativeInt(summary.divergent)
    ) {
        return false;
    }
    return true;
}
