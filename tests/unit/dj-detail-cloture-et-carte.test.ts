/**
 * Détail d'un post Donjons & Quêtes — clôture utilisable depuis la fiche et carte de
 * lancement de la quête en vignette HD compacte.
 *
 * 📏 Mesures du 21/12/2026 :
 *  · « Terminer le post » ouvrait `DjCloseModal` (calque `fixed` maison) HORS d'une
 *    Dialog Radix : quand la fiche (Radix) est ouverte, `body` passe en
 *    `pointer-events: none` ⇒ la modale s'affichait mais ne recevait aucun clic
 *    (ni fond, ni croix, ni Confirmer). Elle devient une VRAIE Dialog Radix nichée,
 *    comme `DjEditModal` et `DjReminderModal` : Radix gère l'empilement des couches,
 *    les événements de pointeur et le focus.
 *  · la fiche affichait la grille 5×3 de tuiles du worldmap en pleine largeur (~300 px
 *    de haut) au lieu de la carte HD de lancement de la quête
 *    (`/game-data/hd_maps/{mapId}.webp`) en vignette bornée.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const CLOSE = "src/components/dungeon-finder/DjCloseModal.tsx";
const DETAIL = "src/components/dungeon-finder/DjPostDetailModal.tsx";

function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

const close = codeOnly(readFileSync(CLOSE, "utf8"));
const detail = codeOnly(readFileSync(DETAIL, "utf8"));

describe("Détail DJ — « Terminer le post » ouvre une Dialog Radix nichée", () => {
    it("la modale de clôture passe par la Dialog Radix (couche, pointer-events, focus)", () => {
        expect(close).toContain('from "@/components/ui/dialog"');
        expect(close).toContain("<Dialog open={isOpen}");
        expect(close).toContain("<DialogContent");
        expect(close).toContain("...DA_DASHBOARD_SCOPE");
        expect(close).toContain('overlayClassName="da-modal-scrim"');
        expect(close).toContain("da-modal da-portal");
        expect(close).toContain("<DialogTitle");
        expect(close).toContain("da-modal-head");
        expect(close).toContain("da-modal-body");
        expect(close).toContain("da-modal-foot");
    });

    it("plus de calque `fixed inset-0` maison hors couche Radix", () => {
        expect(close).not.toContain('className="da-portal fixed inset-0');
        expect(close).not.toMatch(/motion\.div[\s\S]{0,120}fixed inset-0/);
    });

    it("la fiche branche toujours « Terminer le post » sur la clôture globale", () => {
        expect(detail).toContain("setCloseDungeonIndex(null); setIsCloseModalOpen(true)");
        expect(detail).toContain("<DjCloseModal");
        expect(detail).toContain("dungeonIndex={closeDungeonIndex}");
        expect(detail).toContain("onClosed={() => {");
    });
});

describe("Détail DJ — carte de lancement de la quête en vignette HD compacte", () => {
    it("affiche la carte HD (base sinon position de lancement worldmap) dans une vignette bornée", () => {
        expect(detail).toContain("questLaunchMapUrl({ imageUrl: post.questImageUrl, mapId: post.questMinimap?.mapId })");
        expect(detail).toContain("<QuestThumbnail quest={{ imageUrl: questHdMapUrl }} />");
        // Vignette bornée (≈ 128×64, ratio des cartes HD 1910×970) — plus d'image pleine largeur.
        expect(detail).toMatch(/className="[^"]*\bh-16\b[^"]*\bw-32\b[^"]*"/);
    });

    it("n'affiche plus la grille de tuiles géante du worldmap dans la fiche", () => {
        expect(detail).not.toContain("<MinimapGridView");
        expect(detail).not.toContain("components/worldmap/minimap-grid");
    });

    it("garde le lien vers la carte interactive et la position de départ", () => {
        expect(detail).toContain("post.questMinimap.grid.mapHref");
        expect(detail).toContain("post.questMinimap.x");
        expect(detail).toContain("post.questMinimap.y");
    });
});
