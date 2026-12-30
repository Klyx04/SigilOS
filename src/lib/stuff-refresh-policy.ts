/**
 * Politique pure du worker `stuff-refresh` (Galerie Stuff — rafraîchissement auto).
 *
 * Le worker est cadencé et respecte Dofusbook + le worker Cloudflare :
 *  - budget global par run (`maxTotal`) et plafond par guilde (`maxPerGuild`) ;
 *  - **équité par guilde** : tour de rôle (une ligne par guilde à chaque tour),
 *    pour qu'une guilde très active ne mange pas tout le budget ;
 *  - backoff exponentiel borné sur les erreurs (jamais de `force` en auto).
 */

export interface FairRefreshRow {
    guildId: string;
    nextRefreshAt?: Date | string | null;
}

export interface FairRefreshOptions {
    maxTotal: number;
    maxPerGuild: number;
}

/**
 * Sélectionne un lot borné en tournant entre les guildes.
 * `rows` est supposé déjà trié par `nextRefreshAt` croissant (les plus en retard d'abord).
 */
export function pickFairRefreshBatch<T extends FairRefreshRow>(rows: readonly T[], options: FairRefreshOptions): T[] {
    const maxTotal = Math.max(0, Math.floor(options.maxTotal));
    const maxPerGuild = Math.max(0, Math.floor(options.maxPerGuild));
    if (maxTotal === 0 || maxPerGuild === 0 || rows.length === 0) return [];

    const byGuild = new Map<string, T[]>();
    for (const row of rows) {
        const list = byGuild.get(row.guildId);
        if (list) list.push(row);
        else byGuild.set(row.guildId, [row]);
    }
    const queues = [...byGuild.values()];
    const picked: T[] = [];
    const takenByGuild = new Map<string, number>();
    let progressed = true;
    while (picked.length < maxTotal && progressed) {
        progressed = false;
        for (const queue of queues) {
            if (picked.length >= maxTotal) break;
            if (queue.length === 0) continue;
            const guildId = queue[0].guildId;
            const taken = takenByGuild.get(guildId) ?? 0;
            if (taken >= maxPerGuild) {
                queue.length = 0;
                continue;
            }
            picked.push(queue.shift() as T);
            takenByGuild.set(guildId, taken + 1);
            progressed = true;
        }
    }
    return picked;
}

const BASE_ERROR_BACKOFF_MS = 30 * 60 * 1000; // 30 min
const MAX_ERROR_BACKOFF_MS = 24 * 60 * 60 * 1000; // 24 h

/** Backoff exponentiel borné : 30 min, 1 h, 2 h … plafond 24 h. */
export function computeRefreshBackoffMs(
    attempts: number,
    baseMs: number = BASE_ERROR_BACKOFF_MS,
    maxMs: number = MAX_ERROR_BACKOFF_MS,
): number {
    const safeAttempts = Number.isFinite(attempts) ? Math.min(10, Math.max(0, Math.floor(attempts))) : 0;
    return Math.min(maxMs, baseMs * 2 ** safeAttempts);
}

/** Délai aléatoire entre deux requêtes (jitter) — borné [min, max]. */
export function randomRefreshDelayMs(minMs: number, maxMs: number, random: () => number = Math.random): number {
    const min = Math.max(0, Math.floor(minMs));
    const max = Math.max(min, Math.floor(maxMs));
    if (max === min) return min;
    const r = Math.min(0.999999, Math.max(0, random()));
    return min + Math.floor(r * (max - min + 1));
}

/** Un build est dû si `nextRefreshAt` est absent ou passé. */
export function isBuildDue(nextRefreshAt: Date | string | null | undefined, now: Date = new Date()): boolean {
    if (!nextRefreshAt) return true;
    const due = nextRefreshAt instanceof Date ? nextRefreshAt : new Date(nextRefreshAt);
    return Number.isNaN(due.getTime()) ? true : due.getTime() <= now.getTime();
}
