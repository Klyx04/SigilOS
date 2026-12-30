import { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { normalizeSavedVariants, hasSavedVariant } from "@/lib/dofus-variant-utils";
import {
    computeNextRefreshAt,
    galleryBuildExternalId,
    isGalleryLink,
    normalizeGalleryTags,
    parseDofusbookIdFromUrl,
    resolveGalleryClassId,
    type GalleryLinkInput,
} from "@/lib/gallery-build-mappers";
import { isNumericDofusbookId } from "@/lib/dofusbook-id";

/**
 * Galerie Stuff — synchronisation **table `GalleryBuild` ⇄ JSON `UserProfile.dofusBookLinks`**.
 *
 * 6b (migration additive) : la table est la source de lecture (pagination/tri/filtres SQL),
 * le JSON reste écrit et sert de secours. Chaque écriture du JSON (profil, bake, variante,
 * partage, suppression) met la table à jour ; `ensureGuildGalleryBuilds` fait un backfill
 * idempotent (marqueur Redis 1 h) pour les guildes qui n'ont pas encore leurs lignes.
 */

export const GALLERY_BACKFILL_TTL_SECONDS = 60 * 60;
export const GALLERY_BACKFILL_MARKER_PREFIX = "gallery:builds:synced:";

function toDate(value: unknown): Date | null {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(d.getTime()) ? null : d;
}

function jsonOrDbNull(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
    if (value === null || value === undefined) return Prisma.DbNull;
    return value as Prisma.InputJsonValue;
}

export interface SyncLinkOptions {
    profileClass?: string | null;
    votesCount?: number;
    updatedAt?: Date;
    lastSyncedAt?: Date | null;
    nextRefreshAt?: Date | null;
    syncStatus?: string;
    syncAttempts?: number;
}

/** Upsert d'un lien de build dans `GalleryBuild`. Retourne l'id externe (ou null si ignoré). */
export async function upsertGalleryBuildFromLink(
    profileId: string,
    guildInternalId: string,
    link: GalleryLinkInput,
    index: number = 0,
    opts: SyncLinkOptions = {},
): Promise<string | null> {
    if (!isGalleryLink(link)) return null;

    const buildId = galleryBuildExternalId(profileId, index, link);
    const variants = normalizeSavedVariants(link.variants);
    const tags = normalizeGalleryTags(link.tags);
    const classId = resolveGalleryClassId(link, opts.profileClass);
    // Un lien court `d-bk.net/fr/d/<code>` n'a pas d'id numérique : ne jamais stocker le code
    // comme id d'API (le worker `stuff-refresh` résout le lien court et persiste l'id résolu).
    const parsedDofusbookId = parseDofusbookIdFromUrl(link.url);
    const dofusbookId = isNumericDofusbookId(parsedDofusbookId) ? parsedDofusbookId : null;
    const existing = await db.galleryBuild.findUnique({
        where: { guildId_buildId: { guildId: guildInternalId, buildId } },
        select: { url: true },
    });
    const urlChanged = Boolean(existing && existing.url !== link.url);
    const now = new Date();
    const createdAt = toDate(link.createdAt) ?? now;
    const updatedAt = opts.updatedAt ?? toDate(link.updatedAt) ?? toDate(link.createdAt) ?? now;
    const votesCount = opts.votesCount ?? 0;
    const lastSyncedAt = opts.lastSyncedAt ?? toDate(link.updatedAt) ?? null;
    const nextRefreshAt = opts.nextRefreshAt ?? computeNextRefreshAt(lastSyncedAt ?? now, votesCount);
    const previewData = jsonOrDbNull(link.previewData ?? null);
    const variantsJson = hasSavedVariant(variants) ? jsonOrDbNull(variants) : Prisma.DbNull;

    const shared = {
        profileId,
        url: link.url,
        name: link.name.trim(),
        tags,
        classId,
        previewData,
        variants: variantsJson,
        discordMessageId: link.discordMessageId ?? null,
        syncStatus: opts.syncStatus ?? "OK",
        syncAttempts: opts.syncAttempts ?? 0,
    };

    await db.galleryBuild.upsert({
        where: { guildId_buildId: { guildId: guildInternalId, buildId } },
        create: {
            ...shared,
            guildId: guildInternalId,
            buildId,
            dofusbookId,
            votesCount,
            createdAt,
            updatedAt,
            lastSyncedAt,
            nextRefreshAt,
        },
        update: {
            ...shared,
            // Ne pas écraser un id numérique déjà résolu par un lien court (l'URL peut rester
            // courte) ; en revanche une URL éditée invalide l'ancien id numérique.
            ...(dofusbookId ? { dofusbookId } : urlChanged ? { dofusbookId: null } : {}),
            votesCount,
            updatedAt,
            lastSyncedAt,
            nextRefreshAt,
        },
    });

    return buildId;
}

export async function loadGuildVoteCounts(guildInternalId: string): Promise<Map<string, number>> {
    try {
        const rows = await db.buildVote.groupBy({
            by: ["buildId"],
            where: { guildId: guildInternalId },
            _count: { _all: true },
        });
        return new Map(rows.map((row) => [row.buildId, row._count._all]));
    } catch (error) {
        logger.warn("[GalleryBuilds] votes groupBy failed", { error: String(error) });
        return new Map();
    }
}

/** Synchronise tous les builds d'un profil (upsert + purge des liens disparus). */
export async function syncProfileGalleryBuilds(
    profileId: string,
    guildInternalId: string,
    rawLinks: unknown,
    opts: { profileClass?: string | null; voteCounts?: Map<string, number> } = {},
): Promise<{ synced: number; removed: number }> {
    const links = Array.isArray(rawLinks) ? (rawLinks as GalleryLinkInput[]) : [];
    const voteCounts = opts.voteCounts ?? await loadGuildVoteCounts(guildInternalId);
    const keptIds: string[] = [];

    for (let index = 0; index < links.length; index++) {
        const link = links[index];
        if (!isGalleryLink(link)) continue;
        const buildId = galleryBuildExternalId(profileId, index, link);
        const synced = await upsertGalleryBuildFromLink(profileId, guildInternalId, link, index, {
            profileClass: opts.profileClass ?? null,
            votesCount: voteCounts.get(buildId) ?? 0,
        });
        if (synced) keptIds.push(synced);
    }

    const deleted = keptIds.length > 0
        ? await db.galleryBuild.deleteMany({
            where: { profileId, guildId: guildInternalId, buildId: { notIn: keptIds } },
        })
        : await db.galleryBuild.deleteMany({ where: { profileId, guildId: guildInternalId } });

    return { synced: keptIds.length, removed: deleted.count };
}

/**
 * Backfill idempotent d'une guilde depuis les JSON (marqueur Redis 1 h).
 * En cas d'échec Redis on synchronise quand même (jamais bloquant).
 */
export async function ensureGuildGalleryBuilds(
    guildInternalId: string,
    opts: { force?: boolean } = {},
): Promise<{ synced: boolean; count: number }> {
    const markerKey = `${GALLERY_BACKFILL_MARKER_PREFIX}${guildInternalId}`;
    if (!opts.force) {
        try {
            const marked = await redis.get(markerKey);
            if (marked === "1") return { synced: false, count: 0 };
        } catch {
            // Redis indisponible : on fait le backfill (idempotent).
        }
    }

    const profiles = await db.userProfile.findMany({
        where: { guildId: guildInternalId, status: "ACTIVE" },
        select: { id: true, dofusBookLinks: true, classe: true },
    });
    const voteCounts = await loadGuildVoteCounts(guildInternalId);
    let count = 0;
    for (const profile of profiles) {
        const result = await syncProfileGalleryBuilds(profile.id, guildInternalId, profile.dofusBookLinks, {
            profileClass: profile.classe,
            voteCounts,
        });
        count += result.synced;
    }

    try {
        await redis.set(markerKey, "1", "EX", GALLERY_BACKFILL_TTL_SECONDS);
    } catch {
        // Best-effort : le prochain appel resynchronisera, rien n'est perdu.
    }
    return { synced: true, count };
}

export async function setGalleryBuildDiscordMessageId(
    guildInternalId: string,
    buildId: string,
    discordMessageId: string | null,
): Promise<void> {
    await db.galleryBuild.updateMany({
        where: { guildId: guildInternalId, buildId },
        data: { discordMessageId },
    });
}

export async function deleteGalleryBuildByDiscordMessage(
    guildInternalId: string,
    discordMessageId: string,
): Promise<void> {
    await db.galleryBuild.deleteMany({
        where: { guildId: guildInternalId, discordMessageId },
    });
}

export async function deleteGalleryBuildByBuildId(guildInternalId: string, buildId: string): Promise<void> {
    await db.galleryBuild.deleteMany({ where: { guildId: guildInternalId, buildId } });
}

export async function deleteGalleryBuildsForProfile(profileId: string): Promise<void> {
    await db.galleryBuild.deleteMany({ where: { profileId } });
}
