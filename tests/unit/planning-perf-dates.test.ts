/**
 * Planning — lot P-1 : performance (DTO léger, rendu mémoïsé) + fiabilité des dates.
 *
 * Couvre :
 *  - la clé de semaine ISO canonique (`YYYY-WNN`, année ISO, padding) ;
 *  - la lecture indexée des disponibilités (template + override semaine) ;
 *  - les congés avec date de fin optionnelle (absence ouverte) ;
 *  - les résumés par jour / filtres membres (une seule passe, plus de recalcul par cellule) ;
 *  - le schéma Zod borné des disponibilités et la validation des dates de congé ;
 *  - des gardes de non-régression sur les sources (plus de `getGuildMembers` complet,
 *    plus de `fresh: true`, plus de `z.any()`, rate limit + `isMember`, revalidation `/planning`).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DAYS_OF_WEEK, type DayOfWeek, type TimeSlot } from "@/lib/dofus-assets";
import {
    availabilityForDay,
    availabilityInputSchema,
    buildAvailabilityIndex,
    computeMemberWeekState,
    getAvailabilitySlots,
    getWeekKey,
    getWeekAvailability,
    isOnVacation,
    isVacationRangeValid,
    matchesMemberFilter,
    planningMemberName,
    planningMemberRole,
    preparePlanningMembers,
    summarizeDayStates,
} from "@/lib/planning-availability";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function sliceOf(source: string, startMarker: string, endMarker: string): string {
    const start = source.indexOf(startMarker);
    expect(start, `marqueur de début introuvable : ${startMarker}`).toBeGreaterThanOrEqual(0);
    const end = source.indexOf(endMarker, start + startMarker.length);
    expect(end, `marqueur de fin introuvable : ${endMarker}`).toBeGreaterThan(start);
    return source.slice(start, end);
}

function weekDatesFrom(monday: Date): Record<DayOfWeek, Date> {
    const dates = {} as Record<DayOfWeek, Date>;
    DAYS_OF_WEEK.forEach((day, idx) => {
        const date = new Date(monday);
        date.setDate(monday.getDate() + idx);
        dates[day] = date;
    });
    return dates;
}

describe("planning — clé de semaine ISO", () => {
    it("utilise l'année ISO (pas l'année civile) aux frontières d'année", () => {
        // Vendredi 1er janvier 2027 appartient à la semaine 53 de 2026.
        expect(getWeekKey(new Date(2027, 0, 1))).toBe("2026-W53");
        expect(getWeekKey(new Date(2026, 11, 28))).toBe("2026-W53");
        // Lundi 29 décembre 2025 ouvre déjà la semaine 1 de 2026.
        expect(getWeekKey(new Date(2025, 11, 29))).toBe("2026-W01");
    });

    it("padde toujours le numéro de semaine sur deux chiffres", () => {
        expect(getWeekKey(new Date(2026, 0, 5))).toBe("2026-W02");
        expect(getWeekKey(new Date(2026, 2, 2))).toBe("2026-W10");
        expect(getWeekKey(new Date(2026, 0, 1))).toBe("2026-W01");
    });

    it("retourne une chaîne vide pour une date invalide", () => {
        expect(getWeekKey(new Date("not-a-date"))).toBe("");
    });
});

describe("planning — disponibilités indexées", () => {
    it("lit l'ancien format plat (jours à la racine)", () => {
        const index = buildAvailabilityIndex({ lundi: ["matin"], mardi: ["soir", "nuit"] });
        expect(index.legacy).toBe(true);
        expect(getAvailabilitySlots(index, "lundi", "2026-W53")).toEqual(["matin"]);
        expect(getAvailabilitySlots(index, "mardi", "2026-W53")).toEqual(["soir", "nuit"]);
        expect(getAvailabilitySlots(index, "dimanche", "2026-W53")).toEqual([]);
    });

    it("priorité override de semaine > template, sans recalcul par appel", () => {
        const raw = {
            template: { lundi: ["soir"], mardi: ["midi"] },
            weeks: { "2026-W53": { lundi: ["matin"] } },
        };
        const index = buildAvailabilityIndex(raw);
        expect(index.legacy).toBe(false);
        // Semaine personnalisée : l'override remplace le modèle, comme avant.
        expect(getWeekAvailability(index, "2026-W53")).toEqual({ lundi: ["matin"] });
        expect(getAvailabilitySlots(index, "lundi", "2026-W53")).toEqual(["matin"]);
        expect(getAvailabilitySlots(index, "mardi", "2026-W53")).toEqual([]);
        // Autre semaine : le modèle s'applique.
        expect(getAvailabilitySlots(index, "lundi", "2026-W52")).toEqual(["soir"]);
        expect(getAvailabilitySlots(index, "mardi", "2026-W52")).toEqual(["midi"]);
        // Raccourci hors index.
        expect(availabilityForDay(raw, "lundi", "2026-W52")).toEqual(["soir"]);
    });

    it("filtre les jours/créneaux inconnus et les clés de prototype", () => {
        const index = buildAvailabilityIndex({
            template: { lundi: ["matin", "aube", "matin", "soir"], dimanche: "soir" },
            weeks: { __proto__: { lundi: ["matin"] }, "2026-W53": { lundi: ["nuit"] } },
        });
        expect(getAvailabilitySlots(index, "lundi", "2026-W52")).toEqual(["matin", "soir"]);
        expect(getAvailabilitySlots(index, "dimanche", "2026-W52")).toEqual([]);
        expect(Object.prototype.hasOwnProperty.call(index.weeks, "__proto__")).toBe(false);
    });

    it("tolère une donnée absente ou corrompue (fail-closed → vide)", () => {
        for (const raw of [null, undefined, "lundi", 42, []]) {
            const index = buildAvailabilityIndex(raw);
            expect(index.template).toEqual({});
            expect(getAvailabilitySlots(index, "lundi", "2026-W53")).toEqual([]);
        }
    });
});

describe("planning — congés (fin optionnelle)", () => {
    it("gère une absence ouverte quand vacationEnd est null ou absent", () => {
        const openEnded = preparePlanningMembers([
            {
                id: "p1",
                vacationStart: "2026-12-28T10:00:00.000Z",
                vacationEnd: null,
            },
        ])[0];

        // Converti en dates locales pour rester indépendant du fuseau du poste.
        const start = new Date("2026-12-28T10:00:00.000Z");
        const dayAfter = new Date(start);
        dayAfter.setDate(dayAfter.getDate() + 1);
        const before = new Date(start);
        before.setDate(before.getDate() - 1);

        expect(openEnded.vacation.openEnded).toBe(true);
        expect(isOnVacation({ vacationStart: "2026-12-28T10:00:00.000Z", vacationEnd: null }, start)).toBe(true);
        expect(isOnVacation({ vacationStart: "2026-12-28T10:00:00.000Z", vacationEnd: null }, dayAfter)).toBe(true);
        expect(isOnVacation({ vacationStart: "2026-12-28T10:00:00.000Z", vacationEnd: null }, before)).toBe(false);
    });

    it("borne une absence fermée aux jours de début et de fin inclus", () => {
        const window = { vacationStart: "2026-12-28T09:00:00.000Z", vacationEnd: "2026-12-30T09:00:00.000Z" };
        const start = new Date("2026-12-28T09:00:00.000Z");
        const end = new Date("2026-12-30T09:00:00.000Z");
        const dayBefore = new Date(start);
        dayBefore.setDate(dayBefore.getDate() - 1);
        const dayAfter = new Date(end);
        dayAfter.setDate(dayAfter.getDate() + 1);
        const endNoon = new Date(end);
        endNoon.setHours(12, 0, 0, 0);

        expect(isOnVacation(window, start)).toBe(true);
        expect(isOnVacation(window, end)).toBe(true);
        expect(isOnVacation(window, endNoon)).toBe(true);
        expect(isOnVacation(window, dayBefore)).toBe(false);
        expect(isOnVacation(window, dayAfter)).toBe(false);
    });

    it("refuse une absence sans début ou avec des dates corrompues", () => {
        const date = new Date(2026, 11, 29);
        expect(isOnVacation({ vacationStart: null, vacationEnd: "2026-12-30T09:00:00.000Z" }, date)).toBe(false);
        expect(isOnVacation({ vacationStart: "corrompu", vacationEnd: null }, date)).toBe(false);
        expect(isOnVacation({ vacationStart: "2026-12-28T09:00:00.000Z", vacationEnd: "corrompu" }, date)).toBe(false);
    });
});

describe("planning — état hebdomadaire, résumés et filtres", () => {
    const monday = new Date(2026, 11, 28); // lundi 2026-W53
    const weekKey = getWeekKey(monday);
    const weekDates = weekDatesFrom(monday);

    const templateAll: Record<string, TimeSlot[]> = {
        lundi: ["soir"],
        mardi: ["soir"],
        mercredi: ["soir"],
        jeudi: ["soir"],
        vendredi: ["soir"],
        samedi: ["soir"],
        dimanche: ["soir"],
    };

    const members = [
        {
            id: "alice",
            pseudoDofus: "Alice",
            availability: { template: templateAll },
            vacationStart: monday.toISOString(),
            vacationEnd: null, // absence ouverte toute la semaine
        },
        {
            id: "bob",
            pseudoDofus: "Bob",
            availability: {
                template: templateAll,
                weeks: { [weekKey]: { lundi: ["matin"] } }, // override : seul lundi matin
            },
            vacationStart: null,
            vacationEnd: null,
        },
        {
            id: "carol",
            pseudoDofus: null,
            discordNickname: "Carol",
            discordRoleName: "Officier",
            availability: null,
            vacationStart: new Date(2026, 11, 29).toISOString(), // mardi
            vacationEnd: new Date(2026, 11, 30).toISOString(), // mercredi
        },
    ];

    const prepared = preparePlanningMembers(members);
    const states = prepared.map((entry) => computeMemberWeekState(entry, weekDates, weekKey));

    it("marque les congés (y compris sans fin) et n'additionne pas dispo + absent", () => {
        expect(states[0].hasVacation).toBe(true);
        expect(states[0].hasSlots).toBe(false);
        expect(states[0].days.lundi).toEqual({ vacation: true, slots: [] });

        expect(states[1].hasVacation).toBe(false);
        expect(states[1].hasSlots).toBe(true);
        expect(states[1].days.lundi).toEqual({ vacation: false, slots: ["matin"] });
        // Override de semaine remplace le modèle : mardi non défini.
        expect(states[1].days.mardi).toEqual({ vacation: false, slots: [] });

        expect(states[2].days.lundi.vacation).toBe(false);
        expect(states[2].days.mardi.vacation).toBe(true);
        expect(states[2].days.mercredi.vacation).toBe(true);
        expect(states[2].days.jeudi.vacation).toBe(false);
        expect(states[2].hasVacation).toBe(true);
        expect(states[2].hasSlots).toBe(false);
    });

    it("calcule les résumés par jour en une passe", () => {
        const summaries = summarizeDayStates(states);
        expect(summaries.lundi).toEqual({ available: 1, absent: 1 });
        expect(summaries.mardi).toEqual({ available: 0, absent: 2 });
        expect(summaries.mercredi).toEqual({ available: 0, absent: 2 });
        expect(summaries.jeudi).toEqual({ available: 0, absent: 1 });
        expect(summaries.dimanche).toEqual({ available: 0, absent: 1 });
    });

    it("filtre correctement Tous / Dispo / Congés", () => {
        expect(members.filter((_, idx) => matchesMemberFilter(states[idx], "ALL"))).toHaveLength(3);
        expect(members.filter((_, idx) => matchesMemberFilter(states[idx], "AVAILABLE")).map((m) => m.id)).toEqual(["bob"]);
        expect(members.filter((_, idx) => matchesMemberFilter(states[idx], "VACATION")).map((m) => m.id)).toEqual([
            "alice",
            "carol",
        ]);
    });

    it("résout le nom et le rôle (repli discordRoleName pour le DTO planning)", () => {
        expect(planningMemberName(members[0])).toBe("Alice");
        expect(planningMemberName(members[2])).toBe("Carol");
        expect(planningMemberRole(members[2])).toBe("Officier");
        expect(planningMemberRole({ id: "x", roleName: "Chef", discordRoleName: "Membre" })).toBe("Chef");
        expect(planningMemberRole({ id: "x" })).toBe("Membre");
    });
});

describe("planning — validation bornée", () => {
    it("accepte GlobalAvailability et l'ancien format plat", () => {
        expect(
            availabilityInputSchema.safeParse({
                template: { lundi: ["matin", "soir"] },
                weeks: { "2026-W01": { mardi: ["nuit"] } },
                dismissedWeek: "2026-W01",
                dismissedAt: "2026-01-01T00:00:00.000Z",
            }).success,
        ).toBe(true);
        expect(availabilityInputSchema.safeParse({ lundi: ["matin"] }).success).toBe(true);
        expect(availabilityInputSchema.safeParse({}).success).toBe(true);
        // Ancienne clé non paddée encore en base : toujours acceptée.
        expect(availabilityInputSchema.safeParse({ weeks: { "2026-W3": {} } }).success).toBe(true);
    });

    it("refuse les clés arbitraires, jours/créneaux inconnus et formats invalides", () => {
        expect(availabilityInputSchema.safeParse({ foo: [] }).success).toBe(false);
        expect(availabilityInputSchema.safeParse({ template: { lundi: ["matin"], foo: ["soir"] } }).success).toBe(false);
        expect(availabilityInputSchema.safeParse({ template: { lundi: ["aube"] } }).success).toBe(false);
        expect(availabilityInputSchema.safeParse({ template: { lundi: "matin" } }).success).toBe(false);
        expect(
            availabilityInputSchema.safeParse({ template: { lundi: ["matin", "midi", "soir", "nuit", "matin"] } }).success,
        ).toBe(false);
        expect(availabilityInputSchema.safeParse({ weeks: { "2026-W54": {} } }).success).toBe(false);
        expect(availabilityInputSchema.safeParse({ weeks: { "2026-W00": {} } }).success).toBe(false);
        expect(availabilityInputSchema.safeParse({ weeks: { semaine: {} } }).success).toBe(false);
        expect(availabilityInputSchema.safeParse(null).success).toBe(false);
        expect(availabilityInputSchema.safeParse("lundi").success).toBe(false);
        expect(availabilityInputSchema.safeParse([]).success).toBe(false);
    });

    it("borne le nombre de semaines personnalisées", () => {
        const weeks: Record<string, Record<string, string[]>> = {};
        for (let i = 0; i < 61; i += 1) {
            const year = 2020 + Math.floor(i / 52);
            const week = (i % 52) + 1;
            weeks[`${year}-W${String(week).padStart(2, "0")}`] = {};
        }
        expect(availabilityInputSchema.safeParse({ weeks }).success).toBe(false);
    });

    it("valide les bornes de dates de congé (fin null autorisée)", () => {
        expect(isVacationRangeValid("2026-12-28T09:00:00.000Z", "2026-12-30T09:00:00.000Z")).toBe(true);
        expect(isVacationRangeValid("2026-12-28T09:00:00.000Z", "2026-12-28T09:00:00.000Z")).toBe(true);
        expect(isVacationRangeValid("2026-12-28T09:00:00.000Z", null)).toBe(true);
        expect(isVacationRangeValid(null, null)).toBe(true);
        expect(isVacationRangeValid("2026-12-30T09:00:00.000Z", "2026-12-28T09:00:00.000Z")).toBe(false);
        expect(isVacationRangeValid(null, "2026-12-30T09:00:00.000Z")).toBe(false);
        expect(isVacationRangeValid("corrompu", null)).toBe(false);
        expect(isVacationRangeValid("2026-12-28T09:00:00.000Z", "corrompu")).toBe(false);
    });
});

describe("planning — gardes de non-régression (sources)", () => {
    it("la page Planning passe par le DTO léger et ne sérialise plus en JSON", () => {
        const page = codeOnly(read("src/app/dashboard/[guildId]/planning/page.tsx"));
        expect(page).not.toContain("getGuildMembers");
        expect(page).toContain("getPlanningMembers");
        expect(page).not.toContain("JSON.parse(JSON.stringify");
    });

    it("getPlanningMembers sélectionne strictement les champs utiles, sans Discord live", () => {
        const source = codeOnly(read("src/server/actions/planning-actions.ts"));
        expect(source).toContain("getPlanningMembers");
        expect(source).toContain("isModuleEnabled");
        expect(source).toContain("canViewAvailability");
        expect(source).toContain("isMember");
        for (const field of [
            "pseudoDofus: true",
            "discordNickname: true",
            "classe: true",
            "discordRoleName: true",
            "availability: true",
            "vacationStart: true",
            "vacationEnd: true",
            "vacationReason: true",
            "name: true",
            "image: true",
        ]) {
            expect(source).toContain(field);
        }
        expect(source).not.toContain("fresh: true");
        expect(source).not.toContain("listGuildMembers");
        expect(source).not.toContain("fetchGuildRoles");
        expect(source).not.toContain("legendaryCrafts");
        expect(source).not.toMatch(/\.\.\.[a-zA-Z_]\w*\b/);
    });

    it("le calendrier pré-indexe en useMemo, mémoïse les cellules/lignes et allège le rendu", () => {
        const source = codeOnly(read("src/components/directory/guild-absence-calendar.tsx"));
        expect(source).toContain("preparePlanningMembers");
        expect(source).toContain("computeMemberWeekState");
        expect(source).toContain("summarizeDayStates");
        expect(source).toContain("matchesMemberFilter");
        expect(source).toContain("memo(");
        expect(source).toContain("const PAGE_SIZE = 50;");
        expect(source).toContain("[content-visibility:auto]");
        expect(source).toContain("summaries[day]");
        expect(source).toContain("mobileSummary");
        expect(source).not.toContain("function availabilityForDay");
        expect(source).not.toContain("function isOnVacation");
        expect(source).not.toContain("const daySummary = (");
        expect(source).not.toContain("daySummary(mobileDay).available");
    });

    it("updateAvailability : schéma borné, rate limit, isMember, revalidation planning", () => {
        const source = codeOnly(read("src/server/actions/profile-actions.ts"));
        expect(source).not.toContain("availability: z.any()");
        expect(source).toContain("availabilityInputSchema");
        expect(source).toContain("isVacationRangeValid");

        const update = sliceOf(source, "export async function updateAvailability", "export async function dismissAvailabilityReminder");
        expect(update).toContain("rateLimit(");
        expect(update).toContain("!user.isMember");
        expect(update).toContain("revalidatePath(`/dashboard/${guildId}/planning`)");

        const vacation = sliceOf(source, "export async function updateVacationMode", "export async function updateNotificationPrefs");
        expect(vacation).toContain("rateLimit(");
        expect(vacation).toContain("revalidatePath(`/dashboard/${guildId}/planning`)");
        expect(source).toContain(".superRefine(");
    });

    it("le rappel hebdomadaire et son dismiss partagent la clé de semaine ISO paddée", () => {
        const source = codeOnly(read("src/server/actions/profile-actions.ts"));
        const dismiss = sliceOf(source, "export async function dismissAvailabilityReminder", "export async function updateVacationMode");
        expect(dismiss).toContain("getWeekKey(new Date())");
        expect(dismiss).not.toContain("getFullYear()}-W");

        const popup = codeOnly(read("src/components/dashboard/availability-reminder-popup.tsx"));
        expect(popup).toContain("getWeekKey");
        expect(popup).not.toContain("getISOWeek");

        const dashboard = codeOnly(read("src/app/dashboard/[guildId]/page.tsx"));
        expect(dashboard).toContain("getWeekKey");
        expect(dashboard).not.toContain("getISOWeek");

        const heatmap = codeOnly(read("src/components/profile/availability-heatmap.tsx"));
        expect(heatmap).toContain("getWeekKey");
        expect(heatmap).not.toMatch(/\bgetYear\(/);
    });

    it("la heatmap est nettoyée (plus de commentaire IA), accessible et sauvegarde fiable", () => {
        const raw = read("src/components/profile/availability-heatmap.tsx");
        expect(raw).not.toMatch(/Wait, I can't replace|rest of logic same as before|I will just replace|replace the whole block/i);
        expect(raw).not.toMatch(/\buseEffect\b/);

        const source = codeOnly(raw);
        expect(source).toContain("isOnVacation");
        expect(source).toContain("aria-pressed={isActive}");
        expect(source).toContain("Revenir au modèle");
        expect(source).toContain("resetWeekToTemplate");
        expect(source).toContain("Enregistré");
        expect(source).toContain("lastSavedDataRef");
    });
});
