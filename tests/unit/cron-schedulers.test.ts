/**
 * BullMQ 6 — les crons passent par les Job Schedulers.
 *
 * BullMQ 6 a supprimé l'API repeatable legacy (`repeat`, `getRepeatableJobs`,
 * `removeRepeatableByKey`) : les récurrences s'enregistrent avec
 * `upsertJobScheduler`. Garde de comportement :
 * - les 5 crons gardent nom, pattern et rétention (cleanup, status-ping,
 *   daily-summary, discord-watch, ladder-sync) ;
 * - un scheduler hérité de BullMQ 5 est repris EN PLACE (même clé hashée) au
 *   lieu de créer un second scheduler qui tirerait deux fois ;
 * - un ancien scheduler du même nom avec un autre pattern est supprimé ;
 * - un second passage est idempotent.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    CLEANUP_CRON_SCHEDULERS,
    CRON_TASK_SCHEDULERS,
    LADDER_CRON_SCHEDULERS,
    ensureCronSchedulers,
    type CronSchedulerQueue,
} from "@/lib/queue/cron-schedulers";

type SchedulerRow = { key: string; name: string; pattern?: string; next?: number };

function fakeQueue(initial: SchedulerRow[] = []) {
    const rows = new Map(initial.map((row) => [row.key, { ...row }]));
    const calls = {
        list: [] as Array<[number | undefined, number | undefined]>,
        upserts: [] as Array<{ id: string; pattern: string; template: unknown }>,
        removed: [] as string[],
    };
    const queue: CronSchedulerQueue = {
        async getJobSchedulers(start, end) {
            calls.list.push([start, end]);
            return [...rows.values()];
        },
        async removeJobScheduler(id) {
            calls.removed.push(id);
            return rows.delete(id);
        },
        async upsertJobScheduler(id, repeatOpts, template) {
            calls.upserts.push({ id, pattern: repeatOpts.pattern, template });
            rows.set(id, { key: id, name: template.name, pattern: repeatOpts.pattern });
            return { id } as never;
        },
    };
    return { queue, calls, rows };
}

describe("Job Schedulers BullMQ 6 — spécifications des crons", () => {
    it("les 5 crons gardent leurs noms, patterns et rétentions", () => {
        expect(CLEANUP_CRON_SCHEDULERS).toEqual([
            {
                id: "daily-cleanup",
                name: "daily-cleanup",
                pattern: "0 4 * * *",
                opts: { removeOnComplete: 5, removeOnFail: 3 },
            },
        ]);
        expect(CRON_TASK_SCHEDULERS).toEqual([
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
        ]);
        expect(LADDER_CRON_SCHEDULERS).toEqual([
            {
                id: "daily-ladder-sync",
                name: "daily-ladder-sync",
                pattern: "0 3 * * *",
                opts: { removeOnComplete: 5, removeOnFail: 3 },
            },
        ]);
    });

    it("noms et identifiants sont uniques par file (jamais deux specs qui se marchent dessus)", () => {
        for (const specs of [CLEANUP_CRON_SCHEDULERS, CRON_TASK_SCHEDULERS, LADDER_CRON_SCHEDULERS]) {
            expect(new Set(specs.map((spec) => spec.id)).size).toBe(specs.length);
            expect(new Set(specs.map((spec) => spec.name)).size).toBe(specs.length);
        }
    });
});

describe("Job Schedulers BullMQ 6 — enregistrement idempotent", () => {
    it("un environnement vierge crée chaque scheduler avec son id stable", async () => {
        const { queue, calls } = fakeQueue();
        const result = await ensureCronSchedulers(queue, CRON_TASK_SCHEDULERS);

        expect(calls.list).toEqual([[0, -1]]);
        expect(calls.removed).toEqual([]);
        expect(calls.upserts).toEqual([
            {
                id: "status-ping",
                pattern: "*/5 * * * *",
                template: { name: "status-ping", data: {}, opts: { removeOnComplete: 10, removeOnFail: 5 } },
            },
            {
                id: "daily-summary",
                pattern: "30 8 * * *",
                template: { name: "daily-summary", data: {}, opts: { removeOnComplete: 5, removeOnFail: 3 } },
            },
            {
                id: "discord-watch",
                pattern: "0 9 1 * *",
                template: { name: "discord-watch", data: {}, opts: { removeOnComplete: 10, removeOnFail: 5 } },
            },
        ]);
        expect(result).toEqual({
            registered: ["status-ping", "daily-summary", "discord-watch"],
            removed: [],
        });
    });

    it("un scheduler hérité de BullMQ 5 (clé hashée) est repris en place, sans doublon", async () => {
        const { queue, calls, rows } = fakeQueue([
            { key: "05e4abe25b63eb32ce7d50cfeaedf961", name: "status-ping", pattern: "*/5 * * * *" },
            { key: "8b5e57776c7069e924a1fca602819bb8", name: "daily-summary", pattern: "30 8 * * *" },
            { key: "cc187ff1d67d88e3cb131b15977d3403", name: "discord-watch", pattern: "0 9 1 * *" },
        ]);

        const result = await ensureCronSchedulers(queue, CRON_TASK_SCHEDULERS);

        expect(calls.removed).toEqual([]);
        expect(calls.upserts.map((call) => call.id)).toEqual([
            "05e4abe25b63eb32ce7d50cfeaedf961",
            "8b5e57776c7069e924a1fca602819bb8",
            "cc187ff1d67d88e3cb131b15977d3403",
        ]);
        expect(result.registered).toEqual([
            "05e4abe25b63eb32ce7d50cfeaedf961",
            "8b5e57776c7069e924a1fca602819bb8",
            "cc187ff1d67d88e3cb131b15977d3403",
        ]);
        expect(rows.size).toBe(3);
    });

    it("un ancien scheduler du même nom avec un autre pattern est remplacé (jamais deux tirs)", async () => {
        const { queue, calls, rows } = fakeQueue([
            { key: "hash-ancien-15min", name: "status-ping", pattern: "*/15 * * * *" },
            { key: "hash-actuel-5min", name: "status-ping", pattern: "*/5 * * * *" },
            { key: "hash-summary", name: "daily-summary", pattern: "30 8 * * *" },
            { key: "hash-watch", name: "discord-watch", pattern: "0 9 1 * *" },
        ]);

        await ensureCronSchedulers(queue, CRON_TASK_SCHEDULERS);

        expect(calls.removed).toEqual(["hash-ancien-15min"]);
        expect(calls.upserts.map((call) => call.id)).toEqual([
            "hash-actuel-5min",
            "hash-summary",
            "hash-watch",
        ]);
        expect([...rows.values()].filter((row) => row.name === "status-ping")).toHaveLength(1);
        expect(rows.size).toBe(3);
    });

    it("un seul scheduler hérité avec un vieux pattern est mis à jour sur sa clé existante", async () => {
        const { queue, calls, rows } = fakeQueue([
            { key: "hash-ancien-15min", name: "status-ping", pattern: "*/15 * * * *" },
        ]);

        const result = await ensureCronSchedulers(queue, CRON_TASK_SCHEDULERS);

        expect(calls.removed).toEqual([]);
        expect(calls.upserts[0]).toMatchObject({
            id: "hash-ancien-15min",
            pattern: "*/5 * * * *",
        });
        expect(result.registered[0]).toBe("hash-ancien-15min");
        expect(rows.get("hash-ancien-15min")?.pattern).toBe("*/5 * * * *");
    });

    it("un second passage est idempotent : mêmes clés, aucune suppression", async () => {
        const { queue, calls } = fakeQueue([
            { key: "hash-cleanup", name: "daily-cleanup", pattern: "0 4 * * *" },
        ]);

        const first = await ensureCronSchedulers(queue, CLEANUP_CRON_SCHEDULERS);
        calls.removed.length = 0;
        calls.upserts.length = 0;
        const second = await ensureCronSchedulers(queue, CLEANUP_CRON_SCHEDULERS);

        expect(first).toEqual(second);
        expect(calls.removed).toEqual([]);
        expect(calls.upserts.map((call) => call.id)).toEqual(["hash-cleanup"]);
    });
});

describe("Job Schedulers BullMQ 6 — les workers n'utilisent plus l'API repeatable supprimée", () => {
    const workers = ["src/workers/metamob-worker.ts", "src/workers/ladder-sync-worker.ts"];

    it("plus de repeat/getRepeatableJobs/removeRepeatableByKey dans les workers", () => {
        for (const file of workers) {
            const source = readFileSync(file, "utf8");
            expect(source, `${file} : API repeatable supprimée en BullMQ 6`).not.toMatch(
                /getRepeatableJobs|removeRepeatableByKey|removeRepeatable\(|repeat:\s*\{/,
            );
        }
    });

    it("chaque worker passe bien par ensureCronSchedulers", () => {
        for (const file of workers) {
            expect(readFileSync(file, "utf8"), `${file} : planification hors Job Schedulers`).toContain(
                "ensureCronSchedulers(",
            );
        }
    });
});
