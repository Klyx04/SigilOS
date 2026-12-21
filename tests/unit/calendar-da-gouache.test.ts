/**
 * Garde DA Gouache du module Calendrier des Événements.
 *
 * Toute la page, la grille, les cartes, les widgets, les formulaires et les modales
 * (création/édition, détail, clôture raid, Discord, inscription) passent sous la
 * portée DA (`DA_DASHBOARD_SCOPE`, bloc Émeraude) et perdent les motifs hors DA
 * mesurés : palettes en dur, noir/blanc, `font-black`, majuscules et interlettrage
 * décoratifs, rayons > 8 px, ombres, flou d'arrière-plan, dégradés, animations
 * gratuites et zooms au survol. Une illustration originale Gouache (skill
 * `illustrations-gouache`) orne l'en-tête du module.
 * On lit les sources (pas de rendu) : habillage seul, la logique reste couverte
 * par les tests calendrier existants.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";

const PAGE = "src/app/dashboard/[guildId]/calendar/page.tsx";
const C = "src/components/calendar";
const ILLUSTRATION = "public/assets/illustrations/calendar/entete-calendrier.webp";

function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function read(path: string): string {
    return codeOnly(readFileSync(path, "utf8"));
}

const SURFACES = [
    ["page", read(PAGE)],
    ["CalendarDashboard", read(`${C}/calendar-dashboard.tsx`)],
    ["CalendarGrid", read(`${C}/calendar-grid.tsx`)],
    ["EventCard", read(`${C}/event-card.tsx`)],
    ["EventDetailModal", read(`${C}/event-detail-modal.tsx`)],
    ["EventForm", read(`${C}/event-form.tsx`)],
    ["CalendarDiscordDialog", read(`${C}/calendar-discord-dialog.tsx`)],
    ["RegistrationModal", read(`${C}/registration-modal.tsx`)],
    ["MissionPicker", read(`${C}/mission-picker.tsx`)],
    ["UpcomingEventsWidget", read(`${C}/upcoming-events-widget.tsx`)],
    ["FeaturedEventsCarousel", read(`${C}/featured-events-carousel.tsx`)],
] as const;

const MODALS = [
    ["EventDetailModal", read(`${C}/event-detail-modal.tsx`)],
    ["CalendarDiscordDialog", read(`${C}/calendar-discord-dialog.tsx`)],
    ["RegistrationModal", read(`${C}/registration-modal.tsx`)],
] as const;

/** Fichiers qui montent des DialogContent : chaque occurrence doit porter la portée DA. */
const DIALOG_FILES = [
    ["CalendarDashboard", read(`${C}/calendar-dashboard.tsx`), 3],
    ["EventDetailModal", read(`${C}/event-detail-modal.tsx`), 4],
    ["CalendarDiscordDialog", read(`${C}/calendar-discord-dialog.tsx`), 1],
    ["RegistrationModal", read(`${C}/registration-modal.tsx`), 1],
] as const;

const FORBIDDEN = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline|decoration|accent|caret)-(?:[a-z]+-)?(?:zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b/],
    ["noir/blanc en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:black|white)(?:\/[0-9]+)?\b/],
    ["hex en dur", /\[#[0-9a-fA-F]{3,8}\]/],
    ["font-black", /\bfont-black\b|\bfont-extrabold\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 8 px", /\brounded-(?:xl|2xl|3xl)\b/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|\bblur-(?:sm|md|lg|xl|2xl|3xl|\[)/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["ombre", /\bshadow(?:-\S+)?\b/],
    ["interlettrage décoratif", /\btracking-(?:widest|wider|wide|\[[^\]]+\])/],
    ["animation gratuite", /\banimate-(?:in|out|pulse|bounce|ping)\b/],
    ["rayon arbitraire > 8 px", /\brounded-\[(?:[9]|[1-9][0-9]+)px\]/],
    ["filtre coûteux", /\b(?:grayscale|drop-shadow)/],
    ["zoom au survol", /\bhover:scale-/],
    ["fragment de classe orphelin", /\bgroup-(?=[\s"'`])/],
] as const;

describe("DA Gouache — en-tête et portée du Calendrier", () => {
    it("la page Calendrier passe sous la portée DA et active l'en-tête Gouache", () => {
        const page = read(PAGE);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("<UnifiedModuleHeader");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
    });

    it("l'en-tête porte l'illustration Gouache originale du module", () => {
        const page = read(PAGE);
        expect(page).toContain(`imageSrc="/assets/illustrations/calendar/entete-calendrier.webp"`);
        expect(existsSync(ILLUSTRATION), "illustration absente").toBe(true);
        const bytes = readFileSync(ILLUSTRATION);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(statSync(ILLUSTRATION).size).toBeGreaterThan(5_000);
    });

    it("le tableau de bord vit sous la portée DA", () => {
        const dashboard = read(`${C}/calendar-dashboard.tsx`);
        expect(dashboard).toContain("...DA_DASHBOARD_SCOPE");
        expect(dashboard).toContain("da-portal");
    });

    it("chaque DialogContent (dashboard, fiche, chargements, clôture raid, Discord, inscription) est enveloppé DA", () => {
        for (const [name, src, expected] of DIALOG_FILES) {
            const tags = src.match(/<DialogContent\b[\s\S]*?>/g) ?? [];
            expect(tags.length, `${name} : nombre de DialogContent`).toBeGreaterThanOrEqual(expected);
            for (const [index, tag] of tags.entries()) {
                expect(tag, `${name} #${index + 1} : portée DA`).toContain("...DA_DASHBOARD_SCOPE");
                expect(tag, `${name} #${index + 1} : voile DA`).toContain('overlayClassName="da-modal-scrim"');
                expect(tag, `${name} #${index + 1} : enveloppe da-modal`).toMatch(/\bda-modal\b/);
                expect(tag, `${name} #${index + 1} : pont des jetons`).toMatch(/\bda-portal\b/);
            }
        }
    });

    it("les modales autonomes portent l'enveloppe DA complète (en-tête, titre, corps, pied)", () => {
        for (const [name, src] of MODALS) {
            expect(src, `${name} : portée DA`).toContain("...DA_DASHBOARD_SCOPE");
            expect(src, `${name} : voile DA`).toContain("overlayClassName=\"da-modal-scrim\"");
            expect(src, `${name} : enveloppe da-modal`).toContain("da-modal da-portal");
            expect(src, `${name} : titre DA`).toContain("da-modal-title");
            expect(src, `${name} : corps DA`).toContain("da-modal-body");
            expect(src, `${name} : en-tête DA`).toContain("da-modal-head");
            expect(src, `${name} : pied DA`).toContain("da-modal-foot");
        }
    });
});

describe("DA Gouache — aucun motif hors DA mesuré ne subsiste", () => {
    it("sur les onze surfaces du calendrier", () => {
        for (const [name, src] of SURFACES) {
            for (const [label, pattern] of FORBIDDEN) {
                expect(src, `${name} : ${label}`).not.toMatch(pattern);
            }
        }
    });
});
