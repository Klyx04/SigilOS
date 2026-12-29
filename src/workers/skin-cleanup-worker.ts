/**
 * SigilOS — Skin Cleanup Worker (Galerie Skins)
 * ============================================================
 * Vérifie périodiquement que l'URL source des skins de la galerie existe encore.
 * Même règle que les builds (`stuff-refresh`) : un skin supprimé à la source
 * (404 / 410) est **retiré** de la galerie et de la bibliothèque du membre — jamais
 * conservé périmé. Les erreurs réseau / 403 / 429 / 5xx ne suppriment rien (on
 * réessaiera au prochain passage).
 *
 * Cadence : quotidienne (Job Scheduler `15 4 * * *`), cadencé et borné.
 */

import "dotenv/config";
import { Worker, Job } from "bullmq";
import { defaultQueueOptions } from "../lib/queue/metamob-queue";
import { SKIN_CLEANUP_QUEUE_NAME, skinCleanupQueue } from "../lib/queue/skin-cleanup-queue";
import { SKIN_CLEANUP_CRON_SCHEDULERS, ensureCronSchedulers } from "../lib/queue/cron-schedulers";
import { db } from "../lib/prisma";
import { redis } from "../lib/redis";
import { logger } from "../lib/logger";

const GLOBAL_LOCK_KEY = "gallery:skin-cleanup:run-lock";
const GLOBAL_LOCK_TTL_SECONDS = 600;
const RECHECK_AFTER_DAYS = 7;
const MAX_PER_RUN = 60;
const MIN_DELAY_MS = 600;
const MAX_DELAY_MS = 1200;

const BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "fr-FR,fr;q=0.9",
};

interface SkinCleanupSummary {
    checked: number;
    removed: number;
    kept: number;
    errors: number;
    skipped: boolean;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function checkSkinUrl(url: string): Promise<{ status: number | null }> {
    try {
        const res = await fetch(url, {
            method: "GET",
            headers: BROWSER_HEADERS,
            redirect: "follow",
            signal: AbortSignal.timeout(12_000),
        });
        // Le corps n'est pas nécessaire : on libère la connexion au plus vite.
        await res.body?.cancel().catch(() => undefined);
        return { status: res.status };
    } catch {
        return { status: null };
    }
}

async function processSkinCleanup(job: Job): Promise<SkinCleanupSummary> {
    const summary: SkinCleanupSummary = { checked: 0, removed: 0, kept: 0, errors: 0, skipped: false };

    let locked = false;
    try {
        locked = (await redis.set(GLOBAL_LOCK_KEY, String(job.id ?? Date.now()), "EX", GLOBAL_LOCK_TTL_SECONDS, "NX")) === "OK";
    } catch {
        locked = true;
    }
    if (!locked) {
        return { ...summary, skipped: true };
    }

    try {
        const cutoff = new Date(Date.now() - RECHECK_AFTER_DAYS * 24 * 60 * 60 * 1000);
        const neverChecked = await db.userSkin.findMany({
            where: { skinHealthCheckedAt: null },
            orderBy: { createdAt: "asc" },
            take: MAX_PER_RUN,
            select: { id: true, url: true, name: true },
        });
        const remaining = MAX_PER_RUN - neverChecked.length;
        const stale = remaining > 0
            ? await db.userSkin.findMany({
                where: { skinHealthCheckedAt: { lt: cutoff } },
                orderBy: { skinHealthCheckedAt: "asc" },
                take: remaining,
                select: { id: true, url: true, name: true },
            })
            : [];
        const queue = [...neverChecked, ...stale];

        for (let index = 0; index < queue.length; index++) {
            const skin = queue[index];
            if (index > 0) {
                await sleep(MIN_DELAY_MS + Math.floor(Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS + 1)));
            }
            summary.checked += 1;
            if (!skin.url || !/^https?:\/\//i.test(skin.url)) {
                await db.userSkin.delete({ where: { id: skin.id } }).catch(() => undefined);
                summary.removed += 1;
                continue;
            }
            const { status } = await checkSkinUrl(skin.url);
            if (status === 404 || status === 410) {
                await db.userSkin.delete({ where: { id: skin.id } }).catch(() => undefined);
                summary.removed += 1;
                logger.info("[SkinCleanup] skin supprimé à la source (404/410) retiré", { skinId: skin.id, status });
                continue;
            }
            if (status === null || status >= 500 || status === 403 || status === 429) {
                summary.errors += 1;
            } else {
                summary.kept += 1;
            }
            await db.userSkin.update({
                where: { id: skin.id },
                data: { skinHealthCheckedAt: new Date() },
            }).catch(() => undefined);
        }

        logger.info("[SkinCleanup] Run terminé", summary);
        return summary;
    } catch (error) {
        logger.error("[SkinCleanup] Run en échec", { error: String(error) });
        return summary;
    } finally {
        if (locked) {
            await redis.del(GLOBAL_LOCK_KEY).catch(() => undefined);
        }
    }
}

void ensureCronSchedulers(skinCleanupQueue, SKIN_CLEANUP_CRON_SCHEDULERS).catch((error) =>
    logger.error("[SkinCleanup] Planification du cron impossible:", error),
);

logger.info(`[SkinCleanup] Queue "${SKIN_CLEANUP_QUEUE_NAME}" initialisée — quotidienne 04:15.`);

const skinCleanupWorker = new Worker(SKIN_CLEANUP_QUEUE_NAME, processSkinCleanup, {
    ...defaultQueueOptions,
    concurrency: 1,
});

skinCleanupWorker.on("failed", (job, error) => {
    logger.error(`[SkinCleanup] Job ${job?.id} échoué : ${error.message}`);
});

export { skinCleanupWorker, processSkinCleanup };
