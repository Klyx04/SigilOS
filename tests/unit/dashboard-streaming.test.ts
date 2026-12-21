/**
 * Dashboard — rendu progressif par sections et appels partagés.
 *
 * La page attendait les dix appels du `Promise.all` puis le focus puis l'image
 * du donjon avant de rendre quoi que ce soit. Le verrou protège :
 * ① l'auth/RBAC reste seul bloquant dans `page.tsx` ;
 * ② chaque brique lente vit dans sa section serveur derrière `<Suspense>` ;
 * ③ le calendrier est chargé une seule fois par requête via `cache()` ;
 * ④ l'image du donjon et les sondages sont résolus dans la section « Aujourd'hui ».
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel: string) => existsSync(path.join(ROOT, rel));

const PAGE = "src/app/dashboard/[guildId]/page.tsx";
const SECTIONS = "src/app/dashboard/[guildId]/_components/sections";
const LOADERS = "src/server/dashboard-data.ts";

describe("dashboard — sections en streaming", () => {
    it("la page rend les six sections derrière des frontières Suspense", () => {
        const page = read(PAGE);
        expect(page).toContain("Suspense");
        for (const component of [
            "ContextLine",
            "StatsSection",
            "TodaySection",
            "PrioritySection",
            "AgendaSection",
            "GroupsSection",
            "ActivitySection",
        ]) {
            expect(page, `section absente : ${component}`).toContain(component);
        }
        expect((page.match(/<Suspense/g) ?? []).length).toBeGreaterThanOrEqual(5);
    });

    it("la page ne porte plus les appels lents en bloquant", () => {
        const page = read(PAGE);
        for (const call of [
            "getUpcomingAlmanax",
            "getUnifiedActiveGroups",
            "getUnifiedGuildActivity",
            "getActivePollsCount",
            "getGuildStats",
            "getActivePresence",
            "resolveEventDungeonImage",
            "getDashboardCalendar",
            "getDashboardFocus",
        ]) {
            expect(page, `appel resté dans page.tsx : ${call}`).not.toContain(call);
        }
    });

    it("les sections vivent dans des composants serveur dédiés", () => {
        for (const file of [
            "context-line.tsx",
            "stats-section.tsx",
            "today-section.tsx",
            "priority-section.tsx",
            "agenda-section.tsx",
            "groups-section.tsx",
            "activity-section.tsx",
        ]) {
            expect(exists(`${SECTIONS}/${file}`), `section manquante : ${file}`).toBe(true);
        }
        expect(read(`${SECTIONS}/stats-section.tsx`)).toContain("QuickStatsRow");
        expect(read(`${SECTIONS}/stats-section.tsx`)).toContain("getGuildStats");
        expect(read(`${SECTIONS}/today-section.tsx`)).toContain("resolveEventDungeonImage");
        expect(read(`${SECTIONS}/today-section.tsx`)).toContain("getActivePollsCount");
        expect(read(`${SECTIONS}/priority-section.tsx`)).toContain("RaidHeroBanner");
        expect(read(`${SECTIONS}/priority-section.tsx`)).toContain("EchoDuSigil");
    });

    it("le calendrier est mémoïsé par requête pour les sections qui le partagent", () => {
        expect(exists(LOADERS), "loaders serveur du dashboard absents").toBe(true);
        const loaders = read(LOADERS);
        expect(loaders).toContain('from "react"');
        expect(loaders).toContain("cache(");
        expect(loaders).toContain("loadDashboardCalendar");
        expect(loaders).toContain("withSpan(");
        expect(loaders).toContain("dashboard.page.getDashboardCalendar");
    });

    it("l'appel Almanax externe est borné dans le temps", () => {
        const actions = read("src/server/actions/resources-actions.ts");
        expect(actions).toContain("AbortSignal.timeout(");
    });
});
