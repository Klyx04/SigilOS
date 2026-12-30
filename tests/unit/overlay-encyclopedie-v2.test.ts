/**
 * Overlay Encyclopédie V2 — filtres et cartes Gouache (retour capture bêta).
 *
 * L'overlay PiP partage les composants de la page Encyclopédie ; ses styles dédiés
 * (scope `.da-overlay-encyclo`) habillent la recherche, les tranches de niveau, les
 * cartes boss et la fiche sans toucher au comportement ni aux données.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("overlay Encyclopédie V2 — filtres et cartes en Gouache compacte", () => {
    const guide = read("src/components/succes/SuccesBossGuide.tsx");
    const overlay = read("src/components/boss-overlay/BossOverlayClient.tsx");
    const css = read("src/app/da-wakfu.css");
    const overlayBlockStart = css.indexOf(".da-overlay-encyclo .da-encyclo-search-input");
    const overlayBlock = css.slice(overlayBlockStart, overlayBlockStart + 6000);

    it("la fiche Boss porte les classes de filtre/carte sémantiques", () => {
        for (const marker of [
            "da-encyclo-filters",
            "da-encyclo-search-input",
            "da-encyclo-count",
            "da-encyclo-levels",
            "da-encyclo-level-chip",
            "da-encyclo-boss-grid",
            "da-encyclo-boss-card",
            "da-encyclo-detail",
            "data-active=",
        ]) {
            expect(guide, marker).toContain(marker);
        }
        // Les tranches de niveau restent la source unique partagée.
        expect(guide).toContain("BOSS_LEVEL_BRACKETS.map");
        expect(guide).toContain("aria-pressed={active}");
        // L'overlay garde son scope et monte toujours le guide partagé.
        expect(overlay).toContain('className="da-window da-overlay-encyclo');
        expect(overlay).toContain("<SuccesBossGuide");
        expect(overlay).toContain("<DaWakfuFilters />");
    });

    it("le CSS overlay est en tokens --da-*, avec focus visible et états actifs", () => {
        expect(overlayBlockStart).toBeGreaterThan(-1);
        expect(overlayBlock).toContain(".da-overlay-encyclo .da-encyclo-level-chip");
        expect(overlayBlock).toContain('.da-overlay-encyclo .da-encyclo-level-chip[aria-pressed="true"]');
        expect(overlayBlock).toContain(".da-overlay-encyclo .da-encyclo-level-chip:focus-visible");
        expect(overlayBlock).toContain(".da-overlay-encyclo .da-encyclo-boss-card");
        expect(overlayBlock).toContain('.da-overlay-encyclo .da-encyclo-boss-card[data-active="true"]');
        expect(overlayBlock).toContain(".da-overlay-encyclo .da-encyclo-detail");
        expect(overlayBlock).toContain("var(--da-");
        expect(overlayBlock).not.toMatch(/#[0-9a-f]{3,8}\b/i);
        expect(overlayBlock).not.toMatch(/\b(?:rgb|rgba|hsl)\(/i);
        // Les onglets de l'overlay gardent leur style Gouache existant.
        expect(css).toContain(".da-overlay-encyclo .da-overlay-tabs");
        expect(css).toContain('.da-overlay-encyclo .da-overlay-tabs button[aria-selected="true"]');
    });
});
