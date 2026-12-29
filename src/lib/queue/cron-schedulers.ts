/**
 * Job Schedulers BullMQ 6 — source unique des crons récurrents des workers.
 *
 * BullMQ 6 a supprimé l'API repeatable legacy (`repeat`, `getRepeatableJobs`,
 * `removeRepeatableByKey`) au profit des Job Schedulers (`upsertJobScheduler`).
 *
 * Reprise d'un état existant (mesuré sur Redis le 26/12/2026) : BullMQ 5.81.6
 * stockait déjà chaque récurrence dans le zset `repeat` sous une clé hashée
 * (md5), avec un hash `repeat:<clé>` contenant `name`/`pattern` mais sans `ic`.
 * `getJobSchedulers()` les relit très bien ; on réutilise alors la clé
 * existante dans `upsertJobScheduler` pour mettre à jour le scheduler EN PLACE
 * (sinon un second scheduler tirerait en parallèle de l'ancien). Les doublons
 * d'anciens patterns (ex. status-ping `*\/15`) sont supprimés par
 * `removeJobScheduler`, qui retire aussi leur job différé en attente.
 */

export type CronSchedulerOpts = {
    removeOnComplete: number;
    removeOnFail: number;
};

export type CronSchedulerSpec = {
    /** Id stable si aucun scheduler existant du même nom n'est trouvé. */
    id: string;
    /** Nom du job (et clé de rapprochement d'un scheduler BullMQ 5 hérité). */
    name: string;
    /** Expression cron à 5 champs. */
    pattern: string;
    opts: CronSchedulerOpts;
};

/** Sous-ensemble de `Queue` utilisé par `ensureCronSchedulers` (testable sans Redis). */
export type CronSchedulerQueue = {
    getJobSchedulers(
        start?: number,
        end?: number,
        asc?: boolean,
    ): Promise<Array<{ key: string; name: string; pattern?: string }>>;
    removeJobScheduler(jobSchedulerId: string): Promise<boolean>;
    upsertJobScheduler(
        jobSchedulerId: string,
        repeatOpts: { pattern: string },
        jobTemplate: { name: string; data: Record<string, never>; opts: CronSchedulerOpts },
    ): Promise<unknown>;
};

/** File `sigilos-cleanup` (metamob-worker). */
export const CLEANUP_CRON_SCHEDULERS: readonly CronSchedulerSpec[] = [
    {
        id: "daily-cleanup",
        name: "daily-cleanup",
        pattern: "0 4 * * *",
        opts: { removeOnComplete: 5, removeOnFail: 3 },
    },
];

/** File `sigilos-cron-tasks` (metamob-worker). */
export const CRON_TASK_SCHEDULERS: readonly CronSchedulerSpec[] = [
    {
        id: "status-ping",
        name: "status-ping",
        pattern: "*/5 * * * *",
        opts: { removeOnComplete: 10, removeOnFail: 5 },
    },
    {
        id: "daily-summary",
        name: "daily-summary",
        pattern: "30 8 * * *",
        opts: { removeOnComplete: 5, removeOnFail: 3 },
    },
    {
        id: "discord-watch",
        name: "discord-watch",
        pattern: "0 9 1 * *",
        opts: { removeOnComplete: 10, removeOnFail: 5 },
    },
];

/** File `sigilos-ladder-sync` (ladder-sync-worker). */
export const LADDER_CRON_SCHEDULERS: readonly CronSchedulerSpec[] = [
    {
        id: "daily-ladder-sync",
        name: "daily-ladder-sync",
        pattern: "0 3 * * *",
        opts: { removeOnComplete: 5, removeOnFail: 3 },
    },
];

/** File `sigilos-stuff-refresh` (stuff-refresh-worker). */
export const STUFF_REFRESH_CRON_SCHEDULERS: readonly CronSchedulerSpec[] = [
    {
        id: "stuff-refresh",
        name: "stuff-refresh",
        pattern: "*/15 * * * *",
        opts: { removeOnComplete: 10, removeOnFail: 5 },
    },
];

/** File `sigilos-skin-cleanup` (skin-cleanup-worker). */
export const SKIN_CLEANUP_CRON_SCHEDULERS: readonly CronSchedulerSpec[] = [
    {
        id: "skin-cleanup",
        name: "skin-cleanup",
        pattern: "15 4 * * *",
        opts: { removeOnComplete: 5, removeOnFail: 3 },
    },
];

/**
 * Enregistre (ou met à jour) les schedulers d'une file.
 *
 * - rapproche un scheduler existant par son nom de job ;
 * - garde en priorité celui qui a déjà le bon pattern, sinon le premier ;
 * - supprime les doublons du même nom (anciens patterns) ;
 * - upsert le scheduler retenu (clé existante, sinon `spec.id`).
 */
export async function ensureCronSchedulers(
    queue: CronSchedulerQueue,
    specs: readonly CronSchedulerSpec[],
): Promise<{ registered: string[]; removed: string[] }> {
    const existing = await queue.getJobSchedulers(0, -1);
    const registered: string[] = [];
    const removed: string[] = [];

    for (const spec of specs) {
        const sameName = existing.filter((scheduler) => scheduler.name === spec.name);
        const kept = sameName.find((scheduler) => scheduler.pattern === spec.pattern) ?? sameName[0];

        for (const scheduler of sameName) {
            if (scheduler !== kept) {
                await queue.removeJobScheduler(scheduler.key);
                removed.push(scheduler.key);
            }
        }

        const schedulerId = kept?.key ?? spec.id;
        await queue.upsertJobScheduler(
            schedulerId,
            { pattern: spec.pattern },
            { name: spec.name, data: {}, opts: { ...spec.opts } },
        );
        registered.push(schedulerId);
    }

    return { registered, removed };
}
