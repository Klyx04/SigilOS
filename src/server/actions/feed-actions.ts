// src/server/actions/feed-actions.ts
"use server";

import { db } from "@/lib/prisma";
import { getUserContext } from "./user-actions";
import { fetchDofusNews, fetchTwitchLiveStreams, fetchYouTubeLatestVideos, fetchDPLNNews, ExtractedContent } from "@/lib/feed-aggregators";
import { FEED_CACHE_PURGE_WHERE, dedupeFeedCacheRows } from "@/lib/feed-cache";
import { logger } from "@/lib/logger";
import { revalidatePath } from "next/cache";
import { redis } from "@/lib/redis";
import { rateLimit } from "@/lib/ratelimit";
import { LIVE_SNAPSHOT_KEY, liveAvatarKey, normalizeTwitchLogin } from "@/lib/live-notify";

const CACHE_MINUTES = 15;
/** Rafraîchissement forcé : 4 fetch externes par clic → plafond resserré. */
const FORCE_REFRESH_RATE_LIMIT = 5;
const FORCE_REFRESH_RATE_WINDOW_MS = 10 * 60_000;

// #29 — « non lu » fiable du feed RSS.
// Les flux utilisent des dates pseudo-chronologiques (Date.now() - idx*60000)
// qui changent à chaque refresh → l'ancien comptage (published > lastFeedViewedAt)
// restait toujours > 0 même après lecture. On track maintenant les URLs déjà vues
// par utilisateur dans un set Redis (TTL 30j) → stable quel que soit le refresh.
const FEED_SEEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 jours
const FEED_SEEN_KEY = (userId: string) => `feed:seen:${userId}`;

async function computeFeedUnread(userId: string, items: { url: string }[]): Promise<number> {
    try {
        if (redis.status !== "ready") {
            // Fallback (Redis down) : ancien comportement basé sur lastFeedViewedAt.
            const rawUser = await db.user.findUnique({ where: { id: userId } });
            // @ts-ignore
            const lastSeen = rawUser?.lastFeedViewedAt || new Date(0);
            return items.filter((item: any) => item.published > lastSeen).length;
        }
        const seen = await redis.smembers(FEED_SEEN_KEY(userId));
        const seenSet = new Set(seen);
        return items.filter((item) => !seenSet.has(item.url)).length;
    } catch (error) {
        logger.error("Failed to compute feed unread", { error: (error as Error).message, userId });
        return 0;
    }
}

async function persistFeedSeen(userId: string, urls: string[]): Promise<void> {
    try {
        if (redis.status !== "ready") {
            await db.user.update({
                where: { id: userId },
                // @ts-ignore
                data: { lastFeedViewedAt: new Date() }
            });
            return;
        }
        const key = FEED_SEEN_KEY(userId);
        if (urls.length > 0) {
            await redis.sadd(key, ...urls);
        }
        await redis.expire(key, FEED_SEEN_TTL_SECONDS);
    } catch (error) {
        logger.error("Failed to persist feed seen", { error: (error as Error).message, userId });
    }
}

// The creators we want to track
const TWITCH_HANDLES = ["huzounet", "skyziotv", "laniyelle", "barbe___douce", "sapeuh", "liche"];
const YOUTUBE_HANDLES = ["@Huzounet", "@Skyzio", "@Laniyelle", "@BarbeDouce-YT", "@SAPEUH1", "@Liche_fr"];

/**
 * Gets the aggregated feed of Dofus Content (News, YouTube, Twitch).
 * Uses a "Lazy Pull" strategy: only fetches external APIs if the cache is older than 15 mins.
 */
export async function getAggregatedFeed(guildId: string, forceRefresh = false) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Unauthorized" };
    if (!ctx.isMember) return { success: false, error: "Forbidden: Member access required" };

    if (forceRefresh) {
        const limited = await rateLimit(
            `feed:force-refresh:${ctx.id ?? "anon"}:${guildId}`,
            FORCE_REFRESH_RATE_LIMIT,
            FORCE_REFRESH_RATE_WINDOW_MS
        );
        if (!limited.success) {
            logger.warn("Feed force refresh rate limited", { guildId });
            return { success: false, error: "Trop de rafraîchissements. Réessaie dans quelques minutes." };
        }
    }

    try {
        // Find internal guild ID
        let targetId = guildId;
        if (guildId.length > 15) {
            const guild = await db.guildConfig.findUnique({ where: { discordGuildId: guildId }, select: { id: true } });
            if (guild) targetId = guild.id;
        }

        // Fetch dynamic creators from DB
        const dbCreators = await (db as any).contentCreator.findMany({
            where: { guildId: targetId }
        });

        const twitchHandles = (dbCreators as any[]).filter(c => c.twitch).map(c => {
            const handle = c.handle || c.twitch?.split('/').pop();
            return handle?.toLowerCase();
        }).filter(Boolean) as string[];

        const youtubeHandles = (dbCreators as any[]).filter(c => c.youtube).map(c => {
            if (c.handle?.startsWith('@')) return c.handle;
            const handle = c.youtube?.split('/').pop();
            return handle?.startsWith('@') ? handle : `@${handle}`;
        }).filter(id => id && id !== '@') as string[];

        // @ts-ignore
        const newestCacheEntry = await db.contentCache.findFirst({
            where: { creatorId: { in: ["Ankama", "DPLN"] } },
            orderBy: { fetchedAt: 'desc' }
        });

        const now = new Date();
        const cacheLimit = CACHE_MINUTES * 60 * 1000;
        const needsRefresh = forceRefresh || !newestCacheEntry ||
            (now.getTime() - newestCacheEntry.fetchedAt.getTime() > cacheLimit);

        if (needsRefresh) {
            logger.info("Content cache stale, lazy-pulling fresh data...", { guildId, twitchHandles, youtubeHandles });

            // Fetch everything in parallel
            const [news, streams, videos, dpln] = await Promise.all([
                fetchDofusNews(),
                fetchTwitchLiveStreams(twitchHandles.length > 0 ? twitchHandles : ["huzounet"]),
                fetchYouTubeLatestVideos(youtubeHandles.length > 0 ? youtubeHandles : ["@Huzounet"]),
                fetchDPLNNews()
            ]);

            const allContent: ExtractedContent[] = [...news, ...streams, ...videos, ...dpln];

            // Update Database (purge + réinsertion en **lot**)
            if (allContent.length > 0) {
                // Le cache du feed est une **image** : on purge les familles dont le feed
                // est propriétaire (règle unique `FEED_CACHE_PURGE_WHERE`), puis on
                // réinsère un lot dédupliqué en **une** écriture.
                //
                // Correctif du 22/10/2026 (Sentry `JAVASCRIPT-NEXTJS-24`) : l'ancien code
                // purgeait TWITCH / Ankama / DPLN mais **pas** YouTube, puis faisait un
                // `upsert` par contenu (`Promise.all`, 1 requête par ligne). YouTube sort
                // donc de la purge, et l'écriture redevient un seul `INSERT` idempotent.
                // @ts-ignore
                await db.contentCache.deleteMany({ where: FEED_CACHE_PURGE_WHERE });

                // `createMany` refuse deux lignes de même clé dans la même instruction :
                // la déduplication est faite par la règle pure, pas par la base.
                // @ts-ignore
                await db.contentCache.createMany({
                    data: dedupeFeedCacheRows(allContent).map((item) => ({
                        type: item.type,
                        creatorId: item.creatorId,
                        title: item.title,
                        url: item.url,
                        thumbnail: item.thumbnail,
                        description: item.description || null,
                        published: item.published,
                        fetchedAt: now,
                    })),
                    skipDuplicates: true,
                });
            }
        }

        // 2. Fetch the current fresh feed from the database
        // We limit to the newest 30 items
        // @ts-ignore
        const feed = await db.contentCache.findMany({
            orderBy: { published: 'desc' },
            take: 30
        });

        // Calculate "unread" items (#29 — basé sur les URLs vues, pas les dates pseudo-chrono)
        const unreadCount = await computeFeedUnread(ctx.id!, feed as { url: string }[]);

        return {
            success: true,
            data: feed,
            unreadCount
        };

    } catch (error) {
        logger.error("Failed to get aggregated feed", { error: (error as Error).message, guildId });
        return { success: false, error: "Internal Server Error" };
    }
}

/**
 * Gets currently live streamers from the cache.
 *
 * 📌 02/11/2026 — deux sources, dans cet ordre :
 * 1. l'**instantané du cron** (`live:snapshot`, 15 min) : c'est lui qui porte la photo de profil,
 *    le jeu et le nombre de spectateurs, et il ne dépend d'aucune visite ;
 * 2. le **cache de feed** (`ContentCache`), historique, si le cron n'a pas encore tourné.
 * L'avatar de repli vient de `live:avatar:<login>` (écrit par le cron) — plus jamais la
 * miniature du stream, qui n'est pas un visage.
 */
export async function getLiveStreamers(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Unauthorized" };
    if (!ctx.isMember) return { success: false, error: "Forbidden: Member access required" };

    try {
        const rawSnapshot = await redis.get(LIVE_SNAPSHOT_KEY).catch(() => null);
        if (rawSnapshot) {
            try {
                const snapshot = JSON.parse(rawSnapshot) as Array<{
                    login?: string;
                    displayName?: string;
                    title?: string;
                    gameName?: string | null;
                    viewers?: number;
                    avatarUrl?: string | null;
                    url?: string;
                }>;
                const lives = snapshot
                    .filter((item) => Boolean(item?.url))
                    .map((item) => ({
                        creatorId: item.displayName || item.login || "Créateur",
                        url: item.url as string,
                        title: item.title || "En direct",
                        avatarUrl: item.avatarUrl ?? null,
                        gameName: item.gameName ?? null,
                        viewers: typeof item.viewers === "number" ? item.viewers : null,
                        platform: "TWITCH" as const,
                        login: item.login ?? null,
                    }));
                return { success: true, data: lives };
            } catch {
                // Instantané illisible : on retombe sur le cache de feed.
            }
        }

        // @ts-ignore
        const live = await db.contentCache.findMany({
            where: { type: "TWITCH" },
            select: { creatorId: true, url: true, title: true, thumbnail: true }
        });

        const avatars = await Promise.all(
            live.map((item: any) => redis.get(liveAvatarKey(item.creatorId)).catch(() => null))
        );

        return { success: true, data: live.map((l: any, index: number) => ({
            creatorId: l.creatorId,
            url: l.url,
            title: l.title,
            avatarUrl: avatars[index] || null,
            gameName: null,
            viewers: null,
            platform: "TWITCH",
            login: normalizeTwitchLogin(l.creatorId),
        })) };
    } catch (error) {
        logger.error("Failed to get live streamers", { error: (error as Error).message, guildId });
        return { success: false, error: "Internal Server Error" };
    }
}

/**
 * Marks the feed as read for the current user.
 */
export async function markFeedAsRead(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Unauthorized" };
    if (!ctx.isMember) return { success: false, error: "Forbidden: Member access required" };

    try {
        // #29 — marquer les items actuels du feed comme vus (set Redis, TTL 30j).
        // @ts-ignore
        const feed = await db.contentCache.findMany({
            orderBy: { published: 'desc' },
            take: 30,
        });
        await persistFeedSeen(ctx.id!, feed.map((item: any) => item.url));

        revalidatePath(`/dashboard/${guildId}`);

        return { success: true };
    } catch (error) {
        logger.error("Failed to mark feed as read", { error: (error as Error).message, guildId });
        return { success: false, error: "Internal Server Error" };
    }
}
