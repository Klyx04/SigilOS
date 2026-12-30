/**
 * Planning — lot P-3 : DA Gouache et ergonomie (sans migration).
 *
 * Gardes :
 *  - plus d'icône d'alerte (`AlertCircle`) dans les cellules « non défini » ;
 *  - 4 teintes de créneaux distinctes et centralisées (helper partagé + jetons DA) ;
 *  - bandeau « Meilleurs créneaux » calculé en O(n) (`computeBestSlots`) ;
 *  - onglet « Absences » avec `VacationMode` dans la modale d'édition ;
 *  - zéro palette en dur / hex / flou / rayon excessif / ombre / `font-black` ;
 *  - classes `.da-planning-*` et jetons `--da-planning-slot-*` présents.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DAYS_OF_WEEK, TIME_SLOTS, type DayOfWeek, type TimeSlot } from "@/lib/dofus-assets";
import { computeBestSlots, type MemberWeekState } from "@/lib/planning-availability";
import { PLANNING_SLOTS, PLANNING_SLOT_ORDER } from "@/lib/planning-slots";

const PAGE = "src/app/dashboard/[guildId]/planning/page.tsx";
const CALENDAR = "src/components/directory/guild-absence-calendar.tsx";
const EDIT = "src/components/directory/planning-edit-button.tsx";
const HEATMAP = "src/components/profile/availability-heatmap.tsx";
const VACATION = "src/components/profile/vacation-mode.tsx";
const POPUP = "src/components/dashboard/availability-reminder-popup.tsx";
const SLOTS_HELPER = "src/lib/planning-slots.ts";
const CSS = "src/app/da-wakfu.css";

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

function weekState(
    slotsByDay: Partial<Record<DayOfWeek, TimeSlot[]>>,
    vacationDays: DayOfWeek[] = [],
): MemberWeekState {
    const days = {} as MemberWeekState["days"];
    for (const day of DAYS_OF_WEEK) {
        const vacation = vacationDays.includes(day);
        days[day] = { vacation, slots: vacation ? [] : (slotsByDay[day] ?? []) };
    }
    const hasVacation = vacationDays.length > 0;
    const hasSlots = DAYS_OF_WEEK.some((day) => days[day].slots.length > 0);
    return { days, hasVacation, hasSlots };
}

describe("Planning P-3 — cellules neutres et 4 créneaux unifiés", () => {
    it("SlotCell n'affiche plus AlertCircle : état neutre « — » avec title conservé", () => {
        const source = codeOnly(read(CALENDAR));
        expect(source).not.toContain("AlertCircle");
        const slotCell = sliceOf(source, "const SlotCell = memo(", "const DesktopRow = memo(");
        expect(slotCell).not.toContain("AlertCircle");
        expect(slotCell).toContain("Disponibilité non définie");
        expect(slotCell).toContain("—");
        expect(slotCell).toContain("da-planning-empty");
    });

    it("les 4 créneaux partagent un helper unique avec 4 teintes distinctes", () => {
        expect(PLANNING_SLOT_ORDER).toEqual([...TIME_SLOTS]);
        const tones = new Set<string>();
        const icons = new Set<string>();
        for (const slot of TIME_SLOTS) {
            const meta = PLANNING_SLOTS[slot];
            expect(meta.slot).toBe(slot);
            expect(meta.label.length).toBeGreaterThan(0);
            expect(meta.hours.length).toBeGreaterThan(0);
            expect(meta.tone).toBe(`da-planning-slot--${slot}`);
            expect(meta.tone).toMatch(/^da-planning-slot--/);
            tones.add(meta.tone);
            icons.add(meta.icon);
        }
        expect(tones.size).toBe(4);
        expect(icons.size).toBe(4);

        const calendar = codeOnly(read(CALENDAR));
        const heatmap = codeOnly(read(HEATMAP));
        expect(calendar).toContain("PLANNING_SLOTS");
        expect(heatmap).toContain("PLANNING_SLOTS");
        // Plus de tables de couleurs dupliquées entre calendrier et heatmap.
        expect(calendar).not.toContain("const SLOT_INFO");
        expect(heatmap).not.toContain("TIME_SLOT_COLORS");
        expect(heatmap).not.toContain("TIME_SLOT_ICONS");
        expect(heatmap).not.toContain("TIME_SLOT_LABELS");
        expect(heatmap).not.toContain("TIME_SLOT_HOURS");
    });

    it("le CSS porte les 4 jetons DA distincts et les classes de teinte", () => {
        const css = read(CSS);
        expect(css).toMatch(/--da-planning-slot-matin:\s*var\(--da-amber\)/);
        expect(css).toMatch(/--da-planning-slot-midi:\s*var\(--da-ok\)/);
        expect(css).toMatch(/--da-planning-slot-soir:\s*var\(--da-warn\)/);
        expect(css).toMatch(/--da-planning-slot-nuit:\s*#79c7d4/);
        expect(css).toMatch(/--da-planning-slot-nuit:\s*#177a8e/);
        for (const slot of TIME_SLOTS) {
            expect(css).toContain(`.da-planning-slot--${slot}`);
        }
        expect(css).toContain(".da-planning-slot-chip");
        expect(css).toContain(".da-planning-slot-dot");
        expect(css).toContain(".da-planning-heat-cell");
    });
});

describe("Planning P-3 — bandeau meilleurs créneaux", () => {
    it("calcule le top 3 des créneaux en une passe, sans compter les congés", () => {
        const states = [
            weekState({ jeudi: ["soir"], lundi: ["matin"] }),
            weekState({ jeudi: ["soir"], lundi: ["matin"] }),
            weekState({ jeudi: ["soir"], mardi: ["nuit"] }),
            // En congé le jeudi : ses créneaux ne doivent jamais compter.
            weekState({ jeudi: ["soir"] }, ["jeudi"]),
        ];

        expect(computeBestSlots(states, 3)).toEqual([
            { day: "jeudi", slot: "soir", count: 3 },
            { day: "lundi", slot: "matin", count: 2 },
            { day: "mardi", slot: "nuit", count: 1 },
        ]);
        expect(computeBestSlots(states, 2)).toHaveLength(2);
        expect(computeBestSlots([], 3)).toEqual([]);
    });

    it("affiche le bandeau dans le calendrier, calculé en useMemo", () => {
        const source = codeOnly(read(CALENDAR));
        expect(source).toContain("Meilleurs créneaux");
        expect(source).toContain("computeBestSlots");
        expect(source).toContain("da-planning-best");
        expect(source).toContain("bestSlots");
        expect(source).toContain("dispo");
    });
});

describe("Planning P-3 — absences dans la modale d'édition", () => {
    it("PlanningEditButton propose les onglets Disponibilités / Absences avec VacationMode", () => {
        const source = codeOnly(read(EDIT));
        expect(source).toContain("VacationMode");
        expect(source).toContain("updateVacationMode");
        expect(source).toContain("Absences");
        expect(source).toContain("Disponibilités");
        expect(source).toContain('role="tablist"');
        expect(source).toContain("aria-selected");
        expect(source).toContain("handleVacationSave");
        expect(source).toContain("hasAbsenceChannel");
        expect(source).toContain("router.refresh()");
        expect(source).toContain("da-planning-edit-tabs");
        expect(source).toContain("da-planning-edit-tab");
    });

    it("la page transmet les données d'absence au bouton d'édition et utilise le picto Dofus officiel", () => {
        const page = codeOnly(read(PAGE));
        for (const prop of [
            "vacationNotify",
            "vacationReason",
            "profileId",
            "pseudo",
            "hasAbsenceChannel",
            "absenceChannelId",
        ]) {
            expect(page, `prop/requête absente : ${prop}`).toContain(prop);
        }
        expect(page).toContain("/assets/dofus/modules/calendar.png");
        expect(page).not.toContain("CalendarClock");
    });
});

describe("Planning P-3 — garde DA (pas de palette, hex, flou, ombre, rayon excessif)", () => {
    const TARGETS = [PAGE, CALENDAR, EDIT, HEATMAP, VACATION, POPUP, SLOTS_HELPER];
    const FORBIDDEN: Array<[string, RegExp]> = [
        [
            "palette en dur",
            /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/,
        ],
        ["couleur hexadécimale", /#[0-9a-fA-F]{3,8}\b/],
        ["rayon > 12 px", /\brounded-(?:2xl|3xl|\[2rem\])\b/],
        ["flou", /\bbackdrop-blur|\bblur-(?:xl|2xl|3xl|\[)/],
        ["ombre", /\bshadow-(?:sm|md|lg|xl|2xl)\b/],
        ["dégradé", /\bbg-gradient-to-/],
        ["glass", /\bglass-premium\b/],
        ["font-black", /\bfont-black\b/],
        ["tracking-widest", /\btracking-widest\b/],
        ["emoji-icône", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u],
    ];

    for (const file of TARGETS) {
        it(`${file} reste dans les tokens DA`, () => {
            const source = codeOnly(read(file));
            for (const [label, pattern] of FORBIDDEN) {
                expect(pattern.test(source), `${label} détecté dans ${file}`).toBe(false);
            }
        });
    }

    it("les classes da-planning-* tokenées sont présentes et utilisées", () => {
        const css = read(CSS);
        for (const selector of [
            ".da-planning-best",
            ".da-planning-board",
            ".da-planning-row",
            ".da-planning-daycell",
            ".da-planning-filter",
            ".da-planning-daytab",
            ".da-planning-legend",
            ".da-planning-empty",
            ".da-planning-absence",
            ".da-planning-edit-btn",
            ".da-planning-edit-tabs",
        ]) {
            expect(css, `sélecteur CSS absent : ${selector}`).toContain(selector);
        }
        const calendar = codeOnly(read(CALENDAR));
        expect(calendar).toContain("da-planning-board");
        expect(calendar).toContain("da-planning-best");
        expect(calendar).toContain("da-planning-legend");
        expect(calendar).toContain("da-planning-day-summary");
        const heatmap = codeOnly(read(HEATMAP));
        expect(heatmap).toContain("da-planning-heat-cell");
        expect(heatmap).toContain("da-planning-slot");
    });
});
