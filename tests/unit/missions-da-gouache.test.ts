/**
 * Garde DA Gouache du module Missions de Guilde (lot « modules du dashboard »).
 *
 * Les deux pages (membre et gestion), la barre de progression, le hall, les
 * cartes, l'éditeur, les formulaires de catégorie, la recherche catalogue et
 * les cinq modales passent sous la portée DA (`DA_DASHBOARD_SCOPE`, bloc
 * Émeraude) et perdent les motifs hors DA mesurés : palettes en dur,
 * noir/blanc, `font-black`, majuscules et interlettrage décoratifs, rayons
 * > 8 px, ombres, flou d'arrière-plan, dégradés, animations gratuites et
 * zooms au survol. Une illustration originale Gouache (skill
 * `illustrations-gouache`) orne l'en-tête du module.
 * On lit les sources (pas de rendu) : habillage seul, la logique reste couverte
 * par les tests Missions existants.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";

const DIR = "src/app/dashboard/[guildId]/missions";
const PAGE = `${DIR}/page.tsx`;
const MANAGE = `${DIR}/manage/page.tsx`;
const C = "src/components/missions";
const ILLUSTRATION = "public/assets/illustrations/missions/entete-missions.webp";

function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function read(path: string): string {
    return codeOnly(readFileSync(path, "utf8"));
}

const SURFACES = [
    ["page Missions", read(PAGE)],
    ["page Gestion des Missions", read(MANAGE)],
    ["MissionBoard", read(`${C}/mission-board.tsx`)],
    ["MissionCard", read(`${C}/mission-card.tsx`)],
    ["MissionEditor", read(`${C}/mission-editor.tsx`)],
    ["CategoryForms", read(`${C}/category-forms.tsx`)],
    ["MissionPublishFlowDialog", read(`${C}/mission-publish-flow-dialog.tsx`)],
    ["ProofUploadDialog", read(`${C}/proof-upload-dialog.tsx`)],
    ["InterestModal", read(`${C}/interest-modal.tsx`)],
    ["MemberSelector", read(`${C}/member-selector.tsx`)],
    ["MissionOfficialSearch", read(`${C}/MissionOfficialSearch.tsx`)],
    ["MissionLivePreview", read(`${C}/MissionLivePreview.tsx`)],
    ["GuildProgressBar", read(`${C}/guild-progress-bar.tsx`)],
    ["GuildHallWidget", read(`${C}/guild-hall-widget.tsx`)],
    ["MissionXpOverrideControl", read(`${C}/mission-xp-override-control.tsx`)],
    ["ResetCountdown", read(`${C}/reset-countdown.tsx`)],
    ["ResidencyCountdown", read(`${C}/residency-countdown.tsx`)],
    ["SubmissionCountdown", read(`${C}/submission-countdown.tsx`)],
] as const;

/** Modales Radix : chaque occurrence de DialogContent porte la portée et le voile DA. */
const DIALOG_FILES = [
    ["MissionCard", read(`${C}/mission-card.tsx`), 1],
    ["ProofUploadDialog", read(`${C}/proof-upload-dialog.tsx`), 1],
    ["InterestModal", read(`${C}/interest-modal.tsx`), 1],
    ["MissionPublishFlowDialog", read(`${C}/mission-publish-flow-dialog.tsx`), 1],
    ["MissionEditor", read(`${C}/mission-editor.tsx`), 1],
] as const;

/** Modales autonomes : en-tête, titre, corps (et pied quand il existe). */
const FULL_MODALS = [
    ["MissionCard (validateurs)", read(`${C}/mission-card.tsx`)],
    ["ProofUploadDialog", read(`${C}/proof-upload-dialog.tsx`)],
    ["InterestModal", read(`${C}/interest-modal.tsx`)],
    ["MissionPublishFlowDialog", read(`${C}/mission-publish-flow-dialog.tsx`)],
    ["MissionEditor", read(`${C}/mission-editor.tsx`)],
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

describe("DA Gouache — en-tête et portée du module Missions", () => {
    it("la page Missions passe sous la portée DA et active l'en-tête Gouache", () => {
        const page = read(PAGE);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("<UnifiedModuleHeader");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain(`imageSrc="/assets/illustrations/missions/entete-missions.webp"`);
    });

    it("la page Gestion des Missions passe sous la portée DA et active l'en-tête Gouache", () => {
        const manage = read(MANAGE);
        expect(manage).toContain("DA_DASHBOARD_SCOPE");
        expect(manage).toContain("da-portal");
        expect(manage).toContain("<UnifiedModuleHeader");
        expect(manage).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(manage).toContain(`imageSrc="/assets/illustrations/missions/entete-missions.webp"`);
    });

    it("l'en-tête porte l'illustration Gouache originale du module", () => {
        expect(existsSync(ILLUSTRATION), "illustration absente").toBe(true);
        const bytes = readFileSync(ILLUSTRATION);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(statSync(ILLUSTRATION).size).toBeGreaterThan(5_000);
    });

    it("le tableau de bord membre vit sous la portée DA", () => {
        const board = read(`${C}/mission-board.tsx`);
        expect(board).toContain("...DA_DASHBOARD_SCOPE");
        expect(board).toContain("da-portal");
    });

    it("chaque DialogContent est enveloppé DA (portée, voile, fenêtre, pont des jetons)", () => {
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

    it("les modales portent l'enveloppe DA (en-tête, titre, corps)", () => {
        for (const [name, src] of FULL_MODALS) {
            expect(src, `${name} : en-tête DA`).toContain("da-modal-head");
            expect(src, `${name} : titre DA`).toContain("da-modal-title");
            expect(src, `${name} : corps DA`).toContain("da-modal-body");
        }
        for (const [name, src] of FULL_MODALS.filter(([name]) => name !== "MissionCard (validateurs)")) {
            expect(src, `${name} : pied DA`).toContain("da-modal-foot");
        }
    });

    it("le pied des modales est frère du corps, jamais imbriqué dedans", () => {
        const publish = read(`${C}/mission-publish-flow-dialog.tsx`);
        expect(publish, "pied publié après la fermeture du corps").toMatch(
            /<\/div>\s*<div className="da-modal-foot/,
        );
        // Les deux branches (republication et première publication) ferment le corps avant le pied.
        expect((publish.match(/<\/div>\s*<div className="da-modal-foot/g) ?? []).length).toBe(2);
        expect(read(`${C}/interest-modal.tsx`)).toMatch(/<\/div>\s*<div className="da-modal-foot/);
        for (const file of ["proof-upload-dialog.tsx", "mission-editor.tsx"]) {
            const src = read(`${C}/${file}`);
            const body = src.lastIndexOf("da-modal-body");
            const foot = src.indexOf("da-modal-foot");
            expect(body, `${file} : corps avant le pied`).toBeGreaterThanOrEqual(0);
            expect(foot, `${file} : pied après le corps`).toBeGreaterThan(body);
        }
    });

    it("les portails Radix du module (Popover, Select) portent la portée DA", () => {
        const popover = read(`${C}/member-selector.tsx`).match(/<PopoverContent\b[\s\S]*?>/)?.[0] ?? "";
        expect(popover, "PopoverContent : portée DA").toContain("...DA_DASHBOARD_SCOPE");
        expect(popover, "PopoverContent : pont des jetons").toMatch(/\bda-portal\b/);
        for (const file of ["mission-editor.tsx", "category-forms.tsx"]) {
            const tags = read(`${C}/${file}`).match(/<SelectContent\b[\s\S]*?>/g) ?? [];
            expect(tags.length, `${file} : SelectContent présents`).toBeGreaterThan(0);
            for (const tag of tags) {
                expect(tag, `${file} : SelectContent portée DA`).toContain("...DA_DASHBOARD_SCOPE");
                expect(tag, `${file} : SelectContent pont des jetons`).toMatch(/\bda-portal\b/);
            }
        }
    });
});

describe("DA Gouache — aucun motif hors DA mesuré ne subsiste", () => {
    it("sur les dix-huit surfaces du module Missions", () => {
        for (const [name, src] of SURFACES) {
            for (const [label, pattern] of FORBIDDEN) {
                expect(src, `${name} : ${label}`).not.toMatch(pattern);
            }
        }
    });
});
