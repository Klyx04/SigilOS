/**
 * Persistance disque de l'édition changelog Discord (Lot 2 ter, sans migration).
 *
 * Une édition par snapshot COMPLETE avec changements :
 * `private_uploads/game-data/changelogs/<snapshotId>.json`
 * — catégories, pages **pré-rendues** (payloads Discord Components V2), statut de publication
 * et `messageId` pour l'édition en place via les interactions `gd:`.
 *
 * Module léger (fs uniquement, pas de Prisma/Discord) : importable par la vue God et le
 * serveur d'ingestion sans charger la chaîne Discord.
 */

import { readFile } from "fs/promises";
import type {
    ChangelogCategoryId,
    ChangelogMessagePayload,
} from "@/lib/game-data-changelog-discord";
import {
    clientChangelogEditionPath,
    clientSnapshotFileExists,
    writeClientSnapshotFileAtomic,
} from "@/server/game-data-snapshot-storage";
import type { GameDataChangelogEditionSummary } from "@/lib/game-data-client-snapshots";

export type ChangelogEditionStatus = "DRAFT" | "PUBLISHED" | "FAILED";

export interface GameDataChangelogEdition {
    schema: 1;
    snapshotId: string;
    clientVersion: string;
    fromVersion: string;
    snapshotSha256: string;
    generatedAt: string;
    status: ChangelogEditionStatus;
    channelId: string | null;
    messageId: string | null;
    publishedAt: string | null;
    lastError: string | null;
    totalCount: number;
    overflowByCategory: Partial<Record<ChangelogCategoryId, number>>;
    categories: { id: ChangelogCategoryId; count: number }[];
    pages: Partial<Record<ChangelogCategoryId, ChangelogMessagePayload[]>>;
}

export function isChangelogEditionShape(value: unknown): value is GameDataChangelogEdition {
    if (!value || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    if (record.schema !== 1 || typeof record.snapshotId !== "string") return false;
    if (typeof record.clientVersion !== "string" || typeof record.fromVersion !== "string") return false;
    if (record.status !== "DRAFT" && record.status !== "PUBLISHED" && record.status !== "FAILED") return false;
    if (!Array.isArray(record.categories) || !record.pages || typeof record.pages !== "object") return false;
    return true;
}

export async function readChangelogEdition(snapshotId: string): Promise<GameDataChangelogEdition | null> {
    try {
        const filePath = clientChangelogEditionPath(snapshotId);
        if (!(await clientSnapshotFileExists(filePath))) return null;
        const raw = await readFile(filePath, "utf8");
        const parsed: unknown = JSON.parse(raw);
        return isChangelogEditionShape(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export async function writeChangelogEdition(edition: GameDataChangelogEdition): Promise<void> {
    const payload = Buffer.from(JSON.stringify(edition) + "\n", "utf8");
    await writeClientSnapshotFileAtomic(clientChangelogEditionPath(edition.snapshotId), payload);
}

/** Résumé léger pour la vue God (jamais les pages pré-rendues). */
export async function readChangelogEditionSummary(snapshotId: string): Promise<GameDataChangelogEditionSummary | null> {
    const edition = await readChangelogEdition(snapshotId);
    if (!edition) return null;
    return {
        status: edition.status,
        publishedAt: edition.publishedAt,
        lastError: edition.lastError,
        totalCount: edition.totalCount,
    };
}
