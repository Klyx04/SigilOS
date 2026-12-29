/**
 * SigilOS — Stuff Refresh Worker (Galerie Stuff)
 * ============================================================
 * Rafraîchit en arrière-plan les builds de la galerie dont `nextRefreshAt` est dû.
 *
 * Respect de Dofusbook et du worker Cloudflare :
 *  1. budget global configurable par run (`STUFF_REFRESH_MAX_PER_RUN`, défaut 20) ;
 *  2. plafond par guilde (`STUFF_REFRESH_MAX_PER_GUILD`, défaut 5) + équité par guilde ;
 *  3. séquentiel, 1 requête / 2–4 s + jitter (`STUFF_REFRESH_MIN_DELAY_MS` / `MAX`) ;
 *  4. jamais de `force` en auto (route serveur protégée par `X-SigilOS-Key`) ;
 *  5. single-flight Redis (run global + build) : deux runs ne martèlent pas la même chose ;
 *  6. disjoncteur partagé `dofusbook-guard` : sur 403/429/5xx, pause immédiate ;
 *  7. backoff exponentiel borné (30 min → 24 h) sur erreur, sans perdre le build ;
 *  8. `lastSyncedAt` / `nextRefreshAt` (TTL 7/14/30 j selon votes) / `syncStatus` / `syncAttempts`.
 *
 * Planification : toutes les 15 min (Job Scheduler BullMQ), chargé par `metamob-worker.ts`.
 */

import "dotenv/config";
import { Worker, Job } from "bullmq";
import { defaultQueueOptions } from "../lib/queue/metamob-queue";
import { STUFF_REFRESH_QUEUE_NAME, stuffRefreshQueue } from "../lib/queue/stuff-refresh-queue";
import { STUFF_REFRESH_CRON_SCHEDULERS, ensureCronSchedulers } from "../lib/queue/cron-schedulers";
import { Prisma } from "@prisma/client";
import { db } from "../lib/prisma";
import { redis } from "../lib/redis";
import { logger } from "../lib/logger";
import { isDofusbookBlockResponse, processDofusbookRawData } from "../lib/dofusbook-utils";
import { isDofusbookBreakerOpen, openDofusbookBreaker } from "../lib/dofusbook-guard";
import { computeNextRefreshAt, galleryBuildExternalId, parseDofusbookIdFromUrl } from "../lib/gallery-build-mappers";
import {
    computeRefreshBackoffMs,
    pickFairRefreshBatch,
    randomRefreshDelayMs,
} from "../lib/stuff-refresh-policy";

const GLOBAL_LOCK_KEY = "gallery:refresh:run-lock";
const BUILD_LOCK_PREFIX = "gallery:refresh:build:";
const GLOBAL_LOCK_TTL_SECONDS = 900;
const BUILD_LOCK_TTL_SECONDS = 180;

function envInt(name: string, fallback: number): number {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RefreshableBuild {
    id: string;
    guildId: string;
    profileId: string;
    buildId: string;
    url: string;
    dofusbookId: string | null;
    previewData: unknown;
    votesCount: number;
    updatedAt: Date;
    nextRefreshAt: Date | null;
    syncAttempts: number;
}

interface RefreshSummary {
    attempted: number;
    updated: number;
    unchanged: number;
    errors: number;
    skipped: number;
    /** Builds supprimés sur Dofusbook (404) : retirés de la galerie ET du profil. */
    removed: number;
    breaker: boolean;
    aborted: boolean;
    reason?: string;
}

type FetchResult =
    | { ok: true; raw: unknown }
    | { ok: false; blocked?: boolean; notFound?: boolean; error: string };

async function fetchRawFromWorker(buildId: string): Promise<FetchResult> {
    const baseUrl = process.env.DOFUSBOOK_CF_WORKER_URL;
    const secret = process.env.DOFUSBOOK_WORKER_SECRET;
    if (!baseUrl || !secret) {
        return { ok: false, error: "config" };
    }
    let response: Response;
    try {
        response = await fetch(`${baseUrl.replace(/\/$/, "")}/${encodeURIComponent(buildId)}`, {
            headers: {
                Accept: "application/json",
                "X-SigilOS-Key": secret,
            },
            signal: AbortSignal.timeout(15_000),
        });
    } catch (error) {
        return { ok: false, error: `network:${error instanceof Error ? error.message : "unknown"}` };
    }

    const text = await response.text().catch(() => "");
    if (!response.ok) {
        const blocked = isDofusbookBlockResponse(response.status, response.headers.get("content-type"), text);
        if (blocked) return { ok: false, blocked: true, error: `http:${response.status}` };
        if (response.status === 404) return { ok: false, notFound: true, error: "notFound" };
        return { ok: false, error: `http:${response.status}` };
    }
    try {
        return { ok: true, raw: JSON.parse(text) };
    } catch {
        return { ok: false, error: "parse" };
    }
}

async function persistRefreshedBuild(build: RefreshableBuild, data: ReturnType<typeof processDofusbookRawData>, now: Date): Promise<{ changed: boolean }> {
    const changed = JSON.stringify(build.previewData ?? null) !== JSON.stringify(data);
    const nextRefreshAt = computeNextRefreshAt(now, build.votesCount);

    await db.galleryBuild.update({
        where: { id: build.id },
        data: {
            previewData: data as unknown as Prisma.InputJsonValue,
            lastSyncedAt: now,
            nextRefreshAt,
            syncStatus: "OK",
            syncAttempts: 0,
            // Une synchro sans changement ne redate pas le build (même règle que le bake manuel).
            ...(changed ? { updatedAt: now } : { updatedAt: build.updatedAt }),
        },
    });

    if (changed) {
        try {
            const profile = await db.userProfile.findUnique({
                where: { id: build.profileId },
                select: { dofusBookLinks: true },
            });
            const links = Array.isArray(profile?.dofusBookLinks) ? [...(profile.dofusBookLinks as unknown[])] : [];
            let matched = false;
            const updatedLinks = links.map((rawLink, index) => {
                const link = rawLink as Record<string, unknown>;
                if (galleryBuildExternalId(build.profileId, index, link as { id?: string | null }) !== build.buildId) return rawLink;
                matched = true;
                return { ...link, previewData: data, source: "dofusbook", updatedAt: now.toISOString() };
            });
            if (matched) {
                await db.userProfile.update({
                    where: { id: build.profileId },
                    data: { dofusBookLinks: updatedLinks as Prisma.InputJsonValue },
                });
            }
        } catch (error) {
            logger.warn("[StuffRefresh] JSON profile sync failed", { buildId: build.buildId, error: String(error) });
        }
    }

    return { changed };
}

/**
 * Build supprimé sur Dofusbook (404) : on ne le garde pas en galerie ni dans le profil.
 * Supprime la ligne `GalleryBuild` et retire le lien mort de `UserProfile.dofusBookLinks`.
 */
async function removeGoneBuild(build: RefreshableBuild): Promise<void> {
    await db.galleryBuild.deleteMany({ where: { id: build.id } });
    try {
        const profile = await db.userProfile.findUnique({
            where: { id: build.profileId },
            select: { dofusBookLinks: true },
        });
        const links = Array.isArray(profile?.dofusBookLinks) ? (profile.dofusBookLinks as unknown[]) : [];
        const kept = links.filter((rawLink, index) => {
            const link = rawLink as { id?: string | null };
            return galleryBuildExternalId(build.profileId, index, link) !== build.buildId;
        });
        if (kept.length !== links.length) {
            await db.userProfile.update({
                where: { id: build.profileId },
                data: { dofusBookLinks: kept.length > 0 ? (kept as Prisma.InputJsonValue) : Prisma.DbNull },
            });
        }
    } catch (error) {
        logger.warn("[StuffRefresh] retrait du profil impossible après 404", {
            buildId: build.buildId,
            error: String(error),
        });
    }
}

async function refreshOneBuild(build: RefreshableBuild, now: Date): Promise<"updated" | "unchanged" | "error" | "blocked" | "skipped" | "removed"> {
    const lockKey = `${BUILD_LOCK_PREFIX}${build.id}`;
    let locked = false;
    try {
        locked = (await redis.set(lockKey, "1", "EX", BUILD_LOCK_TTL_SECONDS, "NX")) === "OK";
    } catch {
        locked = true;
    }
    if (!locked) return "skipped";

    try {
        const dofusbookId = build.dofusbookId || parseDofusbookIdFromUrl(build.url);
        if (!dofusbookId) {
            await db.galleryBuild.update({
                where: { id: build.id },
                data: {
                    syncStatus: "ERROR",
                    syncAttempts: { increment: 1 },
                    nextRefreshAt: new Date(now.getTime() + computeRefreshBackoffMs(build.syncAttempts)),
                },
            });
            return "error";
        }

        const fetched = await fetchRawFromWorker(dofusbookId);
        if (!fetched.ok) {
            if (fetched.blocked) {
                await openDofusbookBreaker(`stuff-refresh ${build.buildId} → ${fetched.error}`);
                return "blocked";
            }
            if (fetched.notFound) {
                await removeGoneBuild(build);
                logger.info("[StuffRefresh] build supprimé sur Dofusbook (404) retiré de la galerie", { buildId: build.buildId });
                return "removed";
            }
            await db.galleryBuild.update({
                where: { id: build.id },
                data: {
                    syncStatus: "PENDING",
                    syncAttempts: { increment: 1 },
                    nextRefreshAt: new Date(now.getTime() + computeRefreshBackoffMs(build.syncAttempts)),
                },
            });
            if (fetched.error !== "config") {
                logger.warn("[StuffRefresh] build en échec", { buildId: build.buildId, error: fetched.error });
            }
            return fetched.error === "config" ? "skipped" : "error";
        }

        const data = processDofusbookRawData(dofusbookId, fetched.raw);
        const { changed } = await persistRefreshedBuild(build, data, now);
        return changed ? "updated" : "unchanged";
    } catch (error) {
        logger.warn("[StuffRefresh] exception", { buildId: build.buildId, error: String(error) });
        await db.galleryBuild.update({
            where: { id: build.id },
            data: {
                syncStatus: "ERROR",
                syncAttempts: { increment: 1 },
                nextRefreshAt: new Date(now.getTime() + computeRefreshBackoffMs(build.syncAttempts)),
            },
        }).catch(() => undefined);
        return "error";
    } finally {
        if (locked) {
            await redis.del(lockKey).catch(() => undefined);
        }
    }
}

async function processStuffRefresh(job: Job): Promise<RefreshSummary> {
    const summary: RefreshSummary = {
        attempted: 0,
        updated: 0,
        unchanged: 0,
        errors: 0,
        skipped: 0,
        removed: 0,
        breaker: false,
        aborted: false,
    };

    if (!process.env.DOFUSBOOK_CF_WORKER_URL || !process.env.DOFUSBOOK_WORKER_SECRET) {
        logger.error("[StuffRefresh] Worker Dofusbook non configuré — run ignoré.");
        return { ...summary, aborted: true, reason: "config" };
    }

    let globalLocked = false;
    try {
        globalLocked = (await redis.set(GLOBAL_LOCK_KEY, String(job.id ?? Date.now()), "EX", GLOBAL_LOCK_TTL_SECONDS, "NX")) === "OK";
    } catch {
        globalLocked = true;
    }
    if (!globalLocked) {
        logger.info("[StuffRefresh] Run déjà en cours — ignoré.");
        return { ...summary, skipped: 1, reason: "lock" };
    }

    try {
        if (await isDofusbookBreakerOpen()) {
            logger.info("[StuffRefresh] Disjoncteur Dofusbook ouvert — run reporté.");
            return { ...summary, breaker: true, reason: "breaker" };
        }

        const maxTotal = envInt("STUFF_REFRESH_MAX_PER_RUN", 20);
        const maxPerGuild = envInt("STUFF_REFRESH_MAX_PER_GUILD", 5);
        const minDelayMs = envInt("STUFF_REFRESH_MIN_DELAY_MS", 2000);
        const maxDelayMs = Math.max(minDelayMs, envInt("STUFF_REFRESH_MAX_DELAY_MS", 4000));
        const now = new Date();

        const dueWhere = {
            nextRefreshAt: { lte: now },
            profile: { is: { status: "ACTIVE" as const } },
        };

        // Équité par guilde : on prend jusqu'à `maxPerGuild` lignes dues par guilde (bornées),
        // puis `pickFairRefreshBatch` tourne entre les guildes jusqu'au budget global.
        const dueGuilds = await db.galleryBuild.findMany({
            where: dueWhere,
            select: { guildId: true },
            distinct: ["guildId"],
            take: 60,
        });
        const perGuildRows = await Promise.all(
            dueGuilds.map((entry) =>
                db.galleryBuild.findMany({
                    where: { ...dueWhere, guildId: entry.guildId },
                    orderBy: [{ nextRefreshAt: "asc" }, { id: "asc" }],
                    take: maxPerGuild,
                    select: {
                        id: true,
                        guildId: true,
                        profileId: true,
                        buildId: true,
                        url: true,
                        dofusbookId: true,
                        previewData: true,
                        votesCount: true,
                        updatedAt: true,
                        nextRefreshAt: true,
                        syncAttempts: true,
                    },
                }),
            ),
        );
        const batch = pickFairRefreshBatch(perGuildRows.flat(), { maxTotal, maxPerGuild });

        for (let index = 0; index < batch.length; index++) {
            if (await isDofusbookBreakerOpen()) {
                summary.breaker = true;
                break;
            }
            if (index > 0) {
                await sleep(randomRefreshDelayMs(minDelayMs, maxDelayMs));
            }
            summary.attempted += 1;
            const outcome = await refreshOneBuild(batch[index] as RefreshableBuild, new Date());
            if (outcome === "updated") summary.updated += 1;
            else if (outcome === "unchanged") summary.unchanged += 1;
            else if (outcome === "removed") summary.removed += 1;
            else if (outcome === "skipped") summary.skipped += 1;
            else if (outcome === "blocked") {
                summary.breaker = true;
                break;
            } else {
                summary.errors += 1;
            }
            await job.updateProgress(Math.round(((index + 1) / batch.length) * 100)).catch(() => undefined);
        }

        logger.info("[StuffRefresh] Run terminé", { ...summary, due: batch.length });
        return summary;
    } catch (error) {
        logger.error("[StuffRefresh] Run en échec", { error: String(error) });
        return { ...summary, aborted: true, reason: error instanceof Error ? error.message : "unknown" };
    } finally {
        if (globalLocked) {
            await redis.del(GLOBAL_LOCK_KEY).catch(() => undefined);
        }
    }
}

void ensureCronSchedulers(stuffRefreshQueue, STUFF_REFRESH_CRON_SCHEDULERS).catch((error) =>
    logger.error("[StuffRefresh] Planification du cron impossible:", error),
);

logger.info(`[StuffRefresh] Queue "${STUFF_REFRESH_QUEUE_NAME}" initialisée — toutes les 15 min.`);

const stuffRefreshWorker = new Worker(STUFF_REFRESH_QUEUE_NAME, processStuffRefresh, {
    ...defaultQueueOptions,
    concurrency: 1,
});

stuffRefreshWorker.on("failed", (job, error) => {
    logger.error(`[StuffRefresh] Job ${job?.id} échoué : ${error.message}`);
});

export { stuffRefreshWorker, stuffRefreshQueue, processStuffRefresh };
