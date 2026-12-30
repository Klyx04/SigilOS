"use server";

import { db } from "@/lib/prisma";
import { getUserContext } from "./user-actions";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { DOFUS_CLASSES, dofusClassIconForDofusbookId, getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import { canonicalClassId, getClassName, isUsableDofusbookRawPayload, processDofusbookRawData, type DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { hasSavedVariant, normalizeSavedVariants, describeSavedVariants, type SavedVariant } from "@/lib/dofus-variant-utils";
import { applyVariantsToBuild } from "@/lib/dofus-variant-utils";
import type { VariantItemSets } from "@/lib/dofus-variant-utils";
import { normalizeItemSetTiers, type ItemSetData } from "@/lib/dofus-set-bonuses";
import { attachItemSetsToBuilds, resolveVariantItemSets, resolveVariantPreview } from "@/server/build-item-sets";
import { validateSavedVariants, effectiveSlotIds, validatePrysmaraditeLimit } from "@/lib/dofus-variant-rules";
import { evaluateDofusConditions } from "@/lib/dofus-conditions";
import type { DofusbookItem } from "@/lib/dofusbook-utils";
import { z } from "zod";
import { rateLimit } from "@/lib/ratelimit";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { getGameDisplayName } from "@/lib/display-name";
import { getAppBaseUrl } from "@/lib/utils";
import { galleryBuildThumbnail } from "@/lib/gallery-build-mappers";
import { resolveLocalItemIconUrl } from "@/lib/ressources/item-icon-url";
import {
    ensureGuildGalleryBuilds,
    upsertGalleryBuildFromLink,
    setGalleryBuildDiscordMessageId,
    deleteGalleryBuildByDiscordMessage,
} from "@/server/gallery-builds";
import { resolveDofusbookBuildId } from "@/lib/dofusbook-id";
import { fetchDofusbookRawFromRelay } from "@/lib/dofusbook-relay";

/**
 * Route image provider URLs through the internal proxy to bypass anti-hotlink
 * protections (Barbofus, DofusSkinManga, Dofusbook) when Discord fetches the embed image.
 * Discord's fetchers don't send browser-like headers, so these providers refuse
 * to serve the image and Discord falls back to the provider logo or broken image.
 * Returns undefined only if the URL is invalid.
 */
function resolveDiscordImage(rawImage: string, baseUrl?: string): string | undefined {
    try {
        let cleanImage = rawImage.trim();
        if (cleanImage.startsWith("//")) {
            cleanImage = `https:${cleanImage}`;
        }
        const parsedUrl = baseUrl ? new URL(cleanImage, baseUrl) : new URL(cleanImage);
        const host = parsedUrl.hostname.toLowerCase();
        const isProtectedProvider = 
            host === "barbofus.com" || host.endsWith(".barbofus.com") ||
            host === "dofusskinmanga.com" || host.endsWith(".dofusskinmanga.com") ||
            host === "dofusbook.net" || host.endsWith(".dofusbook.net") ||
            host === "d-bk.net" || host.endsWith(".d-bk.net");

        if (isProtectedProvider) {
            const appUrl = getAppBaseUrl();
            return `${appUrl}/api/proxy-image?url=${encodeURIComponent(parsedUrl.href)}`;
        }
        return parsedUrl.href;
    } catch {
        return undefined;
    }
}

const PAGE_SIZE = 24; // 24 cards per page (6 col × 4 rows)

export type GalleryBuild = {
    id: string;
    name: string;
    url: string;
    tags?: string[];
    classId?: string | number; // stored as string ("cra", "roublard") or number from legacy data
    previewData?: any; // Cached build info
    /**
     * Variante **proposée par le joueur** (JSON `dofusBookLinks[].variants`, assainie).
     * Le build Dofusbook d'origine reste intact : la variante s'applique à l'affichage.
     */
    variants?: SavedVariant;
    /**
     * Panoplies du build (paliers complets + objet → panoplie), **résolues côté serveur**.
     * Indispensables au recalcul des bonus quand une variante change une pièce : sans elles,
     * la variante n'est pas calculée (fail-closed) — voir `applyVariantsToBuild`.
     */
    itemSets?: VariantItemSets;
    source?: "dofusbook";
    author: {
        id: string;
        name: string;
        image: string | null;
    };
    votesCount: number;
    hasVoted: boolean;
    createdAt?: string | null; // Date d'ajout du stuff
    updatedAt?: string | null; // Date de dernière modification
};

export type GalleryPage = {
    builds: GalleryBuild[];
    total: number;
    hasMore: boolean;
    nextPage: number | null;
    isDiscordShareConfigured: boolean;
};

export type GallerySkin = {
    id: string;
    name: string;
    url: string;
    provider: string;
    thumbnailUrl: string | null;
    equipment?: any;
    colors?: any;
    metadata: any;
    author: {
        id: string;
        name: string;
        image: string | null;
    };
    votesCount: number;
    hasVoted: boolean;
    createdAt: Date;
};

export type GallerySkinPage = {
    skins: GallerySkin[];
    total: number;
    hasMore: boolean;
    nextPage: number | null;
    isDiscordShareConfigured: boolean;
};

type ActionResponse<T = null> = {
    success: boolean;
    error?: string;
    data?: T;
};

/**
 * Paginated stuff gallery — scales to hundreds of builds.
 * Returns PAGE_SIZE (24) builds per page, filtered server-side.
 * Security: auth + canViewStuffGallery check enforced.
 */
export async function getStuffGalleryPage(
    guildId: string,
    page: number = 1,
    searchQuery?: string,
    tags?: string[],
    classId?: string,
    sortBy?: "newest" | "votes",
    source?: "dofusbook"
): Promise<ActionResponse<GalleryPage>> {
    if (!guildId) return { success: false, error: "ID de guilde requis" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.canViewStuffGallery) {
        return { success: false, error: "Accès refusé" };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, name: true, stuffGalleryChannelId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // 6b : table dédiée indexée. Backfill idempotent si la guilde n'a pas encore ses lignes
        // (marqueur Redis 1 h) — les écritures (profil, bake, variante, partage) double-écrivent.
        await ensureGuildGalleryBuilds(guildConfig.id);

        const safePage = Math.max(1, Math.floor(Number(page) || 1));
        const q = searchQuery?.trim().slice(0, 80);
        const andClauses: Prisma.GalleryBuildWhereInput[] = [];
        if (q) {
            andClauses.push({
                OR: [
                    { name: { contains: q, mode: "insensitive" } },
                    { profile: { is: { pseudoDofus: { contains: q, mode: "insensitive" } } } },
                    { profile: { is: { discordNickname: { contains: q, mode: "insensitive" } } } }
                ]
            });
        }
        for (const tag of (tags ?? []).slice(0, 20)) {
            if (typeof tag === "string" && tag.trim()) andClauses.push({ tags: { has: tag.trim() } });
        }
        if (classId) {
            const wanted = canonicalClassId(classId, "breed");
            andClauses.push(wanted ? { classId: String(wanted) } : { id: "__aucun__" });
        }
        if (source && source !== "dofusbook") andClauses.push({ id: "__aucun__" });

        const where: Prisma.GalleryBuildWhereInput = {
            guildId: guildConfig.id,
            profile: { is: { status: "ACTIVE" } },
            ...(andClauses.length > 0 ? { AND: andClauses } : {})
        };

        const orderBy: Prisma.GalleryBuildOrderByWithRelationInput[] = sortBy === "votes"
            ? [{ votesCount: "desc" }, { updatedAt: "desc" }]
            : [{ updatedAt: "desc" }];

        const offset = (safePage - 1) * PAGE_SIZE;
        const [total, rows] = await Promise.all([
            db.galleryBuild.count({ where }),
            db.galleryBuild.findMany({
                where,
                orderBy,
                skip: offset,
                take: PAGE_SIZE,
                include: {
                    profile: {
                        select: {
                            id: true,
                            pseudoDofus: true,
                            discordNickname: true,
                            classe: true,
                            user: { select: { image: true, name: true } }
                        }
                    }
                }
            })
        ]);

        const buildIds = rows.map((row) => row.buildId);
        const votedSet = new Set<string>();
        if (user.id && buildIds.length > 0) {
            const votes = await db.buildVote.findMany({
                where: { guildId: guildConfig.id, userId: user.id, buildId: { in: buildIds } },
                select: { buildId: true }
            });
            for (const vote of votes) votedSet.add(vote.buildId);
        }

        const pageBuilds: GalleryBuild[] = rows.map((row) => {
            const rawPreview = row.previewData && typeof row.previewData === "object" && !Array.isArray(row.previewData)
                ? (row.previewData as Record<string, unknown>)
                : null;
            const previewData = {
                ...(rawPreview ?? {}),
                thumbnail: galleryBuildThumbnail(row.url, rawPreview)
            };
            const savedVariant = normalizeSavedVariants(row.variants);
            return {
                id: row.buildId,
                name: row.name,
                url: row.url,
                tags: row.tags ?? [],
                classId: row.classId ?? undefined,
                source: "dofusbook",
                previewData,
                ...(hasSavedVariant(savedVariant) ? { variants: savedVariant } : {}),
                author: {
                    id: row.profile.id,
                    name: getGameDisplayName(row.profile),
                    image: row.profile.user?.image ?? null
                },
                votesCount: row.votesCount,
                hasVoted: votedSet.has(row.buildId),
                createdAt: row.createdAt ? row.createdAt.toISOString() : null,
                updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null
            };
        });

        /**
         * 🔗 Panoplies des builds **de cette page** (celles qui portent une variante) : deux
         * requêtes bornées, aucun catalogue complet côté client. Sans contexte, la variante
         * affiche un refus explicite au lieu de garder les bonus du stuff d'origine.
         */
        const buildsWithItemSets = await attachItemSetsToBuilds(pageBuilds);
        const hasMore = offset + PAGE_SIZE < total;

        return {
            success: true,
            data: {
                builds: buildsWithItemSets,
                total,
                hasMore,
                nextPage: hasMore ? safePage + 1 : null,
                isDiscordShareConfigured: !!guildConfig.stuffGalleryChannelId
            }
        };
    } catch (error: unknown) {
        logger.error("Get Stuff Gallery Page Error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Force re-fetch of Dofusbook metadata for a specific build in the gallery.
 * This updates the previewData in the user's profile.
 */
export async function refreshBuildMetadata(
    guildId: string,
    profileId: string,
    buildUrl: string
): Promise<ActionResponse> {
    if (!guildId || !profileId || !buildUrl) return { success: false, error: "Paramètres manquants" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember) return { success: false, error: "Non autorisé" };

    try {
        const galleryGuild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!galleryGuild) return { success: false, error: "Guilde introuvable" };

        const { revalidatePath } = await import("next/cache");
        const isDofusRoom = /dofusroom\.com/.test(buildUrl);
        if (isDofusRoom) {
            return { success: false, error: "L'intégration DofusRoom a été supprimée." };
        }
        let previewData = null;

        const { getDofusbookPreview } = await import("./dofusbook-actions");
        const res = await getDofusbookPreview(buildUrl, true);
        if (!res.success || !res.data) {
            return { success: false, error: res.error || "Impossible de récupérer les données" };
        }
        previewData = res.data;

        // 2. Update user profile dofusBookLinks
        const profile = await db.userProfile.findFirst({
            where: { id: profileId, guildId: galleryGuild.id },
            select: { id: true, userId: true, dofusBookLinks: true }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };
        // Fail-closed : on ne rafraîchit que son propre build ou en tant qu'admin.
        if (!user.isAdmin && profile.userId !== user.id) return { success: false, error: "Non autorisé" };

        const links = (profile.dofusBookLinks as any[]) || [];
        const updatedLinks = links.map(link => {
            if (link.url === buildUrl) {
                return { ...link, previewData, source: "dofusbook" as const };
            }
            return link;
        });

        await db.userProfile.update({
            where: { id: profileId },
            data: { dofusBookLinks: updatedLinks as any }
        });
        const refreshedIndex = updatedLinks.findIndex((link) => link.url === buildUrl);
        if (refreshedIndex >= 0) {
            await upsertGalleryBuildFromLink(profileId, galleryGuild.id, updatedLinks[refreshedIndex], refreshedIndex, {
                lastSyncedAt: new Date(),
            }).catch(() => undefined);
        }

        // 3. Revalidate
        revalidatePath(`/dashboard/${guildId}/galerie-stuff`);
        // 🔗 #126 : la page membre est servie sous /members/<slug> → on revalide le pattern
        revalidatePath(`/dashboard/${guildId}/members/[slug]`, "page");

        return { success: true };
    } catch (error) {
        logger.error("Refresh Build Metadata Error:", { error });
        return { success: false, error: "Erreur serveur lors du rafraîchissement" };
    }
}

/**
 * Enregistre un `previewData` **récupéré par le navigateur du membre** (bake côté client).
 *
 * Contexte : Dofusbook (Cloudflare) refuse désormais les appels serveur (challenge
 * anti-bot) → `getDofusbookPreview()` ne peut plus baker. Le navigateur, lui, passe :
 * il appelle le worker signé (`getDofusbookClientFetchUrl()`) et nous transmet le JSON.
 * Cette action le valide (forme + taille : entrée non fiable) puis le stocke.
 *
 * Si le build n'appartient à aucun profil de la guilde, on renvoie quand même les
 * données traitées pour l'affichage, sans persister (`persisted: false`).
 */
export async function storeClientDofusbookPreview(
    guildId: string,
    buildUrl: string,
    raw: unknown,
    options: { force?: boolean } = {},
): Promise<ActionResponse<{ data: DofusbookPreviewData; persisted: boolean; changed?: boolean }>> {
    if (!guildId || !buildUrl) return { success: false, error: "Paramètres manquants" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember) return { success: false, error: "Non autorisé" };

    const limited = await rateLimit(`dofusbook-client-bake:${user.id ?? "anon"}`, 30, 60_000);
    if (!limited.success) return { success: false, error: "Trop de rafraîchissements — réessaie dans une minute." };

    if (!isUsableDofusbookRawPayload(raw)) {
        return { success: false, error: "Données Dofusbook invalides ou trop volumineuses" };
    }

    try {
        const { getDofusbookId } = await import("./dofusbook-actions");
        const id = await getDofusbookId(buildUrl);
        if (!id) return { success: false, error: "Identifiant Dofusbook introuvable" };

        // Rafraîchissement manuel borné : cooldown par build (10 min) + quota membre (10 / 10 min).
        const manualRefreshKey = `gallery:build:manual-refresh:${id}`;
        if (options.force) {
            const manualQuota = await rateLimit(`dofusbook-manual-refresh:${user.id ?? "anon"}`, 10, 600_000);
            if (!manualQuota.success) {
                return { success: false, error: "Trop de rafraîchissements manuels — réessaie dans quelques minutes." };
            }
            try {
                const ttl = await redis.ttl(manualRefreshKey);
                if (ttl > 0) {
                    return {
                        success: false,
                        error: `Ce build a déjà été actualisé récemment — réessaie dans ${Math.ceil(ttl / 60)} min.`,
                    };
                }
            } catch {
                // Redis indisponible : le quota membre reste la garde.
            }
        }

        const data = processDofusbookRawData(id, raw);

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // Recherche du profil propriétaire du build dans cette guilde (tous statuts : un
        // profil archivé/inactif conserve ses builds et doit pouvoir être rafraîchi).
        const profiles = await db.userProfile.findMany({
            where: { guildId: guildConfig.id },
            select: { id: true, userId: true, dofusBookLinks: true },
        });
        const owner = profiles.find((p) =>
            ((p.dofusBookLinks as any[]) || []).some((l) => l?.url === buildUrl)
        );

        if (!owner) return { success: true, data: { data, persisted: false } };
        // Fail-closed : seul le propriétaire du build ou un admin persiste.
        if (!user.isAdmin && owner.userId !== user.id) {
            return { success: true, data: { data, persisted: false } };
        }

        const now = new Date().toISOString();
        const ownerLinks = (owner.dofusBookLinks as any[]) || [];
        const currentLink = ownerLinks.find((l) => l?.url === buildUrl);
        /**
         * ⚠️ Le worker Cloudflare peut renvoyer son **cache edge** (24 h) : dater `updatedAt`
         * sans comparer ferait croire à une mise à jour réelle alors que rien n'a bougé
         * (constat user du 25/10/2026 : un item retiré sur Dofusbook restait affiché).
         * On ne réécrit donc la ligne que si le payload produit a **vraiment** changé.
         */
        const changed = JSON.stringify(currentLink?.previewData ?? null) !== JSON.stringify(data);
        if (!changed) {
            /**
             * ⚠️ **Un rafraîchissement forcé qui rend un payload identique n'est pas une preuve
             * que rien n'a changé** : le relais peut servir son cache (24 h). Mesure du
             * 26/10/2026 : `force=1` renvoyait le **même** payload **et aucun** en-tête `X-Cache`
             * (signature d'un relais qui n'est pas la version du dépôt) ⇒ trace côté serveur.
             */
            if (options.force) {
                logger.warn("[dofusbook] rafraîchissement forcé sans changement — relais probablement en cache", {
                    buildId: id,
                    items: Object.keys((data.items ?? {}) as Record<string, unknown>).length,
                });
                await redis.set(manualRefreshKey, "1", "EX", 600).catch(() => undefined);
            }
            return { success: true, data: { data, persisted: true, changed: false } };
        }

        const updatedLinks = ownerLinks.map((link) =>
            link?.url === buildUrl
                ? { ...link, previewData: data, source: "dofusbook" as const, updatedAt: now }
                : link
        );

        if (options.force) {
            await redis.set(manualRefreshKey, "1", "EX", 600).catch(() => undefined);
        }
        await db.userProfile.update({
            where: { id: owner.id },
            data: { dofusBookLinks: updatedLinks as any },
        });
        const syncedIndex = updatedLinks.findIndex((link) => link?.url === buildUrl);
        if (syncedIndex >= 0) {
            await upsertGalleryBuildFromLink(owner.id, guildConfig.id, updatedLinks[syncedIndex], syncedIndex, {
                lastSyncedAt: new Date(),
            }).catch(() => undefined);
        }

        revalidatePath(`/dashboard/${guildId}/galerie-stuff`);
        // 🔗 #126 : la page membre est servie sous /members/<slug> → on revalide le pattern
        revalidatePath(`/dashboard/${guildId}/members/[slug]`, "page");

        return { success: true, data: { data, persisted: true, changed: true } };
    } catch (error) {
        logger.error("[Dofusbook] Client bake storage error:", { error });
        return { success: false, error: "Erreur serveur lors de l'enregistrement" };
    }
}

/**
 * Retire un build confirmé **supprimé à la source** (404/410 Dofusbook) de la
 * galerie de la guilde et des liens du/des profils propriétaires.
 *
 * Appelée par `bakeDofusbookFromBrowser` quand le relais (appelé par le navigateur)
 * a réellement répondu 404/410 — le worker `stuff-refresh` reste le filet de fond.
 * Sécurité : membre authentifié + rate-limit ; un membre ne peut retirer que son
 * propre build, sauf si le relais serveur confirme lui-même le 404 (n'importe quel
 * membre peut alors signaler un build mort) ; un admin peut toujours nettoyer.
 */
const PruneDeadBuildSchema = z.object({
    guildId: z.string().min(1).max(64),
    buildUrl: z.string().min(1).max(2048),
});

/** Retire un build (URL) de `GalleryBuild`, des votes et des liens de tous les profils de la guilde. */
async function removeGalleryBuildFromGuild(
    guildInternalId: string,
    url: string,
): Promise<{ changed: boolean; rows: number; profiles: number }> {
    const rows = await db.galleryBuild.findMany({
        where: { guildId: guildInternalId, url },
        select: { id: true, buildId: true, profileId: true },
    });
    const rowProfileIds = [...new Set(rows.map((row) => row.profileId))];
    const profiles = await db.userProfile.findMany({
        where: {
            guildId: guildInternalId,
            ...(rowProfileIds.length > 0
                ? { id: { in: rowProfileIds } }
                : { dofusBookLinks: { not: Prisma.DbNull } }),
        },
        select: { id: true, dofusBookLinks: true },
    });
    const matchingProfiles = profiles.filter((profile) =>
        ((profile.dofusBookLinks as Array<{ url?: string }> | null) || []).some((link) => link?.url === url)
    );

    let changed = false;
    if (rows.length > 0) {
        const deleted = await db.galleryBuild.deleteMany({
            where: { guildId: guildInternalId, id: { in: rows.map((row) => row.id) } },
        });
        if (deleted.count > 0) changed = true;
        for (const row of rows) {
            await db.buildVote.deleteMany({
                where: { guildId: guildInternalId, buildId: row.buildId },
            }).catch(() => undefined);
        }
    }

    for (const profile of matchingProfiles) {
        const links = (profile.dofusBookLinks as unknown[]) || [];
        const kept = links.filter((link) => (link as { url?: string } | null)?.url !== url);
        if (kept.length === links.length) continue;
        const updated = await db.userProfile.updateMany({
            where: { id: profile.id, guildId: guildInternalId },
            data: { dofusBookLinks: kept.length > 0 ? (kept as Prisma.InputJsonValue) : Prisma.DbNull },
        });
        if (updated.count > 0) changed = true;
    }
    return { changed, rows: rows.length, profiles: matchingProfiles.length };
}

function revalidateGallerySurfaces(guildId: string): void {
    revalidatePath(`/dashboard/${guildId}/galerie-stuff`);
    revalidatePath(`/dashboard/${guildId}/members/[slug]`, "page");
    revalidatePath(`/dashboard/${guildId}/profile`);
}

export async function pruneDeadDofusbookBuild(
    guildId: string,
    buildUrl: string,
): Promise<ActionResponse<{ removed: boolean }>> {
    const parsed = PruneDeadBuildSchema.safeParse({ guildId, buildUrl });
    if (!parsed.success) return { success: false, error: "Paramètres invalides" };

    const user = await getUserContext(parsed.data.guildId);
    if (!user.isAuthenticated || !user.isMember) return { success: false, error: "Non autorisé" };

    const limited = await rateLimit(`gallery-prune-404:${user.id ?? user.profileId ?? "anon"}`, 30, 60_000);
    if (!limited.success) return { success: false, error: "Trop de requêtes — réessaie dans une minute." };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: parsed.data.guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const url = parsed.data.buildUrl.trim();
        // Fail-closed : un simple signal client ne suffit pas à supprimer un build. Un 404/410
        // confirmé par un appel serveur au relais fait foi ; pendant un blocage 403/429/5xx
        // (challenge Cloudflare), seul un **admin** explicitement à l'origine du 404 navigateur
        // peut nettoyer (jamais un simple membre ni un propriétaire sur simple signal).
        const numericId = await resolveDofusbookBuildId(url);
        if (!numericId) return { success: true, data: { removed: false } };
        const relay = await fetchDofusbookRawFromRelay(numericId);
        if (relay.ok) return { success: true, data: { removed: false } };
        const confirmedDead = !relay.ok && relay.notFound === true;
        const isAdmin = Boolean(user.isAdmin || user.isSuperAdmin);
        if (!confirmedDead && !isAdmin) return { success: true, data: { removed: false } };

        const result = await removeGalleryBuildFromGuild(guildConfig.id, url);
        if (result.changed) {
            logger.info("[Gallery] build 404 retiré", {
                buildUrl: url,
                rows: result.rows,
                profiles: result.profiles,
            });
            revalidateGallerySurfaces(parsed.data.guildId);
        }
        return { success: true, data: { removed: result.changed } };
    } catch (error) {
        logger.error("[Gallery] prune dead build error:", { error });
        return { success: false, error: "Erreur serveur lors du nettoyage" };
    }
}

/**
 * Suppression manuelle d'un build de la galerie par un **admin** (ex. build supprimé sur
 * Dofusbook pendant que son WAF Cloudflare bloque toute vérification automatique).
 * Auth + RBAC fail-closed ; ne touche que la guilde résolue côté serveur.
 */
export async function adminDeleteGalleryBuild(
    guildId: string,
    buildUrl: string,
): Promise<ActionResponse<{ removed: boolean }>> {
    const parsed = PruneDeadBuildSchema.safeParse({ guildId, buildUrl });
    if (!parsed.success) return { success: false, error: "Paramètres invalides" };

    const user = await getUserContext(parsed.data.guildId);
    if (!user.isAuthenticated || (!user.isAdmin && !user.isSuperAdmin)) {
        return { success: false, error: "Réservé aux administrateurs" };
    }

    const limited = await rateLimit(`gallery-admin-delete:${user.id ?? "anon"}`, 20, 60_000);
    if (!limited.success) return { success: false, error: "Trop de requêtes — réessaie dans une minute." };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: parsed.data.guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const url = parsed.data.buildUrl.trim();
        const result = await removeGalleryBuildFromGuild(guildConfig.id, url);
        if (result.changed) {
            logger.info("[Gallery] build supprimé manuellement par admin", {
                buildUrl: url,
                rows: result.rows,
                profiles: result.profiles,
            });
            revalidateGallerySurfaces(parsed.data.guildId);
        }
        return { success: true, data: { removed: result.changed } };
    } catch (error) {
        logger.error("[Gallery] admin delete build error:", { error });
        return { success: false, error: "Erreur serveur lors de la suppression" };
    }
}

/**
 * Enregistre la **variante proposée par le joueur** sur un de ses builds.
 *
 * Pourquoi (demande user du 23/10/2026) : la variante (trophée/dofus/objet remplacé) doit être
 * **visible dans la galerie** par les autres membres, sans toucher au stuff Dofusbook d'origine.
 *
 * Persistance : `UserProfile.dofusBookLinks[].variants` (JSON) — **aucune migration**, et tous les
 * chemins de rafraîchissement Dofusbook font `{ ...link, previewData }`, donc la variante survit.
 *
 * Gardes : `getUserContext` (auth + membre), build **du profil courant** (isolation de la cible),
 * rate limit Redis, assainissement borné (`normalizeSavedVariants`).
 */
const SaveBuildVariantSchema = z.object({
    guildId: z.string().min(1).max(32),
    buildId: z.string().min(1).max(80),
    variants: z.unknown(),
});

/** Bornes du contexte de panoplies demandé par la miniature (16 slots d'équipement). */
const GetVariantItemSetsSchema = z.object({
    guildId: z.string().min(1).max(32),
    ankamaIds: z.array(z.number().int().positive().max(99_999_999)).min(1).max(64),
});

/**
 * 🔗 **Panoplies d'une variante**, demandées par la miniature elle-même.
 *
 * Pourquoi : la page peut être rendue **avant** la synchronisation des panoplies (cas réel du
 * 26/10/2026 : un `next dev` démarré avant le siphon servait un rendu sans référentiel). Sans
 * ce rattrapage, la variante affichait un refus alors que la donnée existait déjà en base.
 *
 * Lecture seule, bornée (64 ids), réservée aux membres de la guilde.
 */
export async function getVariantItemSets(
    rawGuildId: string,
    rawAnkamaIds: unknown,
): Promise<ActionResponse<VariantItemSets>> {
    const parsed = GetVariantItemSetsSchema.safeParse({ guildId: rawGuildId, ankamaIds: rawAnkamaIds });
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const user = await getUserContext(parsed.data.guildId);
    if (!user.isAuthenticated || !user.isMember) return { success: false, error: "Non autorisé" };

    const context = await resolveVariantItemSets(parsed.data.ankamaIds);
    if (!context) return { success: false, error: "Panoplies indisponibles" };

    return { success: true, data: context };
}

export async function saveBuildVariant(
    rawGuildId: string,
    rawBuildId: string,
    rawVariants: unknown,
): Promise<ActionResponse<{ variants: SavedVariant }>> {
    const parsed = SaveBuildVariantSchema.safeParse({
        guildId: rawGuildId,
        buildId: rawBuildId,
        variants: rawVariants,
    });
    if (!parsed.success) return { success: false, error: "Données invalides" };
    const { guildId, buildId } = parsed.data;

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember || !user.profileId) {
        return { success: false, error: "Non autorisé" };
    }

    const limited = await rateLimit(`gallery-variant:${user.profileId}`, 30, 60_000);
    if (!limited.success) return { success: false, error: "Trop d'enregistrements — réessaie dans une minute." };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profile = await db.userProfile.findFirst({
            where: { id: user.profileId, guildId: guildConfig.id },
            select: { id: true, dofusBookLinks: true },
        });
        if (!profile) return { success: false, error: "Profil introuvable" };

        const links = ((profile.dofusBookLinks as any[]) || []);
        const index = links.findIndex((link) => link?.id === buildId);
        if (index < 0) return { success: false, error: "Build introuvable" };

        const variants = normalizeSavedVariants(parsed.data.variants);
        /**
         * 🔒 **Légalité de la variante** (fail-closed) : slots/type d'objet, niveau ≤ build,
         * aucun doublon. Le client ne fait qu'afficher le refus — l'autorité est ici.
         * (Armes à deux mains, `criterions` et règles de panoplie : données absentes de
         * `GameItem`, lot séparé avec migration.)
         */
        const previewData = (links[index] as { previewData?: DofusbookPreviewData | null })?.previewData ?? null;
        const buildLevel = Number(previewData?.level);
        const decision = validateSavedVariants({
            baseItems: (previewData?.items ?? null) as Record<string, DofusbookItem | null> | null,
            variants,
            buildLevel: Number.isFinite(buildLevel) && buildLevel > 0 ? buildLevel : 200,
        });
        if (!decision.ok) {
            return { success: false, error: decision.violation.message };
        }

        /**
         * Règles **serveur** (fail-closed) qui exigent les données du catalogue :
         *  · une seule **Prysmaradite** (partage le 1ᵉʳ emplacement Dofus/Trophée) ;
         *  · **arme à deux mains** ⇒ pas de bouclier ;
         *  · **conditions d'objet** (`GameItem.conditions`, arbre DofusDude) évaluées sur le
         *    build effectif, sans l'apport propre de l'objet (Heaume Oplate : +1 PA mais PA < 12).
         * Les valeurs du client ne sont **jamais** utilisées : tout est relu en base par id Ankama.
         */
        const effective = effectiveSlotIds(
            (previewData?.items ?? null) as Record<string, DofusbookItem | null> | null,
            variants,
        );
        if (effective.length > 0) {
            const catalog = await db.gameItem.findMany({
                where: { ankamaId: { in: effective.map((entry) => entry.id) } },
                select: { ankamaId: true, typeName: true, conditions: true, twoHanded: true, itemSetId: true },
            });
            const byAnkamaId = new Map(catalog.map((item) => [item.ankamaId, item]));

            const prysmaradite = validatePrysmaraditeLimit(catalog.map((item) => item.typeName));
            if (!prysmaradite.ok) {
                return { success: false, error: prysmaradite.violation.message };
            }

            const weapon = effective.find((entry) => entry.slot === "ar");
            const hasShield = effective.some((entry) => entry.slot === "br");
            if (weapon && hasShield && byAnkamaId.get(weapon.id)?.twoHanded === true) {
                return {
                    success: false,
                    error: "Arme à deux mains : aucun bouclier ne peut être équipé en même temps.",
                };
            }

            // Panoplies **actives** : ≥ 2 pièces **distinctes** du même `itemSetId`.
            const piecesBySet = new Map<number, Set<number>>();
            for (const entry of effective) {
                const setId = Number(byAnkamaId.get(entry.id)?.itemSetId ?? -1);
                if (!Number.isInteger(setId) || setId <= 0) continue;
                const pieces = piecesBySet.get(setId) ?? new Set<number>();
                pieces.add(entry.id);
                piecesBySet.set(setId, pieces);
            }
            const activeSets = [...piecesBySet.values()].filter((pieces) => pieces.size >= 2).length;

            /**
             * 🔁 **Stats effectives** : les conditions sont évaluées sur le build **avec la
             * variante**, bonus de panoplie **recalculés** (jusqu'ici on évaluait sur les stats
             * du stuff d'origine — une approximation dès qu'une panoplie bougeait).
             * Fail-closed : contexte incohérent ou panoplie absente du référentiel ⇒ refus,
             * jamais une acceptation sur un total faux.
             */
            const byItem: Record<number, number> = {};
            for (const [ankamaId, info] of byAnkamaId) {
                const setId = Number(info.itemSetId ?? -1);
                if (Number.isInteger(setId) && setId > 0) byItem[ankamaId] = setId;
            }
            const setIds = [...new Set(Object.values(byItem))].slice(0, 64);
            const setRows = setIds.length > 0
                ? await db.gameItemSet.findMany({
                    where: { id: { in: setIds } },
                    select: { id: true, name: true, itemCount: true, tiers: true },
                })
                : [];
            const sets: Record<number, ItemSetData> = {};
            for (const row of setRows) {
                // Tableau **vide** = panoplie sans bonus (valide) ; pas un tableau = illisible ⇒ inconnue.
                if (!Array.isArray(row.tiers)) continue;
                sets[row.id] = { id: row.id, name: row.name, itemCount: row.itemCount, tiers: normalizeItemSetTiers(row.tiers) };
            }
            const effectiveBuild = previewData ? applyVariantsToBuild(previewData, variants, { sets, byItem }) : null;
            if (previewData && !effectiveBuild) {
                return { success: false, error: "Bonus de panoplie indisponibles pour ce build — variante refusée." };
            }

            const elements = effectiveBuild?.elements ?? previewData?.elements;
            const stats = effectiveBuild?.stats ?? previewData?.stats;
            const baseContext = {
                pa: Number(stats?.pa ?? 0),
                pm: Number(stats?.pm ?? 0),
                vit: Number(stats?.vit ?? 0),
                sa: Number(elements?.sa ?? 0),
                fo: Number(elements?.fo ?? 0),
                in: Number(elements?.in ?? 0),
                ch: Number(elements?.ch ?? 0),
                ag: Number(elements?.ag ?? 0),
                activeSets,
                level: Number.isFinite(buildLevel) && buildLevel > 0 ? buildLevel : 200,
            };

            for (const [slot, variant] of Object.entries(variants)) {
                const info = byAnkamaId.get(Number(variant.official || variant.id));
                if (!info?.conditions) continue;

                // Le candidat ne se compte pas lui-même dans PA/PM (règle du jeu).
                const own = (code: "pa" | "pm") =>
                    (variant.effects ?? [])
                        .filter((effect) => effect.code === code)
                        .reduce((sum, effect) => sum + Math.max(0, Number(effect.value ?? effect.max ?? 0)), 0);

                const evaluation = evaluateDofusConditions(info.conditions, {
                    ...baseContext,
                    pa: baseContext.pa - own("pa"),
                    pm: baseContext.pm - own("pm"),
                });

                if (!evaluation.ok) {
                    const reason = evaluation.unsupported.length > 0
                        ? `condition non vérifiable (${evaluation.unsupported.join(", ")})`
                        : `condition non remplie (${evaluation.failed.join(", ")})`;
                    return {
                        success: false,
                        error: `« ${variant.name} » (${slot}) — ${reason}.`,
                    };
                }
            }
        }

        const now = new Date().toISOString();
        const updatedLinks = links.map((link, i) =>
            i === index ? { ...link, variants, updatedAt: now } : link,
        );

        await db.userProfile.update({
            where: { id: profile.id },
            data: { dofusBookLinks: updatedLinks as any },
        });
        await upsertGalleryBuildFromLink(profile.id, guildConfig.id, updatedLinks[index], index, {
            updatedAt: new Date(now),
        }).catch(() => undefined);

        const { revalidatePath } = await import("next/cache");
        revalidatePath(`/dashboard/${guildId}/galerie-stuff`);
        revalidatePath(`/dashboard/${guildId}/profile`);

        return { success: true, data: { variants } };
    } catch (error) {
        logger.error("[saveBuildVariant] Erreur", { error });
        return { success: false, error: "Impossible d'enregistrer la variante" };
    }
}

/**
 * Paginated skin gallery.
 * Returns PAGE_SIZE (24) skins per page, filtered server-side.
 */
export async function getSkinGalleryPage(
    guildId: string,
    page: number = 1,
    searchQuery?: string,
    classFilter?: string,
    genderFilter?: string,
    sortBy: "newest" | "votes" = "newest"
): Promise<ActionResponse<GallerySkinPage>> {
    if (!guildId) return { success: false, error: "ID de guilde requis" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.canViewStuffGallery) {
        return { success: false, error: "Accès refusé" };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, skinGalleryChannelId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const offset = (page - 1) * PAGE_SIZE;

        // Build filtering conditions
        const where: Prisma.UserSkinWhereInput = {
            profile: {
                guildId: guildConfig.id,
                status: "ACTIVE"
            }
        };

        if (searchQuery) {
            where.OR = [
                { name: { contains: searchQuery, mode: 'insensitive' } },
                { profile: { pseudoDofus: { contains: searchQuery, mode: 'insensitive' } } },
                { profile: { discordNickname: { contains: searchQuery, mode: 'insensitive' } } }
            ];
        }

        // Advanced filter for Barbofus skins (metadata-based)
        if (classFilter || genderFilter) {
            // Note: Handle legacy values (Homme, Femme, symbols) for robust filtering
            const genderValues = genderFilter === "M" 
                ? ["M", "Homme", "♂", "Mâle"]
                : ["F", "Femme", "♀", "Femelle"];

            const conditions: Prisma.UserSkinWhereInput[] = [];

            if (classFilter) {
                const targetClass = DOFUS_CLASSES.find(c => c.icon.includes(`/${classFilter}.png`));
                const classValues = [classFilter];
                if (targetClass) classValues.push(targetClass.name);

                conditions.push({ 
                    OR: classValues.map(v => ({ metadata: { path: ["class"], equals: v } }))
                });
            }

            if (genderFilter) {
                conditions.push({ 
                    OR: genderValues.map(v => ({ metadata: { path: ["gender"], equals: v } }))
                });
            }

            if (conditions.length > 0) {
                where.AND = conditions;
            }
        }


        const [skins, total] = await Promise.all([
            db.userSkin.findMany({
                where,
                include: {
                    profile: {
                        select: {
                            id: true,
                            pseudoDofus: true,
                            discordNickname: true,
                            user: { select: { name: true, image: true } }
                        }
                    },
                    _count: {
                        select: { votes: true }
                    },
                    votes: {
                        where: { userId: user.id },
                        take: 1
                    }
                },
                orderBy: sortBy === "votes" ? { votes: { _count: 'desc' } } : { createdAt: 'desc' },
                skip: offset,
                take: PAGE_SIZE
            }),
            db.userSkin.count({ where })
        ]);

        /**
         * Équipements des skins → **base locale `GameItem`** : icône officielle locale (sans
         * hotlink Barbofus), niveau, type et lien fiche Encyclopédie quand l'objet existe.
         */
        const equipmentNames = [...new Set(
            skins.flatMap((s) =>
                Array.isArray(s.equipment)
                    ? (s.equipment as Array<{ name?: string }>).map((eq) => String(eq?.name || "").trim()).filter(Boolean)
                    : [],
            ),
        )].slice(0, 200);
        const localItems = equipmentNames.length > 0
            ? await db.gameItem.findMany({
                where: { name: { in: equipmentNames } },
                select: { ankamaId: true, name: true, typeName: true, level: true, updatedAt: true },
            })
            : [];
        const localByName = new Map(localItems.map((item) => [item.name.toLowerCase(), item]));

        const mappedSkins: GallerySkin[] = skins.map((s) => {
            const equipment = Array.isArray(s.equipment)
                ? (s.equipment as Array<Record<string, unknown>>).map((eq) => {
                    const name = String(eq?.name || "");
                    const local = localByName.get(name.toLowerCase());
                    if (!local) return eq;
                    return {
                        ...eq,
                        local: {
                            ankamaId: local.ankamaId,
                            typeName: local.typeName,
                            level: local.level,
                            iconUrl: resolveLocalItemIconUrl(local.ankamaId, local.updatedAt),
                            href: `/dashboard/${guildId}/ressources/encyclopedie/${local.ankamaId}`,
                        },
                    };
                })
                : s.equipment;
            return {
                id: s.id,
                name: s.name,
                url: s.url,
                provider: s.provider,
                thumbnailUrl: s.thumbnailUrl,
                equipment,
                colors: s.colors,
                metadata: s.metadata,
                author: {
                    id: s.profile.id,
                    name: getGameDisplayName(s.profile),
                    image: s.profile.user.image,
                },
                votesCount: s._count.votes,
                hasVoted: s.votes.length > 0,
                createdAt: s.createdAt,
            };
        });

        const hasMore = offset + PAGE_SIZE < total;

        return {
            success: true,
            data: {
                skins: mappedSkins,
                total,
                hasMore,
                nextPage: hasMore ? page + 1 : null,
                isDiscordShareConfigured: !!guildConfig.skinGalleryChannelId
            }
        };
    } catch (error) {
        logger.error("Get Skin Gallery Page Error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Toggle vote for a skin in the gallery.
 */
export async function toggleSkinVote(guildId: string, skinId: string): Promise<ActionResponse<{ voted: boolean }>> {
    if (!guildId || !skinId) return { success: false, error: "Paramètres invalides" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.id) {
        return { success: false, error: "Vous devez être connecté pour voter" };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const existingVote = await db.skinVote.findUnique({
            where: {
                skinId_userId: {
                    skinId,
                    userId: user.id
                }
            }
        });

        if (existingVote) {
            await db.skinVote.delete({ where: { id: existingVote.id } });
            return { success: true, data: { voted: false } };
        } else {
            await db.skinVote.create({
                data: {
                    skinId,
                    userId: user.id,
                    guildId: guildConfig.id
                }
            });
            return { success: true, data: { voted: true } };
        }
    } catch (error) {
        logger.error("Toggle Skin Vote Error:", { error });
        return { success: false, error: "Erreur serveur lors du vote" };
    }
}

/**
 * Share a gallery item (Stuff or Skin) to Discord.
 * Enforces rate limiting and handles Forum vs Text channels.
 */
export async function shareGalleryItemOnDiscord(
    guildId: string,
    itemId: string,
    type: "STUFF" | "SKIN",
    authorProfileId?: string
): Promise<ActionResponse> {
    if (!guildId || !itemId) return { success: false, error: "Paramètres invalides" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.id || !user.profileId) {
        return { success: false, error: "Vous devez être connecté pour partager" };
    }

    let embedImage: string | undefined = undefined;
    const appUrl = getAppBaseUrl();
    try {
        const { fetchChannel, sendChannelMessage, createForumPost } = await import("@/server/discord");

        // 1. Fetch SHARER Profile and check Rate Limit
        const sharerProfile = await db.userProfile.findUnique({
            where: { id: user.profileId },
            select: { id: true, lastGalleryShareAt: true, pseudoDofus: true, discordNickname: true }
        });

        if (!sharerProfile) return { success: false, error: "Profil introuvable" };

        const COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes
        if (sharerProfile.lastGalleryShareAt) {
            const elapsed = Date.now() - sharerProfile.lastGalleryShareAt.getTime();
            if (elapsed < COOLDOWN_MS) {
                const remainingSeconds = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
                const minutes = Math.floor(remainingSeconds / 60);
                const seconds = remainingSeconds % 60;
                return { 
                    success: false, 
                    error: `Anti-spam : veuillez patienter ${minutes > 0 ? `${minutes}m ` : ""}${seconds}s.` 
                };
            }
        }

        // 2. Fetch Guild Config for Channels
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { skinGalleryChannelId: true, stuffGalleryChannelId: true, id: true }
        });

        const channelId = type === "STUFF" ? guildConfig?.stuffGalleryChannelId : guildConfig?.skinGalleryChannelId;
        if (!channelId) return { success: false, error: "Le salon de partage n'est pas configuré pour cette guilde." };

        // 3. Fetch Item Details
        let embedTitle = "";
        let embedDescription = "";
        let embedThumbnail = "";
        let embedUrl = "";
        const fields: any[] = [];
        let components: any[] | undefined;
        let itemName = "";
        let authorName = "Un membre";

        if (type === "STUFF") {
            // Find build globally in the guild if authorProfileId is known
            let build: any = null;
            let targetProfileId = authorProfileId;
            let authorClasse: string | null = null;

            if (authorProfileId) {
                const profile = await db.userProfile.findFirst({
                    where: { id: authorProfileId, ...(guildConfig?.id ? { guildId: guildConfig.id } : {}) },
                    select: { dofusBookLinks: true, pseudoDofus: true, discordNickname: true, classe: true }
                });
                build = (profile?.dofusBookLinks as any[])?.find(b => b.id === itemId);
                authorName = profile?.pseudoDofus || profile?.discordNickname || authorName;
                authorClasse = profile?.classe || null;
            } else {
                // Fallback search in all guild profiles (Active)
                const profiles = await db.userProfile.findMany({
                    where: { guildId: guildConfig?.id, status: 'ACTIVE' },
                    select: { id: true, dofusBookLinks: true, pseudoDofus: true, discordNickname: true, classe: true }
                });
                for (const p of profiles) {
                    const b = (p.dofusBookLinks as any[])?.find(x => x.id === itemId);
                    if (b) {
                        build = b;
                        authorName = p.pseudoDofus || p.discordNickname || authorName;
                        authorClasse = p.classe || null;
                        targetProfileId = p.id;
                        break;
                    }
                }
            }
            if (!build) return { success: false, error: "Build introuvable" };

            // Opportunistic Auto-Bake: If previewData is missing or empty, fetch it live before sending to Discord
            if (!build.previewData || !build.previewData.stats) {
                try {
                    const { getDofusbookPreview } = await import("./dofusbook-actions");
                    const previewRes = await getDofusbookPreview(build.url);
                    if (previewRes.success && previewRes.data) {
                        build.previewData = previewRes.data;

                        // Save updated previewData back to user profile asynchronously
                        if (targetProfileId) {
                            const profileObj = await db.userProfile.findFirst({
                                where: { id: targetProfileId, ...(guildConfig?.id ? { guildId: guildConfig.id } : {}) },
                                select: { id: true, dofusBookLinks: true }
                            });
                            const updatedLinks = ((profileObj?.dofusBookLinks as any[]) || []).map(l =>
                                l.id === build.id ? { ...l, previewData: previewRes.data, source: "dofusbook" } : l
                            );
                            if (profileObj) {
                                await db.userProfile.updateMany({
                                    where: { id: profileObj.id, ...(guildConfig?.id ? { guildId: guildConfig.id } : {}) },
                                    data: { dofusBookLinks: updatedLinks as any }
                                }).catch(() => {});
                            }
                            const autoBakedIndex = updatedLinks.findIndex((l) => l?.url === build.url);
                            if (guildConfig?.id && autoBakedIndex >= 0) {
                                await upsertGalleryBuildFromLink(targetProfileId, guildConfig.id, updatedLinks[autoBakedIndex], autoBakedIndex, {
                                    lastSyncedAt: new Date(),
                                }).catch(() => undefined);
                            }
                        }
                    }
                } catch {
                    // Ignore error, fallback to stored build info
                }
            }

            itemName = build.name;
            /**
             * **Variante** (arbitrage du 23/10/2026) : l'embed montre les stats **effectives** et
             * un tag explicite. Une seule règle (`resolveVariantPreview`) avec l'image OG — et pas
             * de tag si le calcul a échoué (fail-closed).
             */
            const variantView = await resolveVariantPreview(build.previewData, build.variants);
            const pd = variantView.preview;
            const resolvedClassNum = canonicalClassId(
                pd?.classId ??
                build.classId ??
                build.class ??
                authorClasse
            ) || undefined;
            const classInfo = resolvedClassNum ? getDofusClassByDofusbookId(resolvedClassNum) : undefined;
            const className = pd?.className || classInfo?.name || (resolvedClassNum ? getClassName(resolvedClassNum) : "");
            const levelStr = pd?.level ? ` · Niv. ${pd.level}` : "";

            // Embed minimal façon Duffus : titre, 2 champs max, image 1200×675, bouton lien.
            embedTitle = `${build.name}${className ? ` (${className}${levelStr})` : ""}${variantView.variantApplied ? " · Variante" : ""}`;
            embedDescription = `Build partagé par **${authorName}**.`;
            embedUrl = build.url;
            const version = build.updatedAt ? new Date(build.updatedAt).getTime() : 0;
            embedImage = `${appUrl}/api/og/build/${build.id}?v=3${version ? `&t=${version}` : ""}`;

            if (variantView.variantApplied) {
                const replaced = describeSavedVariants(variantView.variants, build.previewData?.items);
                const lines = replaced
                    .slice(0, 4)
                    .map((entry) => `• **${entry.slotLabel}** : ${entry.originalName ?? "—"} → ${entry.name}`);
                if (replaced.length > 4) lines.push(`… et ${replaced.length - 4} autre(s)`);
                fields.push({
                    name: "Variante proposée",
                    value: lines.length > 0 ? lines.join("\n") : "Aucun objet remplacé",
                    inline: false,
                });
            }

            if (pd?.stats) {
                const { pa = 6, pm = 3, po = 0, cc = 0, so = 0 } = pd.stats;
                const parts: string[] = [`**${pa}** PA`, `**${pm}** PM`, `**${po}** PO`];
                const elements = pd.elements;
                if (elements) {
                    const mains: Array<[keyof NonNullable<typeof elements>, string]> = [
                        ["fo", "FOR"], ["in", "INT"], ["ch", "CHA"], ["ag", "AGI"],
                    ];
                    let bestLabel = "";
                    let bestValue = 0;
                    for (const [key, label] of mains) {
                        const value = Number(elements[key]) || 0;
                        if (value > bestValue) { bestValue = value; bestLabel = label; }
                    }
                    if (bestLabel && bestValue > 0) parts.push(`**${bestValue.toLocaleString("fr-FR")}** ${bestLabel}`);
                }
                if (cc > 0) parts.push(`**${cc} %** Crit`);
                else if (so > 0) parts.push(`**${so}** Soin`);
                fields.push({
                    name: "Caractéristiques",
                    value: parts.join(" · "),
                    inline: false,
                });
            }

            components = [{
                type: 1,
                components: [{
                    type: 2,
                    style: 5,
                    label: "Voir sur Dofusbook",
                    url: build.url,
                }],
            }];
        } else {
            // Fetch skin from DB with Guild isolation
            const skin = await db.userSkin.findFirst({
                where: {
                    id: itemId,
                    profile: { guildId: guildConfig?.id }
                },
                include: { profile: { select: { pseudoDofus: true, discordNickname: true } } }
            });
            if (!skin) return { success: false, error: "Skin introuvable" };

            // --- OPPORTUNISTIC RE-SCRAPE ---
            if (!skin.thumbnailUrl || !skin.thumbnailUrl.trim() || (!skin.thumbnailUrl.startsWith("http://") && !skin.thumbnailUrl.startsWith("https://") && !skin.thumbnailUrl.startsWith("//"))) {
                try {
                    const { scrapeSkinMetadata } = await import("./skin-actions");
                    const freshData = await scrapeSkinMetadata(skin.url);
                    if (freshData.thumbnailUrl) {
                        await db.userSkin.update({
                            where: { id: skin.id },
                            data: { thumbnailUrl: freshData.thumbnailUrl }
                        }).catch(() => {});
                        skin.thumbnailUrl = freshData.thumbnailUrl;
                    }
                } catch {
                    // Scrape failed, continue with no image
                }
            }

            itemName = skin.name;
            authorName = skin.profile.pseudoDofus || skin.profile.discordNickname || authorName;
            embedTitle = `Skin : ${skin.name}`;
            embedUrl = skin.url;
            embedDescription = `Look partagé par **${authorName}**.`;

            const rawImage = skin.thumbnailUrl?.trim();
            if (rawImage) {
                embedImage = resolveDiscordImage(rawImage, skin.url);
            } else {
                embedImage = undefined;
            }

            const skinClassRaw = (skin.metadata as any)?.class;
            if (skinClassRaw) {
                const classData = DOFUS_CLASSES.find(c => {
                    const match = c.icon.match(/\/(\d+)\.png$/);
                    return match && match[1] === String(skinClassRaw);
                });
                fields.push({ name: "Classe", value: classData ? classData.name : String(skinClassRaw), inline: true });
            }
            if ((skin.metadata as any)?.gender) {
                fields.push({ name: "Sexe", value: String((skin.metadata as any).gender), inline: true });
            }

            components = [{
                type: 1,
                components: [{
                    type: 2,
                    style: 5,
                    label: "Voir la source",
                    url: skin.url,
                }],
            }];
        }

        // 4. Determine Channel Type and Send
        const channelInfo = await fetchChannel(channelId);
        if (!channelInfo) return { success: false, error: "Impossible de joindre le salon Discord." };

        const embedOptions = {
            embedTitle,
            embedDescription,
            embedUrl,
            embedThumbnail,
            embedImage,
            embedColor: 0x3f6a5c,
            fields,
            components,
            embedFooter: "Partagé depuis SigilOS",
        };

        let shareResult: any = null;
        try {
            if (channelInfo.type === 15) {
                // FORUM
                shareResult = await createForumPost(channelId, itemName, type === "STUFF" ? "Partage de build" : "Partage de look", embedOptions);
            } else {
                // TEXT CHANNEL
                shareResult = await sendChannelMessage(channelId, "", embedOptions);
            }
            logger.info(`[Gallery Share] Success: ${type} ${itemId} shared on channel ${channelId}. Result ID: ${channelInfo.type === 15 ? shareResult?.messageId : shareResult}`);
        } catch (discordError) {
            logger.error("[Gallery Share] Discord API Error:", { discordError });
            return { success: false, error: "Le salon Discord a refusé le message ou est mal configuré." };
        }

        // 5. Update last share time and SAVE discordMessageId
        const messageId = channelInfo.type === 15 ? shareResult?.messageId : shareResult;
        
        // Safety check to avoid Prisma errors if messageId is somehow weird
        if (!messageId || typeof messageId !== 'string') {
            logger.warn("[Gallery Share] No valid messageId returned from Discord, skipped DB link save.");
        }
        
        if (type === "STUFF") {
            // Find and update the JSON entry
            const profile = await db.userProfile.findUnique({
                where: { id: user.profileId },
                select: { dofusBookLinks: true }
            });
            const links = (profile?.dofusBookLinks as any[]) || [];
            const updatedLinks = links.map(l => l.id === itemId ? { ...l, discordMessageId: messageId } : l);
            
            await db.userProfile.update({
                where: { id: user.profileId },
                data: { 
                    dofusBookLinks: updatedLinks as any,
                    lastGalleryShareAt: new Date() 
                }
            });
            if (guildConfig?.id && messageId) {
                await setGalleryBuildDiscordMessageId(guildConfig.id, itemId, messageId).catch(() => undefined);
            }
        } else {
            // Update the column in UserSkin
            await db.userSkin.update({
                where: { id: itemId },
                data: { discordMessageId: messageId }
            });
            
            await db.userProfile.update({
                where: { id: user.profileId },
                data: { lastGalleryShareAt: new Date() }
            });
        }

        revalidatePath(`/dashboard/${guildId}/galerie-stuff`);

        return { success: true };
    } catch (error) {
        logger.error("Share Gallery Item Error:", { error });
        return { success: false, error: "Erreur lors du partage sur Discord" };
    }
}

/**
 * Sync deletion from Discord to Dashboard
 * Triggered by MESSAGE_DELETE webhook
 */
export async function handleDiscordGalleryDelete(discordGuildId: string, discordMessageId: string): Promise<void> {
    try {
        // 🔒 Scopé guilde : résout d'abord la guilde interne, puis ne touche que ses rows.
        const deleteGuild = await db.guildConfig.findUnique({
            where: { discordGuildId },
            select: { id: true },
        });
        if (!deleteGuild) return;

        // 1. Try to find and delete in UserSkin
        const skin = await db.userSkin.findFirst({
            where: { discordMessageId, profile: { guildId: deleteGuild.id } },
            select: { id: true }
        });

        if (skin) {
            await db.userSkin.delete({ where: { id: skin.id } });
            logger.info(`[Gallery Sync] Deleted skin ${skin.id} after Discord message deletion`);
            revalidatePath(`/dashboard/${discordGuildId}/galerie-stuff`);
            return;
        }

        // 2. Try to find in UserProfile (JSON dofusBookLinks)
        // Guild déjà résolue en `deleteGuild` (scopé, fail-closed).
        const guild = deleteGuild;

        // Fetch all active profiles in the guild
        const profiles = await db.userProfile.findMany({
            where: { guildId: guild.id },
            select: { id: true, dofusBookLinks: true }
        });

        for (const profile of profiles) {
            const links = (profile.dofusBookLinks as any[]) || [];
            const found = links.find(l => l.discordMessageId === discordMessageId);
            if (found) {
                const updatedLinks = links.filter(l => l.discordMessageId !== discordMessageId);
                await db.userProfile.update({
                    where: { id: profile.id },
                    data: { dofusBookLinks: updatedLinks as any }
                });
                await deleteGalleryBuildByDiscordMessage(guild.id, discordMessageId).catch(() => undefined);
                logger.info(`[Gallery Sync] Removed stuff link from profile ${profile.id} after Discord message deletion`);
                revalidatePath(`/dashboard/${discordGuildId}/galerie-stuff`);
                return;
            }
        }
    } catch (error) {
        logger.error("[Gallery Sync] Deletion sync error:", { error });
    }
}
