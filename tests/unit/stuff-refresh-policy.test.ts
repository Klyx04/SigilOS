/**
 * Galerie Stuff — rafraîchissement automatique (6c) : politique pure + verrous de source.
 *
 * Le worker `stuff-refresh` respecte Dofusbook et le worker Cloudflare : budget global,
 * plafond par guilde + équité (tour de rôle), séquentiel avec jitter 2–4 s, single-flight
 * Redis, disjoncteur partagé, backoff exponentiel, jamais de `force` en auto.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    computeRefreshBackoffMs,
    isBuildDue,
    pickFairRefreshBatch,
    randomRefreshDelayMs,
} from "@/lib/stuff-refresh-policy";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const rows = [
    { guildId: "A", n: 1 }, { guildId: "A", n: 2 }, { guildId: "A", n: 3 }, { guildId: "A", n: 4 },
    { guildId: "B", n: 5 }, { guildId: "B", n: 6 },
    { guildId: "C", n: 7 }, { guildId: "C", n: 8 }, { guildId: "C", n: 9 },
];

describe("politique — équité et budget du rafraîchissement", () => {
    it("tourne entre les guildes sans dépasser le budget global", () => {
        const picked = pickFairRefreshBatch(rows, { maxTotal: 6, maxPerGuild: 2 });
        expect(picked.map((r) => r.n)).toEqual([1, 5, 7, 2, 6, 8]);
        expect(picked).toHaveLength(6);
    });

    it("respecte le plafond par guilde", () => {
        const picked = pickFairRefreshBatch(rows, { maxTotal: 20, maxPerGuild: 2 });
        const counts = new Map<string, number>();
        for (const row of picked) counts.set(row.guildId, (counts.get(row.guildId) ?? 0) + 1);
        expect([...counts.values()].every((c) => c <= 2)).toBe(true);
        expect(picked).toHaveLength(6);
    });

    it("budget nul ou liste vide → aucun build", () => {
        expect(pickFairRefreshBatch(rows, { maxTotal: 0, maxPerGuild: 5 })).toEqual([]);
        expect(pickFairRefreshBatch([], { maxTotal: 5, maxPerGuild: 5 })).toEqual([]);
        expect(pickFairRefreshBatch(rows, { maxTotal: 5, maxPerGuild: 0 })).toEqual([]);
    });

    it("backoff exponentiel borné (30 min → 24 h)", () => {
        expect(computeRefreshBackoffMs(0)).toBe(30 * 60 * 1000);
        expect(computeRefreshBackoffMs(1)).toBe(60 * 60 * 1000);
        expect(computeRefreshBackoffMs(2)).toBe(120 * 60 * 1000);
        expect(computeRefreshBackoffMs(50)).toBe(24 * 60 * 60 * 1000);
        expect(computeRefreshBackoffMs(-3)).toBe(30 * 60 * 1000);
    });

    it("jitter borné et dû si date absente ou passée", () => {
        expect(randomRefreshDelayMs(2000, 4000, () => 0)).toBe(2000);
        expect(randomRefreshDelayMs(2000, 4000, () => 0.999999)).toBe(4000);
        expect(isBuildDue(null)).toBe(true);
        expect(isBuildDue(new Date(Date.now() - 1000))).toBe(true);
        expect(isBuildDue(new Date(Date.now() + 60_000))).toBe(false);
    });
});

describe("worker stuff-refresh — verrous de source", () => {
    const worker = read("src/workers/stuff-refresh-worker.ts");
    const schedulers = read("src/lib/queue/cron-schedulers.ts");
    const metaWorker = read("src/workers/metamob-worker.ts");
    const actions = read("src/server/actions/gallery-actions.ts");
    const cfWorker = read("cloudflare-workers/dofusbook-proxy/worker.js");

    it("cadencé toutes les 15 min et chargé par le worker principal", () => {
        expect(schedulers).toContain("STUFF_REFRESH_CRON_SCHEDULERS");
        expect(schedulers).toMatch(/id: "stuff-refresh"[\s\S]*?pattern: "\*\/15 \* \* \* \*"/);
        expect(metaWorker).toContain('import "./stuff-refresh-worker"');
        expect(worker).toContain("ensureCronSchedulers");
        expect(worker).toContain("concurrency: 1");
    });

    it("budget global, plafond par guilde et jamais de force en auto", () => {
        expect(worker).toContain("STUFF_REFRESH_MAX_PER_RUN");
        expect(worker).toContain("STUFF_REFRESH_MAX_PER_GUILD");
        expect(worker).toContain("STUFF_REFRESH_MIN_DELAY_MS");
        expect(worker).toContain("STUFF_REFRESH_MAX_DELAY_MS");
        expect(worker).toContain("pickFairRefreshBatch");
        expect(worker).toContain("randomRefreshDelayMs");
        expect(worker).not.toContain("force=true");
        expect(worker).not.toContain("force=1");
        expect(worker).not.toContain("?force");
    });

    it("single-flight Redis, disjoncteur partagé et backoff borné", () => {
        expect(worker).toContain("gallery:refresh:run-lock");
        expect(worker).toContain("gallery:refresh:build:");
        expect(worker).toContain("isDofusbookBreakerOpen");
        expect(worker).toContain("openDofusbookBreaker");
        expect(worker).toContain("computeRefreshBackoffMs");
        expect(worker).toContain("computeNextRefreshAt");
        expect(worker).toContain("syncAttempts");
    });

    it("les données récupérées sont parsées et réécrites dans la table + le JSON du profil", () => {
        expect(worker).toContain("processDofusbookRawData");
        expect(worker).toContain("db.galleryBuild.update");
        expect(worker).toContain("db.userProfile.update");
        expect(worker).toContain("lastSyncedAt");
        expect(worker).toContain("nextRefreshAt");
    });

    it("un build supprimé sur Dofusbook (404) est retiré de la galerie ET du profil (jamais gardé périmé)", () => {
        expect(worker).toContain("removeGoneBuild");
        expect(worker).toContain("db.galleryBuild.deleteMany");
        expect(worker).toContain('if (fetched.notFound)');
        expect(worker).toContain('return "removed"');
        expect(worker).toContain("kept.length > 0 ? (kept as Prisma.InputJsonValue) : Prisma.DbNull");
    });

    it("refresh manuel borné (cooldown par build + quota membre) et route worker bornée", () => {
        expect(actions).toContain("gallery:build:manual-refresh:");
        expect(actions).toContain("dofusbook-manual-refresh:");
        expect(cfWorker).toContain('rateLimitOk(serverKey, "server", 120, 60_000)');
    });
});
