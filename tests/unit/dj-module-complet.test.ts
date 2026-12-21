/**
 * Donjons & Quêtes — module complet en DA Gouache, filtres refondus,
 * fiche détail en modale centrée et fluidité au scroll.
 *
 * Ce verrou couvre ce que `dj-da-gouache` (création/édition/filtres/client)
 * ne couvre pas : carte de post, fiche détail (ex-tiroir Sheet), clôture,
 * relance, avatars multi-boss, en-tête de module et marqueurs de perf.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const CARD = "src/components/dungeon-finder/DjPostCard.tsx";
const DETAIL = "src/components/dungeon-finder/DjPostDetailModal.tsx";
const CLOSE = "src/components/dungeon-finder/DjCloseModal.tsx";
const REMINDER = "src/components/dungeon-finder/DjReminderModal.tsx";
const MULTI_AVATARS = "src/components/dungeon-finder/DjMultiBossAvatars.tsx";
const CLIENT = "src/components/dungeon-finder/DungeonFinderClient.tsx";
const BAR = "src/components/dungeon-finder/DjFiltersBar.tsx";
const HEADER = "src/components/layout/unified-module-header.tsx";
const PAGE = "src/app/dashboard/[guildId]/donjons-et-quetes/page.tsx";

function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function read(path: string): string {
    return codeOnly(readFileSync(path, "utf8"));
}

const SURFACES = [
    ["DjPostCard", read(CARD)],
    ["DjPostDetailModal", read(DETAIL)],
    ["DjCloseModal", read(CLOSE)],
    ["DjReminderModal", read(REMINDER)],
    ["DjMultiBossAvatars", read(MULTI_AVATARS)],
] as const;

const FORBIDDEN = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline|decoration|accent|caret)-(?:[a-z]+-)?(?:zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b/],
    ["noir/blanc en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:black|white)\b/],
    ["hex en dur", /\[#[0-9a-fA-F]{3,8}\]/],
    ["font-black", /\bfont-black\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 8 px", /\brounded-(?:xl|2xl|3xl)\b/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|blur-xl|blur-2xl/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["ombre", /\bshadow(?:-\S+)?\b/],
    ["filtre coûteux", /\b(?:grayscale|drop-shadow)/],
    ["résidu de classe", /\bdrop-(?!shadow)|[\s"]\/\d+(?:["\s])/],
    ["interlettrage décoratif", /\btracking-(?:widest|wider|wide|\[0\.2em\])/],
    ["animation par carte", /\banimate-in\b/],
    ["zoom au survol", /\bhover:scale-/],
] as const;

describe("DA Gouache — carte de post, fiche détail, clôture, relance", () => {
    it("aucun motif hors DA ni filtre coûteux sur les cinq surfaces", () => {
        for (const [name, src] of SURFACES) {
            for (const [label, pattern] of FORBIDDEN) {
                expect(src, `${name} : ${label}`).not.toMatch(pattern);
            }
        }
    });

    it("la fiche détail est une modale centrée DA, plus un tiroir Sheet", () => {
        const detail = read(DETAIL);
        expect(detail).toContain('from "@/components/ui/dialog"');
        expect(detail).not.toMatch(/\bSheet(?:Content)?\b/);
        expect(detail).toContain("...DA_DASHBOARD_SCOPE");
        expect(detail).toContain("da-modal da-portal");
        expect(detail).toContain('overlayClassName="da-modal-scrim"');
        expect(detail).toContain("da-modal-title");
        expect(detail).toContain("da-modal-body");
        expect(detail, "la croix de la modale ne recouvre pas le badge de statut").toContain("pr-12");
    });

    it("la clôture et la relance passent sous la portée DA", () => {
        expect(read(CLOSE)).toContain("...DA_DASHBOARD_SCOPE");
        expect(read(CLOSE)).toContain("da-modal");
        expect(read(CLOSE)).toContain("da-modal-scrim");
        expect(read(REMINDER)).toContain("...DA_DASHBOARD_SCOPE");
        expect(read(REMINDER)).toContain("da-modal da-portal");
        expect(read(REMINDER)).toContain('overlayClassName="da-modal-scrim"');
    });
});

describe("DA Gouache — en-tête du module et filtres", () => {
    it("l'en-tête partagé a une variante Gouache et la page Donjons l'active", () => {
        const header = read(HEADER);
        expect(header).toContain("gouache");
        expect(header).toContain("DA_DASHBOARD_SCOPE");
        expect(header).toContain("da-title");
        const page = read(PAGE);
        expect(page).toContain("gouache");
        expect(page).not.toMatch(/font-black|uppercase|tracking-widest|animate-pulse/);
    });

    it("la barre de filtres refondue reste sous portée DA", () => {
        const bar = read(BAR);
        expect(bar).toContain("...DA_DASHBOARD_SCOPE");
        expect(bar).toContain("da-portal");
        expect(bar).toContain("Filtres");
        expect(bar, "le compteur de filtres avancés actifs doit être calculé").toContain("activeAdvancedCount");
    });
});

describe("Fluidité au scroll", () => {
    it("la carte est mémoïsée et charge ses images en différé", () => {
        const card = read(CARD);
        expect(card).toMatch(/\bmemo\(/);
        expect(card).toContain('loading="lazy"');
        expect(card).toContain('decoding="async"');
        expect(card).toContain("cv-auto");
    });

    it("le client stabilise le rafraîchissement passé aux cartes", () => {
        const client = read(CLIENT);
        expect(client).toContain("useCallback");
        expect(client).toContain("handleRefresh = useCallback");
    });
});
