/**
 * Flux d'activité du dashboard — libellés, regroupement et compteur honnête.
 *
 * Le flux affichait des clés brutes (`DOFUS`, `EVENTS`…), répétait les mêmes
 * lignes consécutives et comptait un acteur `undefined` comme un actif.
 */
import { describe, expect, it } from "vitest";
import {
    ACTIVITY_TYPE_LABELS,
    countActiveActorsToday,
    groupConsecutiveActivity,
    resolveActivityTypeLabel,
} from "@/lib/dashboard-activity";
import { GUILD_ACTIVITY_KINDS, GUILD_ACTIVITY_MODULE_BY_KIND } from "@/lib/guild-activity";
import { readFileSync } from "node:fs";

describe("libellés d'activité", () => {
    it("couvre les dix modules d'activité de guilde et les types historiques", () => {
        for (const kind of GUILD_ACTIVITY_KINDS) {
            const moduleKey = GUILD_ACTIVITY_MODULE_BY_KIND[kind];
            expect(ACTIVITY_TYPE_LABELS[moduleKey], moduleKey).toBeTruthy();
            expect(resolveActivityTypeLabel(moduleKey), moduleKey).not.toBe(moduleKey);
        }
        for (const legacy of [
            "SERVICE",
            "LOAN",
            "VAULT",
            "MISSION_VALIDATED",
            "ACHIEVEMENT_VALIDATED",
            "OCRE_TRADE",
            "DONATION_VALIDATED",
            "DJ_POST",
            "STUFF_UPLOAD",
            "CONNECTION",
        ]) {
            expect(resolveActivityTypeLabel(legacy), legacy).not.toBe(legacy);
        }
    });

    it("retombe proprement sur Activité pour un type absent", () => {
        expect(resolveActivityTypeLabel(null)).toBe("Activité");
        expect(resolveActivityTypeLabel("")).toBe("Activité");
    });
});

describe("groupConsecutiveActivity", () => {
    const log = (id: string, actor: string, summary: string, createdAt = "2026-12-21T10:00:00.000Z") => ({
        id,
        type: "EVENTS",
        summary,
        createdAt,
        actor: { pseudoDofus: actor },
    });

    it("regroupe les doublons consécutifs et garde la ligne la plus récente", () => {
        const newest = log("2", "Wylan", "Wylan a programmé « Kralamoure ».", "2026-12-21T11:00:00.000Z");
        const older = log("1", "Wylan", "Wylan a programmé « Kralamoure ».", "2026-12-21T10:00:00.000Z");
        const grouped = groupConsecutiveActivity([newest, older]);

        expect(grouped).toHaveLength(1);
        expect(grouped[0]).toMatchObject({ count: 2, log: newest });
    });

    it("ne regroupe pas deux actions identiques séparées par une autre ligne", () => {
        const grouped = groupConsecutiveActivity([
            log("3", "Wylan", "Wylan a programmé « Kralamoure »."),
            log("2", "Zachte", "Zachte a validé un donjon."),
            log("1", "Wylan", "Wylan a programmé « Kralamoure »."),
        ]);

        expect(grouped.map((entry) => entry.count)).toEqual([1, 1, 1]);
    });
});

describe("countActiveActorsToday", () => {
    const now = new Date("2026-12-21T15:00:00.000Z");

    it("compte les acteurs distincts du jour et ignore la veille", () => {
        const count = countActiveActorsToday(
            [
                { createdAt: "2026-12-21T09:00:00.000Z", summary: "a", actor: { pseudoDofus: "Wylan" } },
                { createdAt: "2026-12-21T10:00:00.000Z", summary: "b", actor: { pseudoDofus: "Wylan" } },
                { createdAt: "2026-12-21T11:00:00.000Z", summary: "c", actor: { discordNickname: "Zachte" } },
                { createdAt: "2026-12-19T11:00:00.000Z", summary: "d", actor: { pseudoDofus: "Ancien" } },
            ],
            now,
        );

        expect(count).toBe(2);
    });

    it("n'invente pas un actif quand l'acteur est absent", () => {
        const count = countActiveActorsToday(
            [
                { createdAt: "2026-12-21T09:00:00.000Z", summary: "a", actor: null },
                { createdAt: "2026-12-21T10:00:00.000Z", summary: "b", actor: { pseudoDofus: null, discordNickname: null } },
            ],
            now,
        );

        expect(count).toBe(0);
    });
});

describe("guild-activity-feed — branchement", () => {
    const source = readFileSync("src/app/dashboard/[guildId]/_components/guild-activity-feed.tsx", "utf8");

    it("utilise la règle partagée et n'affiche plus de dictionnaire partiel local", () => {
        expect(source).toContain("@/lib/dashboard-activity");
        expect(source).toContain("groupConsecutiveActivity");
        expect(source).toContain("countActiveActorsToday");
        expect(source).toContain("resolveActivityTypeLabel");
        expect(source).not.toMatch(/const TYPE_LABELS\b/);
    });

    it("affiche l'asset de l'activité quand il existe", () => {
        expect(source).toContain("imageUrl");
    });
});
