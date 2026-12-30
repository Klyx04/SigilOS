/**
 * Retours module Ressources + public (28/12/2026) :
 *  - filtres Encyclopédie Gouache (sélecteurs peints, plus de `<select>` natif) ;
 *  - icônes d'objets servies en statique local + repli, icônes officielles de stats ;
 *  - fiche objet en pleine largeur façon DofusDB améliorée ;
 *  - favicons des liens, nouveaux créateurs seedés ;
 *  - bestiaire public allégé (plafond par famille) et dropdown qui s'ouvre vers le haut.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    STAT_ICON_URLS,
    statIconForCharacteristic,
    statIconForEffect,
    statIconForLabel,
    normalizeStatLabel,
} from "@/lib/dofus-stat-icons";
import { FALLBACK_ITEM_ICON_URL, resolveLocalItemIconUrl } from "@/lib/ressources/item-icon-url";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

describe("icônes de statistiques Dofus", () => {
    it("associe chaque famille de stats à son pictogramme local", () => {
        expect(statIconForLabel("Vitalité")).toBe(STAT_ICON_URLS.pv);
        expect(statIconForLabel("Agilité")).toBe(STAT_ICON_URLS.air);
        expect(statIconForLabel("Force")).toBe(STAT_ICON_URLS.terre);
        expect(statIconForLabel("Intelligence")).toBe(STAT_ICON_URLS.feu);
        expect(statIconForLabel("Chance")).toBe(STAT_ICON_URLS.eau);
        expect(statIconForLabel("Sagesse")).toBe(STAT_ICON_URLS.sagesse);
        expect(statIconForLabel("Puissance")).toBe(STAT_ICON_URLS.puissance);
        expect(statIconForLabel("Prospection")).toBe(STAT_ICON_URLS.pp);
        expect(statIconForLabel("Portée")).toBe(STAT_ICON_URLS.po);
        expect(statIconForLabel("PA")).toBe(STAT_ICON_URLS.pa);
        expect(statIconForLabel("PM")).toBe(STAT_ICON_URLS.pm);
        expect(statIconForLabel("Invocations")).toBe(STAT_ICON_URLS.invocation);
        expect(statIconForLabel("Dommages Critiques")).toBe(STAT_ICON_URLS.dmgCritique);
        expect(statIconForLabel("Résistance Neutre (%)")).toBe(STAT_ICON_URLS.resNeutre);
        expect(statIconForLabel("Résistance Air (%)")).toBe(STAT_ICON_URLS.resAir);
        expect(statIconForLabel("Retrait PM")).toBe(STAT_ICON_URLS.retraitPM);
        expect(statIconForLabel("Vol de vie Air")).toBe(STAT_ICON_URLS.soin);
        expect(statIconForLabel("Chance critique")).toBe(STAT_ICON_URLS.critique);
        expect(statIconForLabel("Truc inconnu")).toBeNull();
    });

    it("gère les effets enrichis et le repli par caractéristique", () => {
        expect(normalizeStatLabel("Résistance Feu")).toBe("resistance feu");
        expect(statIconForEffect({ label: "Dommages Feu" })).toBe(STAT_ICON_URLS.feu);
        expect(statIconForEffect({ characteristic: 11 })).toBe(STAT_ICON_URLS.pv);
        expect(statIconForEffect({ characteristic: 14 })).toBe(STAT_ICON_URLS.air);
        expect(statIconForEffect(null)).toBeNull();
    });

    it("associe chaque caractéristique DofusDB à son pictogramme local (icône du filtre)", () => {
        expect(statIconForCharacteristic({ name: "Agilité", iconKey: "tx_agility" })).toBe(STAT_ICON_URLS.air);
        expect(statIconForCharacteristic({ name: "Air (%)", iconKey: "tx_agilityRes" })).toBe(STAT_ICON_URLS.resAir);
        expect(statIconForCharacteristic({ name: "Force", iconKey: "tx_strength" })).toBe(STAT_ICON_URLS.terre);
        expect(statIconForCharacteristic({ name: "Vitalité", iconKey: "tx_vitality" })).toBe(STAT_ICON_URLS.pv);
        expect(statIconForCharacteristic({ name: "Retrait PM", iconKey: "tx_attackMP" })).toBe(STAT_ICON_URLS.retraitPM);
        // Clé vide : repli par libellé (les variantes « % » restent couvertes).
        expect(statIconForCharacteristic({ name: "Force %", iconKey: "" })).toBe(STAT_ICON_URLS.terre);
        expect(statIconForCharacteristic({ name: "Alignement", iconKey: "" })).toBe("/assets/dofus/icons/flag.png");
    });
});

describe("Encyclopédie — filtres Gouache et images rapides", () => {
    it("le panneau n'utilise plus de <select> natif et passe par EncyclopediaSelect", () => {
        const panel = codeOnly("src/components/ressources/ItemSearchPanel.tsx");
        expect(panel).not.toContain("<select");
        expect(panel).toContain("EncyclopediaSelect");
        for (const label of ["Type", "Panoplie", "Caractéristique", "Trier par", "Recette uniquement"]) {
            expect(panel).toContain(label);
        }
        const select = codeOnly("src/components/ressources/EncyclopediaSelect.tsx");
        expect(select).toContain('aria-haspopup="listbox"');
        expect(select).toContain("Rechercher");
        expect(select).toContain("onKeyDown");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain(".da-encyclo-select-trigger");
        expect(css).toContain(".da-encyclo-select-menu");
        // Les filtres affichent les pictos locaux : pièces de panoplie côte à côte + carac.
        expect(select).toContain("OptionIcons");
        expect(select).toContain("da-encyclo-select-icons");
        expect(panel).toContain("statIconForCharacteristic");
        expect(panel).toContain("icons: set.icons");
        expect(css).toContain(".da-encyclo-select-icon");
    });

    it("les icônes d'objets sont servies en statique local sans jamais pointer un fichier absent", () => {
        const actions = codeOnly("src/server/actions/encyclopedia-actions.ts");
        expect(actions).toContain("resolveLocalItemIconUrl");
        expect(actions).not.toContain("/api/assets-dofus/items/${ankamaId}");
        const stamp = "2026-12-24T00:00:00.000Z";
        expect(resolveLocalItemIconUrl(32239, stamp, () => true)).toBe(
            `/uploads/assets-dofus/items/32239.webp?v=${new Date(stamp).getTime()}`,
        );
        expect(resolveLocalItemIconUrl(19591, stamp, () => false)).toBe(FALLBACK_ITEM_ICON_URL);
        expect(resolveLocalItemIconUrl(0, null, () => true)).toBe(FALLBACK_ITEM_ICON_URL);
        const panel = codeOnly("src/components/ressources/ItemSearchPanel.tsx");
        expect(panel).toContain("/assets/dofus/game-icons/dofus.png");
    });

    it("la fiche objet est en pleine largeur avec effets illustrés et sans colonne latérale", () => {
        const detail = codeOnly("src/components/ressources/EncyclopediaItemDetail.tsx");
        expect(detail).toContain("statIconForEffect");
        expect(detail).toContain("da-encyclo-hero");
        expect(detail).toContain("da-encyclo-effects");
        expect(detail).toContain("da-encyclo-facts");
        expect(detail).not.toContain("lg:sticky");
        expect(detail).not.toContain("lg:grid-cols-[minmax(0,20rem)");
        expect(detail).not.toContain("Niv. {drop.monsterId}");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain(".da-encyclo-effect");
        expect(css).toContain(".da-encyclo-facts");
    });
});

describe("Liens, créateurs seedés et bestiaire public", () => {
    it("les liens affichent les favicons (marques locales puis favicon du site)", () => {
        const links = codeOnly("src/components/ressources/UsefulLinksGrid.tsx");
        expect(links).toContain("brandIconForUrl");
        expect(links).toContain("SiteFavicon");
        expect(links).not.toContain("link.emoji ||");
    });

    it("la sélection curée de créateurs inclut les nouveaux streamers", () => {
        const actions = read("src/server/actions/resources-actions.ts");
        for (const name of ["Gryfox", "Mooglih", "ProTeam", "Volcasaurus"]) {
            expect(actions, `créateur absent : ${name}`).toContain(`name: "${name}"`);
        }
    });

    it("le bestiaire public pagine côté serveur (60/page) et le dropdown s'ouvre vers le haut", () => {
        const lib = codeOnly("src/lib/bestiary-catalog.ts");
        const filters = codeOnly("src/app/bestiaire/_components/bestiary-filters.tsx");
        expect(lib).toContain("export const BESTIARY_PAGE_SIZE = 60;");
        expect(lib).toContain("export function paginateBestiary");
        expect(filters).toContain("<MonsterFamilyFilter");
        expect(filters).toContain("<FilterDropdown");
        const dropdown = codeOnly("src/components/ui/filter-dropdown.tsx");
        expect(dropdown).toContain("openUp ? \"bottom-full mb-2\" : \"top-full mt-2\"");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain('[data-da="wakfu"].da-public [role="option"]');
    });
});
