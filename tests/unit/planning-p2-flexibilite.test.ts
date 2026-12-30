/**
 * Planning — lot P-2 : disponibilités flexibles v2, absences multiples et filtres.
 *
 * Couvre :
 *  - les plages horaires libres (pas de 30 min), fusion et conversion créneaux ↔ plages ;
 *  - la migration douce v1 → v2 (modèle + overrides de semaine → overrides de dates) ;
 *  - la purge des overrides de plus de 12 semaines ;
 *  - la lecture indexée v2 (template + override par date, override vide = indisponible) ;
 *  - les absences multiples (`ProfileAbsence`) et l'absence ouverte `endDate = null` ;
 *  - la sémantique des filtres « aujourd'hui » / « ce soir » (fail-closed hors semaine) ;
 *  - le schéma Zod v2 borné (pas, nombre de plages, nombre de dates, clés strictes) ;
 *  - les gardes de sources (sécurité actions, migration additive, UI accessible).
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { DAYS_OF_WEEK, TIME_SLOTS, type DayOfWeek } from "@/lib/dofus-assets";
import {
    MAX_DATE_OVERRIDES,
    MAX_PROFILE_ABSENCES,
    MAX_RANGES_PER_DAY,
    availabilityForDay,
    availabilityInputSchema,
    availabilityV2Schema,
    buildAvailabilityIndex,
    canAddProfileAbsence,
    computeMemberWeekState,
    findAbsenceOnDate,
    formatDateKey,
    getAvailabilityRangesForDate,
    getAvailabilitySlots,
    getAvailabilitySlotsForDate,
    getWeekKey,
    isAbsenceDateWithinBounds,
    isOnVacation,
    isVacationRangeValid,
    matchesMemberFilter,
    mergeAvailabilityRanges,
    migrateAvailabilityToV2,
    normalizeAvailabilityRanges,
    pickRepresentativeAbsence,
    preparePlanningMembers,
    purgeOldDateOverrides,
    rangesToSlots,
    slotsToRanges,
    type AvailabilityRange,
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

const NOW = new Date(2026, 11, 30, 12, 0, 0); // mercredi 30 décembre 2026

describe("planning P-2 — plages horaires libres", () => {
    it("normalise et fusionne les plages (pas de 30 min, chevauchement/adjacence)", () => {
        expect(normalizeAvailabilityRanges([])).toEqual([]);
        expect(normalizeAvailabilityRanges([
            { start: 18 * 60, end: 20 * 60 },
            { start: 20 * 60, end: 22 * 60 },
        ])).toEqual([{ start: 18 * 60, end: 22 * 60 }]);
        expect(normalizeAvailabilityRanges([
            { start: 14 * 60 + 15, end: 16 * 60 }, // pas de 15 min refusé
            { start: 14 * 60, end: 14 * 60 }, // plage vide refusée
            { start: 9 * 60, end: 11 * 60 },
        ])).toEqual([{ start: 9 * 60, end: 11 * 60 }]);
        // Anciens créneaux acceptés à la lecture pour la migration douce.
        expect(normalizeAvailabilityRanges(["matin", "soir"])).toEqual([
            { start: 6 * 60, end: 12 * 60 },
            { start: 18 * 60, end: 24 * 60 },
        ]);
    });

    it("borne le nombre de plages par jour à MAX_RANGES_PER_DAY", () => {
        const ranges: AvailabilityRange[] = [];
        for (let i = 0; i < 12; i += 1) {
            ranges.push({ start: i * 60, end: i * 60 + 30 });
        }
        expect(mergeAvailabilityRanges(ranges).length).toBeLessThanOrEqual(MAX_RANGES_PER_DAY);
    });

    it("convertit plages ↔ créneaux de 6 h (recouvrement positif)", () => {
        expect(slotsToRanges(["matin", "midi"])).toEqual([{ start: 6 * 60, end: 18 * 60 }]);
        expect(rangesToSlots([{ start: 14 * 60, end: 16 * 60 }])).toEqual(["midi"]);
        expect(rangesToSlots([{ start: 20 * 60, end: 23 * 60 }])).toEqual(["soir"]);
        expect(rangesToSlots([{ start: 17 * 60, end: 19 * 60 }])).toEqual(["midi", "soir"]);
        expect(rangesToSlots([])).toEqual([]);
        for (const slot of TIME_SLOTS) {
            expect(rangesToSlots(slotsToRanges([slot]))).toEqual([slot]);
        }
    });
});

describe("planning P-2 — migration douce v1 → v2 et purge", () => {
    it("convertit l'ancien format plat en modèle hebdomadaire de plages", () => {
        const migrated = migrateAvailabilityToV2({ lundi: ["matin"], samedi: ["soir"] }, NOW);
        expect(migrated.version).toBe(2);
        expect(migrated.template).toEqual({
            lundi: [{ start: 6 * 60, end: 12 * 60 }],
            samedi: [{ start: 18 * 60, end: 24 * 60 }],
        });
        expect(migrated.dates).toEqual({});
    });

    it("convertit les overrides de semaine v1 en overrides par date (7 jours) et purge > 12 semaines", () => {
        const migrated = migrateAvailabilityToV2({
            template: { lundi: ["soir"] },
            weeks: {
                "2026-W53": { lundi: ["matin"] },
                "2026-W01": { lundi: ["matin"] }, // > 12 semaines : purgée
            },
            dismissedWeek: "2026-W53",
            dismissedAt: "2026-12-28T00:00:00.000Z",
        }, NOW);

        expect(migrated.version).toBe(2);
        expect(migrated.template).toEqual({ lundi: [{ start: 18 * 60, end: 24 * 60 }] });
        // Un override de semaine remplaçait tout le modèle : les 7 dates sont matérialisées.
        expect(migrated.dates?.["2026-12-28"]).toEqual([{ start: 6 * 60, end: 12 * 60 }]);
        expect(migrated.dates?.["2026-12-29"]).toEqual([]);
        expect(migrated.dates?.["2027-01-03"]).toEqual([]);
        expect(migrated.dates?.["2025-12-29"]).toBeUndefined();
        expect(self_keys(migrated.dates)).toHaveLength(7);
        expect(migrated.dismissedWeek).toBe("2026-W53");
        expect(migrated.dismissedAt).toBe("2026-12-28T00:00:00.000Z");
    });

    it("conserve le v2 valide et purge les dates anciennes", () => {
        const migrated = migrateAvailabilityToV2({
            version: 2,
            template: { mardi: [{ start: 20 * 60, end: 22 * 60 }] },
            dates: {
                "2026-01-05": [{ start: 8 * 60, end: 10 * 60 }],
                "2027-01-05": [{ start: 14 * 60, end: 16 * 60 }],
            },
        }, NOW);
        expect(migrated.template).toEqual({ mardi: [{ start: 20 * 60, end: 22 * 60 }] });
        expect(migrated.dates?.["2026-01-05"]).toBeUndefined();
        expect(migrated.dates?.["2027-01-05"]).toEqual([{ start: 14 * 60, end: 16 * 60 }]);
    });

    it("purge exactement au seuil de 12 semaines", () => {
        const dates = {
            "2026-10-06": [{ start: 0, end: 60 }], // veille du seuil (cutoff 07/10/2026)
            "2026-10-07": [],
        };
        const purged = purgeOldDateOverrides(dates, NOW);
        expect(purged["2026-10-06"]).toBeUndefined();
        expect(purged["2026-10-07"]).toEqual([]);
    });
});

function self_keys(record: Record<string, unknown> | undefined): string[] {
    return Object.keys(record ?? {});
}

describe("planning P-2 — lecture indexée v2 et overrides par date", () => {
    const monday = new Date(2026, 11, 28);
    const weekDates = weekDatesFrom(monday);
    const weekKey = getWeekKey(monday);
    const raw = {
        version: 2,
        template: {
            lundi: [{ start: 18 * 60, end: 22 * 60 }],
            mardi: [{ start: 9 * 60, end: 12 * 60 }],
        },
        dates: {
            "2026-12-28": [{ start: 14 * 60, end: 16 * 60 }],
            "2026-12-29": [], // indisponible explicitement ce jour
            "2026-12-30": [{ start: 20 * 60, end: 23 * 60 }],
        },
    };

    it("priorité override de date > modèle (override vide = indisponible)", () => {
        const index = buildAvailabilityIndex(raw);
        expect(index.version).toBe(2);
        expect(index.legacy).toBe(false);
        expect(getAvailabilityRangesForDate(index, weekDates.lundi)).toEqual([{ start: 14 * 60, end: 16 * 60 }]);
        expect(getAvailabilitySlotsForDate(index, "lundi", weekDates.lundi, weekKey)).toEqual(["midi"]);
        expect(getAvailabilitySlotsForDate(index, "mardi", weekDates.mardi, weekKey)).toEqual([]);
        expect(getAvailabilitySlotsForDate(index, "mercredi", weekDates.mercredi, weekKey)).toEqual(["soir"]);
        // Jour sans override : modèle (ici jeudi n'a aucune plage modèle).
        expect(getAvailabilityRangesForDate(index, weekDates.jeudi)).toEqual([]);
        const index2 = buildAvailabilityIndex(raw);
        // Lundi suivant, hors override : le modèle s'applique.
        expect(getAvailabilitySlotsForDate(index2, "lundi", new Date(2027, 0, 4), "2027-W01")).toEqual(["soir"]);
        expect(weekDates.jeudi.getDay()).toBe(4);
        // Compat : les créneaux dérivés du modèle restent lisibles par getAvailabilitySlots.
        expect(getAvailabilitySlots(index2, "lundi", "2027-W01")).toEqual(["soir"]);
        expect(availabilityForDay(raw, "mardi", "2027-W01")).toEqual(["matin"]);
    });

    it("computeMemberWeekState applique les overrides de date et les absences multiples", () => {
        const member = {
            id: "p1",
            pseudoDofus: "Alice",
            availability: raw,
            absences: [
                { id: "a1", startDate: new Date(2026, 11, 29, 12).toISOString(), endDate: new Date(2026, 11, 29, 12).toISOString(), reason: "Examens" },
                { id: "a2", startDate: new Date(2026, 11, 31, 12).toISOString(), endDate: null, reason: "Vacances" },
            ],
        };
        const prepared = preparePlanningMembers([member])[0];
        const state = computeMemberWeekState(prepared, weekDates, weekKey);
        expect(state.days.lundi).toEqual({ vacation: false, slots: ["midi"] });
        expect(state.days.mardi).toEqual({ vacation: true, slots: [] });
        expect(state.days.mercredi.vacation).toBe(false);
        expect(state.days.mercredi.slots).toEqual(["soir"]);
        expect(state.days.jeudi.vacation).toBe(true); // absence ouverte depuis jeudi
        expect(state.days.dimanche.vacation).toBe(true);
        expect(state.hasVacation).toBe(true);
        expect(findAbsenceOnDate(prepared, weekDates.mardi)?.reason).toBe("Examens");
        expect(findAbsenceOnDate(prepared, weekDates.jeudi)?.reason).toBe("Vacances");
        expect(findAbsenceOnDate(prepared, weekDates.vendredi)?.reason).toBe("Vacances");
        expect(findAbsenceOnDate(prepared, weekDates.lundi)).toBeNull();
    });

    it("repli legacy si absences absentes ou vides (rétro-compatibilité planning)", () => {
        const legacyMember = {
            id: "p2",
            vacationStart: "2026-12-29T00:00:00.000Z",
            vacationEnd: null,
            vacationReason: "Congé",
        };
        const prepared = preparePlanningMembers([legacyMember])[0];
        expect(isOnVacation(legacyMember, weekDates.mardi)).toBe(true);
        expect(isOnVacation(legacyMember, weekDates.lundi)).toBe(false);
        expect(prepared.vacation.openEnded).toBe(true);
        expect(findAbsenceOnDate(prepared, weekDates.mercredi)?.reason).toBe("Congé");

        const emptyAbsences = { ...legacyMember, absences: [] };
        expect(isOnVacation(emptyAbsences, weekDates.mercredi)).toBe(true);
    });
});

describe("planning P-2 — filtres « aujourd'hui » / « ce soir »", () => {
    const monday = new Date(2026, 11, 28);
    const weekDates = weekDatesFrom(monday);
    const weekKey = getWeekKey(monday);

    function stateOf(member: Record<string, unknown>) {
        const prepared = preparePlanningMembers([{ id: "m", ...member }])[0];
        return computeMemberWeekState(prepared, weekDates, weekKey);
    }

    it("« aujourd'hui » exige une dispo le jour courant, hors congé", () => {
        const dispoMardi = stateOf({ availability: { version: 2, template: { mardi: [{ start: 20 * 60, end: 22 * 60 }] } } });
        expect(matchesMemberFilter(dispoMardi, "TODAY", { day: "mardi" })).toBe(true);
        expect(matchesMemberFilter(dispoMardi, "TODAY", { day: "lundi" })).toBe(false);
        // Fail-closed sans jour courant (semaine passée/future).
        expect(matchesMemberFilter(dispoMardi, "TODAY")).toBe(false);
        expect(matchesMemberFilter(dispoMardi, "TONIGHT")).toBe(false);

        const enCongesMardi = stateOf({
            availability: { version: 2, template: { mardi: [{ start: 20 * 60, end: 22 * 60 }] } },
            absences: [{ id: "a", startDate: new Date(2026, 11, 29, 12).toISOString(), endDate: null, reason: "Congé" }],
        });
        expect(matchesMemberFilter(enCongesMardi, "TODAY", { day: "mardi" })).toBe(false);
        expect(matchesMemberFilter(enCongesMardi, "TONIGHT", { day: "mardi" })).toBe(false);
    });

    it("« ce soir » exige le créneau soirée (18h-00h) le jour courant", () => {
        const matin = stateOf({ availability: { version: 2, template: { mardi: [{ start: 8 * 60, end: 10 * 60 }] } } });
        expect(matchesMemberFilter(matin, "TODAY", { day: "mardi" })).toBe(true);
        expect(matchesMemberFilter(matin, "TONIGHT", { day: "mardi" })).toBe(false);

        const soir = stateOf({ availability: { version: 2, template: { mardi: [{ start: 20 * 60, end: 23 * 60 }] } } });
        expect(matchesMemberFilter(soir, "TONIGHT", { day: "mardi" })).toBe(true);
        // Override de date vide : plus dispo mardi même si le modèle dit soir.
        const overrideVide = stateOf({
            availability: {
                version: 2,
                template: { mardi: [{ start: 20 * 60, end: 23 * 60 }] },
                dates: { "2026-12-29": [] },
            },
        });
        expect(matchesMemberFilter(overrideVide, "TONIGHT", { day: "mardi" })).toBe(false);
        expect(matchesMemberFilter(overrideVide, "AVAILABLE")).toBe(false);
    });
});

describe("planning P-2 — absences multiples et bornes", () => {
    it("sélectionne l'absence représentative pour la compat legacy", () => {
        const now = new Date(2026, 11, 30, 12, 0, 0);
        const absences = [
            { id: "old", startDate: new Date(2026, 5, 1), endDate: new Date(2026, 5, 5) },
            { id: "active", startDate: new Date(2026, 11, 28), endDate: null },
            { id: "future", startDate: new Date(2027, 0, 10), endDate: new Date(2027, 0, 12) },
        ];
        expect(pickRepresentativeAbsence(absences, now)?.id).toBe("active");
        expect(pickRepresentativeAbsence(absences.slice(0, 1).concat(absences.slice(2)), now)?.id).toBe("future");
        expect(pickRepresentativeAbsence(absences.slice(0, 1), now)?.id).toBe("old");
        expect(pickRepresentativeAbsence([], now)).toBeNull();
    });

    it("borne le nombre d'absences par profil", () => {
        expect(canAddProfileAbsence(0)).toBe(true);
        expect(canAddProfileAbsence(MAX_PROFILE_ABSENCES - 1)).toBe(true);
        expect(canAddProfileAbsence(MAX_PROFILE_ABSENCES)).toBe(false);
        expect(canAddProfileAbsence(Number.NaN)).toBe(false);
        expect(canAddProfileAbsence(-1)).toBe(true);
    });

    it("borne les dates d'absence (2020 → 2100) et valide les plages", () => {
        expect(isAbsenceDateWithinBounds("2026-12-28T09:00:00.000Z")).toBe(true);
        expect(isAbsenceDateWithinBounds("2019-12-31T09:00:00.000Z")).toBe(false);
        expect(isAbsenceDateWithinBounds("2101-01-01T09:00:00.000Z")).toBe(false);
        expect(isAbsenceDateWithinBounds(null)).toBe(false);
        expect(isAbsenceDateWithinBounds("corrompu")).toBe(false);
        expect(isVacationRangeValid("2026-12-28T09:00:00.000Z", null)).toBe(true);
    });
});

describe("planning P-2 — schéma Zod v2 borné", () => {
    it("accepte un modèle v2 valide", () => {
        expect(availabilityV2Schema.safeParse({
            version: 2,
            template: {
                lundi: [{ start: 18 * 60, end: 22 * 60 }],
                samedi: [{ start: 14 * 60, end: 18 * 60 }],
            },
            dates: { "2027-01-05": [{ start: 20 * 60, end: 23 * 60 }], "2027-01-06": [] },
            dismissedWeek: "2026-W53",
            dismissedAt: "2026-12-28T00:00:00.000Z",
        }).success).toBe(true);
        expect(availabilityInputSchema.safeParse({ version: 2, template: { lundi: [{ start: 0, end: 24 * 60 }] } }).success).toBe(true);
    });

    it("refuse clés inconnues, pas invalide, plage inversée, date invalide, bornes dépassées", () => {
        expect(availabilityV2Schema.safeParse({ version: 2, foo: [] }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 2, template: { lundi: [{ start: 0, end: 60, extra: 1 }] } }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 2, template: { lundi: [{ start: 15, end: 60 }] } }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 2, template: { lundi: [{ start: 120, end: 120 }] } }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 2, template: { lundi: [{ start: 120, end: 60 }] } }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 2, template: { lundi: [{ start: 0, end: 24 * 60 + 30 }] } }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 2, dates: { "2026-02-30": [] } }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 2, dates: { "05/01/2027": [] } }).success).toBe(false);
        expect(availabilityV2Schema.safeParse({ version: 1, template: {} }).success).toBe(false);
    });

    it("borne le nombre de plages par jour et le nombre d'overrides de dates", () => {
        const tooManyRanges = Array.from({ length: MAX_RANGES_PER_DAY + 1 }, (_, i) => ({
            start: i * 30,
            end: i * 30 + 30,
        }));
        expect(availabilityV2Schema.safeParse({ version: 2, template: { lundi: tooManyRanges } }).success).toBe(false);

        const dates: Record<string, AvailabilityRange[]> = {};
        for (let i = 0; i <= MAX_DATE_OVERRIDES; i += 1) {
            const date = new Date(2027, 0, 1 + i);
            dates[formatDateKey(date)] = [];
        }
        expect(availabilityV2Schema.safeParse({ version: 2, dates }).success).toBe(false);
        delete dates[Object.keys(dates)[0]];
        expect(availabilityV2Schema.safeParse({ version: 2, dates }).success).toBe(true);

        // 53 semaines distinctes (même sous 180 dates) : refusé (borne 52 semaines).
        const manyWeeks: Record<string, AvailabilityRange[]> = {};
        for (let i = 0; i < 53; i += 1) {
            const date = new Date(2027, 0, 4 + i * 7);
            manyWeeks[formatDateKey(date)] = [];
        }
        expect(availabilityV2Schema.safeParse({ version: 2, dates: manyWeeks }).success).toBe(false);
    });
});

describe("planning P-2 — gardes de sources (sécurité, migration, UI)", () => {
    it("ProfileAbsence : schéma, migration additive idempotente et script de backfill", () => {
        const schema = read("prisma/schema.prisma");
        const model = sliceOf(schema, "model ProfileAbsence", "}");
        expect(model).toContain("profileId");
        expect(model).toContain("guildId");
        expect(model).toContain("startDate");
        expect(model).toContain("endDate");
        expect(model).toContain("reason");
        expect(model).toContain("visibility");
        expect(model).toContain("@@index([profileId, startDate])");
        expect(model).toContain("@@index([guildId, startDate, endDate])");
        expect(schema).toContain("absences                   ProfileAbsence[]");
        expect(schema).toContain("profileAbsences                  ProfileAbsence[]");

        const migrationPath = "prisma/migrations/20271230120000_add_profile_absences/migration.sql";
        expect(existsSync(migrationPath)).toBe(true);
        const migration = read(migrationPath);
        expect(migration).toContain('CREATE TABLE IF NOT EXISTS "ProfileAbsence"');
        expect(migration).toContain("CREATE INDEX IF NOT EXISTS");
        expect(migration).toContain("pg_constraint");
        expect(migration).toContain('ON CONFLICT ("id") DO NOTHING');
        expect(migration).not.toMatch(/\bDROP\s+(?:TABLE|COLUMN)\b/i);

        const backfillPath = "scripts/backfill-profile-absences.ts";
        expect(existsSync(backfillPath)).toBe(true);
        const backfill = codeOnly(read(backfillPath));
        expect(backfill).toContain("--execute");
        expect(backfill).toContain("upsert(");
        expect(backfill).toContain("legacy_${profile.id}");
        expect(backfill).toContain("_count: { select: { absences: true } }");
    });

    it("actions : auth/RBAC/isolation/rate limit/Zod et revalidation planning", () => {
        const source = codeOnly(read("src/server/actions/profile-actions.ts"));

        const update = sliceOf(source, "export async function updateAvailability", "export async function dismissAvailabilityReminder");
        expect(update).toContain("rateLimit(");
        expect(update).toContain("!user.isMember");
        expect(update).toContain("migrateAvailabilityToV2(");
        expect(update).toContain("revalidatePath(`/dashboard/${guildId}/planning`)");

        const vacation = sliceOf(source, "export async function updateVacationMode", "export async function deleteProfileAbsence");
        expect(vacation).toContain("rateLimit(");
        expect(vacation).toContain("!user.isMember");
        expect(vacation).toContain("canEditVacation");
        expect(vacation).toContain("profileAbsence.findFirst");
        expect(vacation).toContain("profileId: profile.id, guildId: guildConfig.id");
        expect(vacation).toContain("canAddProfileAbsence");
        expect(vacation).toContain("syncLegacyVacationColumns");
        expect(vacation).toContain("revalidatePath(`/dashboard/${guildId}/profile`)");
        expect(vacation).toContain("revalidatePath(`/dashboard/${guildId}/planning`)");

        const del = sliceOf(source, "export async function deleteProfileAbsence", "export async function updateNotificationPrefs");
        expect(del).toContain("rateLimit(");
        expect(del).toContain("!user.isMember");
        expect(del).toContain("canEditVacation");
        expect(del).toContain("deleteMany(");
        expect(del).toContain("id: absenceId, profileId: profile.id, guildId: guildConfig.id");
        expect(del).toContain("revalidatePath(`/dashboard/${guildId}/planning`)");

        expect(source).toContain("isAbsenceDateWithinBounds");
        expect(source).toContain("absenceVisibility: z.enum([\"GUILD\", \"PRIVATE\"])");
        expect(source).toContain("DeleteAbsenceSchema");
        expect(source).not.toContain("console.log");
    });

    it("planning-actions sélectionne les absences multiples avec select strict", () => {
        const source = codeOnly(read("src/server/actions/planning-actions.ts"));
        expect(source).toContain("absences: {");
        expect(source).toContain("startDate: true");
        expect(source).toContain("endDate: true");
        expect(source).toContain("reason: true");
        expect(source).toContain("visibility: true");
        expect(source).toContain('absence.visibility === "PRIVATE" ? null');
        expect(source).not.toMatch(/\.\.\.[a-zA-Z_]\w*\b/);
        expect(source).not.toContain("console.log");
    });

    it("heatmap : sauvegarde fiabilisée (bouton Enregistrer, annulation, reset) sans debounce silencieux", () => {
        const raw = read("src/components/profile/availability-heatmap.tsx");
        expect(raw).not.toMatch(/\buseEffect\b/);
        expect(raw).not.toContain("useDebouncedCallback");
        const source = codeOnly(raw);
        expect(source).toContain("Enregistrer");
        expect(source).toContain("Annuler");
        expect(source).toContain("lastSavedDataRef");
        expect(source).toContain("resetWeekToTemplate");
        expect(source).toContain("Revenir au modèle");
        expect(source).toContain("migrateAvailabilityToV2");
        expect(source).toContain("aria-pressed={isActive}");
        expect(source).toContain("isOnVacation");
        expect(source).toContain("MAX_RANGES_PER_DAY");
        expect(source).not.toContain("console.log");
    });

    it("calendrier : filtres corrigés, motif d'absence accessible et absence ouverte", () => {
        const source = codeOnly(read("src/components/directory/guild-absence-calendar.tsx"));
        expect(source).toContain("findAbsenceOnDate");
        expect(source).toContain("TODAY");
        expect(source).toContain("TONIGHT");
        expect(source).toContain("Dispo aujourd'hui");
        expect(source).toContain("Dispo ce soir");
        expect(source).toContain("effectiveFilter");
        expect(source).toContain("absenceReasons");
        expect(source).toContain('role="img"');
        expect(source).toContain("aria-label={label}");
        expect(source).toContain("aria-label={`${info.label} (${info.hours})`}");
        expect(source).not.toContain("AlertCircle");
        expect(source).not.toContain("console.log");
    });

    it("UI absences multiples : profil et édition planning partagent le gestionnaire", () => {
        const vacation = codeOnly(read("src/components/profile/vacation-mode.tsx"));
        expect(vacation).toContain("absences");
        expect(vacation).toContain("onDelete");
        expect(vacation).toContain("visibility");
        expect(vacation).toContain("PRIVATE");
        expect(vacation).toContain("MAX_PROFILE_ABSENCES");
        expect(vacation).toContain("Supprimer l'absence");
        expect(vacation).toContain("Modifier l'absence");
        expect(vacation).not.toContain("console.log");

        const edit = codeOnly(read("src/components/directory/planning-edit-button.tsx"));
        expect(edit).toContain("deleteProfileAbsence");
        expect(edit).toContain("absences={absences}");
        expect(edit).toContain("onDelete={handleVacationDelete}");

        const bento = codeOnly(read("src/components/profile/profile-bento-grid.tsx"));
        expect(bento).toContain("deleteProfileAbsence");
        expect(bento).toContain("absences={localProfile.absences ?? []}");
        expect(bento).toContain("onDelete={handleVacationDelete}");
    });
});
