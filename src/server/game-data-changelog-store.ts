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
 *
 * Verrou : `acquireChangelogPublishLock` crée un fichier `.lock` en `wx` (atomique, partagé
 * app-beta ↔ worker-beta via le volume `private_uploads`) pour sérialiser construction et
 * publication entre le worker (auto) et le bouton God (manuel) — jamais de double post.
 */

import { mkdir, open, readFile, rm, stat } from "fs/promises";
import path from "path";
import type {
    ChangelogCategoryId,
    ChangelogMessagePayload,
} from "@/lib/game-data-changelog-discord";
import { CHANGELOG_CATEGORY_IDS, DISCORD_COMPONENTS_V2_FLAG } from "@/lib/game-data-changelog-discord";
import {
    clientChangelogEditionPath,
    clientSnapshotFileExists,
    writeClientSnapshotFileAtomic,
} from "@/server/game-data-snapshot-storage";
import type { GameDataChangelogEditionSummary } from "@/lib/game-data-client-snapshots";

export type ChangelogEditionStatus = "DRAFT" | "PUBLISHED" | "FAILED";
const CHANGELOG_LOCK_STALE_MS = 120_000;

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
    /** Comparaison de deux branches différentes du client (stable ↔ bêta) : auto bloquée. */
    branchMismatch?: boolean;
}

function isCategoryId(value: unknown): value is ChangelogCategoryId {
    return typeof value === "string" && (CHANGELOG_CATEGORY_IDS as readonly string[]).includes(value);
}

function isChangelogPayloadShape(value: unknown): boolean {
    if (!value || typeof value !== "object") return false;
    const payload = value as Record<string, unknown>;
    if (payload.flags !== DISCORD_COMPONENTS_V2_FLAG) return false;
    return Array.isArray(payload.components) && payload.components.length > 0;
}

export function isChangelogEditionShape(
    value: unknown,
    expectedSnapshotId?: string,
): value is GameDataChangelogEdition {
    if (!value || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    if (record.schema !== 1 || typeof record.snapshotId !== "string") return false;
    if (expectedSnapshotId !== undefined && record.snapshotId !== expectedSnapshotId) return false;
    if (typeof record.clientVersion !== "string" || typeof record.fromVersion !== "string") return false;
    if (typeof record.snapshotSha256 !== "string" || typeof record.generatedAt !== "string") return false;
    if (record.status !== "DRAFT" && record.status !== "PUBLISHED" && record.status !== "FAILED") return false;
    if (record.channelId !== null && typeof record.channelId !== "string") return false;
    if (record.messageId !== null && typeof record.messageId !== "string") return false;
    if (record.publishedAt !== null && typeof record.publishedAt !== "string") return false;
    if (record.lastError !== null && typeof record.lastError !== "string") return false;
    if (typeof record.totalCount !== "number" || !Number.isFinite(record.totalCount)) return false;
    if (record.branchMismatch !== undefined && typeof record.branchMismatch !== "boolean") return false;
    if (!Array.isArray(record.categories)) return false;
    for (const category of record.categories) {
        if (!category || typeof category !== "object") return false;
        const entry = category as Record<string, unknown>;
        if (!isCategoryId(entry.id) || typeof entry.count !== "number") return false;
    }
    if (!record.pages || typeof record.pages !== "object" || Array.isArray(record.pages)) return false;
    for (const [category, pages] of Object.entries(record.pages as Record<string, unknown>)) {
        if (!isCategoryId(category)) return false;
        if (!Array.isArray(pages) || pages.length === 0) return false;
        for (const payload of pages) {
            if (!isChangelogPayloadShape(payload)) return false;
        }
    }
    return true;
}

export async function readChangelogEdition(snapshotId: string): Promise<GameDataChangelogEdition | null> {
    try {
        const filePath = clientChangelogEditionPath(snapshotId);
        if (!(await clientSnapshotFileExists(filePath))) return null;
        const raw = await readFile(filePath, "utf8");
        const parsed: unknown = JSON.parse(raw);
        return isChangelogEditionShape(parsed, snapshotId) ? parsed : null;
    } catch {
        return null;
    }
}

export async function writeChangelogEdition(edition: GameDataChangelogEdition): Promise<void> {
    const payload = Buffer.from(JSON.stringify(edition) + "\n", "utf8");
    await writeClientSnapshotFileAtomic(clientChangelogEditionPath(edition.snapshotId), payload);
}

/** Supprime l'édition et son verrou (purge de rétention) — jamais bloquant. */
export async function deleteChangelogEdition(snapshotId: string): Promise<void> {
    try {
        const editionPath = clientChangelogEditionPath(snapshotId);
        await Promise.all([
            rm(editionPath, { force: true }).catch(() => undefined),
            rm(`${editionPath}.lock`, { force: true }).catch(() => undefined),
        ]);
    } catch {
        // snapshotId invalide ou disque indisponible : rien à faire
    }
}

/**
 * Résumé pour la vue God. Lit le fichier d'édition (petit : une édition bornée par les
 * plafonds de cartes) et n'en renvoie que le statut — jamais les pages au client.
 */
export async function readChangelogEditionSummary(snapshotId: string): Promise<GameDataChangelogEditionSummary | null> {
    const edition = await readChangelogEdition(snapshotId);
    if (!edition) return null;
    return {
        status: edition.status,
        publishedAt: edition.publishedAt,
        lastError: edition.lastError,
        totalCount: edition.totalCount,
        branchMismatch: edition.branchMismatch === true,
    };
}

export type ChangelogLockRelease = () => Promise<void>;

/**
 * Verrou exclusif par snapshot (fichier `.lock` créé en `wx`). Renvoie `null` si un autre
 * processus construit/publie déjà ; reprend un verrou périmé (> 2 min).
 */
export async function acquireChangelogPublishLock(snapshotId: string): Promise<ChangelogLockRelease | null> {
    const editionPath = clientChangelogEditionPath(snapshotId);
    const lockPath = `${editionPath}.lock`;
    await mkdir(path.dirname(lockPath), { recursive: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const handle = await open(lockPath, "wx");
            try {
                await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }), "utf8");
            } finally {
                await handle.close();
            }
            return async () => {
                await rm(lockPath, { force: true }).catch(() => undefined);
            };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
            try {
                const info = await stat(lockPath);
                if (Date.now() - info.mtimeMs > CHANGELOG_LOCK_STALE_MS) {
                    await rm(lockPath, { force: true }).catch(() => undefined);
                    continue;
                }
            } catch {
                continue;
            }
            return null;
        }
    }
    return null;
}
