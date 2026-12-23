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

export function isGameDataAuditReport(value: unknown): value is GameDataAuditReport {
    if (!value || typeof value !== "object") return false;
    const report = value as Record<string, unknown>;
    if (report.schema !== 1 || typeof report.generatedAt !== "string") return false;
    if (!report.snapshot || typeof report.snapshot !== "object") return false;
    if (!Array.isArray(report.families)) return false;
    if (!report.summary || typeof report.summary !== "object") return false;
    return true;
}


