/**
 * Lot 27/12/2026 (suite) — retours user :
 *  · l'overlay Encyclopédie est **iso page interne** (mêmes onglets, mêmes composants partagés,
 *    même DA Gouache Wakfu, portails Radix dans le document PiP) ;
 *  · les pages publiques `/boss` & `/bestiaire` passent en Gouache (scènes originales, boutons
 *    planche, cartes/tabs/filtres) et la landing/header n'a plus 2 entrées Boss + Bestiaire ;
 *  · le simulateur (`SpellRangeGrid`) reçoit l'habillage Gouache ;
 *  · les onglets partagés fonctionnent en PiP (Titans public, Avis lecture seule, scroll local).
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ENCYCLOPEDIE_TABS, resolveEncyclopedieTab } from "@/lib/encyclopedie-tabs";
import {
    findEncyclopedieTarget,
    resolveInitialActiveMonster,
} from "@/lib/encyclopedie-match";
import {
    EncyclopedieEmbedProvider,
    useEncyclopedieEmbed,
} from "@/components/succes/encyclopedie-embed";
import {
    PipPortalProvider,
    usePipPortalContainer,
    usePipPortalDocument,
} from "@/components/shared/pip-portal";

const read = (path: string) => readFileSync(path, "utf8");
const codeOf = (path: string) =>
    read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("Résolution de cible Encyclopédie — logique pure", () => {
    it("resolveEncyclopedieTab gère les alias historiques et retombe sur Boss", () => {
        expect(resolveEncyclopedieTab("raids")).toBe("raids");
        expect(resolveEncyclopedieTab("bounties")).toBe("avis");
        expect(resolveEncyclopedieTab("quetes")).toBe("boss");
        expect(resolveEncyclopedieTab("inconnu")).toBe("boss");
        expect(resolveEncyclopedieTab(null)).toBe("boss");
    });

    it("la correspondance exacte gagne TOUJOURS sur un includes placé avant elle", () => {
        const entries = [
            { id: "approx", slug: "donjon-x", name: "Donjon X", bossName: "Boss X" },
            { id: "exact", slug: "x", name: "X", bossName: "X" },
        ];
        expect(findEncyclopedieTarget(entries, "x")?.id).toBe("exact");
        expect(findEncyclopedieTarget(entries, "donjon-x")?.id).toBe("approx");
        // Repli borné quand aucune correspondance exacte.
        expect(findEncyclopedieTarget(entries, "boss x")?.id).toBe("approx");
        expect(findEncyclopedieTarget(entries, "   ")?.id).toBeUndefined();
    });

    it("initialMonsterName cible le boss secondaire d'un donjon multi-boss", () => {
        const entries = [
            { id: "sanctuaire", slug: "sanctuaire-du-dernier-espoir", name: "Sanctuaire du dernier espoir", bossName: "Quatuor" },
        ];
        expect(
            findEncyclopedieTarget(entries, "Sanctuaire du dernier espoir", "Guerre")?.id
        ).toBe("sanctuaire");
        expect(resolveInitialActiveMonster("Guerre", "Quatuor")).toBe("Guerre");
        expect(resolveInitialActiveMonster("Quatuor", "Quatuor")).toBeNull();
        expect(resolveInitialActiveMonster("", "Quatuor")).toBeNull();
    });

    it("les contextes PiP/embed se propagent réellement (rendu React)", () => {
        function EmbedProbe() {
            const e = useEncyclopedieEmbed();
            return React.createElement("span", null, `${e.embedded}|${e.publicMode}`);
        }
        const html = renderToStaticMarkup(
            EncyclopedieEmbedProvider({
                value: { embedded: true, publicMode: true, scrollRootRef: null },
                children: React.createElement(EmbedProbe),
            }) as React.ReactElement
        );
        expect(html).toContain("true|true");

        function PortalProbe() {
            const container = usePipPortalContainer();
            const doc = usePipPortalDocument();
            return React.createElement(
                "span",
                null,
                `${container?.tagName ?? "none"}|${doc ? "doc" : "nodoc"}`
            );
        }
        const fake = { tagName: "BODY" } as unknown as HTMLElement;
        const portalHtml = renderToStaticMarkup(
            PipPortalProvider({
                container: fake,
                children: React.createElement(PortalProbe),
            }) as React.ReactElement
        );
        expect(portalHtml).toContain("BODY|");
        expect(renderToStaticMarkup(React.createElement(PortalProbe))).toContain("none|");
    });
});

describe("Overlay Encyclopédie — iso page interne", () => {
    const overlay = read("src/components/boss-overlay/BossOverlayClient.tsx");

    it("partage la source unique des 6 onglets (ordre, libellés, icônes)", () => {
        expect(ENCYCLOPEDIE_TABS.map((t) => t.id)).toEqual([
            "boss",
            "avis",
            "anomalies",
            "titans",
            "raids",
            "monstres",
        ]);
        expect(overlay).toContain("EncyclopedieTabBar");
        expect(read("src/components/encyclopedie/EncyclopedieClient.tsx")).toContain("EncyclopedieTabBar");
        expect(overlay).toContain("SuccesBossGuide");
        expect(overlay).toContain("SuccesAvisTab");
        expect(overlay).toContain("SuccesTitanTab");
        expect(overlay).toContain("SuccesMonstresTab");
        // Plus de catalogue/onglets legacy ni de couleur en dur.
        expect(overlay).not.toContain("catalogFilter");
        expect(overlay).not.toContain("bg-[#" + "0d0d12]");
        expect(overlay).not.toContain("const tabs = [");
    });

    it("passe la PiP en Gouache Wakfu et garde les portails Radix dans SON document", () => {
        expect(overlay).toContain('data-da="wakfu"');
        expect(overlay).toContain('data-quality="low"');
        expect(overlay).toContain("PipPortalProvider");
        expect(overlay).toContain("EncyclopedieEmbedProvider");
        expect(overlay).toContain("rootRef.current?.ownerDocument");
        expect(overlay).toContain('body.setAttribute("data-da", "wakfu")');
        const dialog = read("src/components/ui/dialog.tsx");
        expect(dialog).toContain("usePipPortalContainer");
        expect(dialog).toContain("portalContainer ?? pipContainer");
        const select = read("src/components/ui/select.tsx");
        expect(select).toContain("usePipPortalContainer");
    });

    it("les écouteurs globaux des onglets partagés suivent le document PiP", () => {
        expect(read("src/components/ui/filter-dropdown.tsx")).toContain("ref.current?.ownerDocument");
        expect(read("src/components/succes/SimulationSpellPicker.tsx")).toContain("rootRef.current?.ownerDocument");
        expect(read("src/components/succes/SpellRangeGrid.tsx")).toContain("usePipPortalDocument");
    });

    it("les onglets partagés s'adaptent au mode embarqué/public", () => {
        const boss = read("src/components/succes/SuccesBossGuide.tsx");
        expect(boss).toContain("useEncyclopedieEmbed");
        expect(boss).toContain("scrollRootRef?.current");
        expect(boss).toContain("!embed.embedded &&");
        const titan = read("src/components/succes/SuccesTitanTab.tsx");
        expect(titan).toContain("embed.publicMode");
        expect(titan).toContain("getBestiaireCatalog");
        expect(titan).toContain("loadFromCatalog");
        const avis = read("src/components/succes/SuccesAvisTab.tsx");
        expect(avis).toContain("const readOnly = embed.publicMode || embed.embedded");
        expect(avis).toContain("showOverlayAction={!embed.embedded}");
        expect(read("src/components/succes/BountyFicheView.tsx")).toContain('tab: "avis"');
        const monstres = read("src/components/succes/SuccesMonstresTab.tsx");
        expect(monstres).toContain("!embed.embedded");
    });
});

describe("Pages publiques Encyclopédie — vraie DA Gouache", () => {
    it("/boss et /bestiaire portent la portée Wakfu, les filtres SVG et le header Wakfu", () => {
        for (const [file, scene] of [
            ["src/app/boss/page.tsx", "/assets/landing/overlays-donjon.webp"],
            ["src/app/bestiaire/page.tsx", "/assets/landing/guides-carte.webp"],
        ] as const) {
            const code = read(file);
            expect(code, file).toContain('data-da="wakfu"');
            expect(code, file).toContain("da-public");
            expect(code, file).toContain("<DaWakfuFilters />");
            expect(code, file).toContain('surface="wakfu"');
            expect(code, file).toContain("<PublicEncyclopedieHero");
            expect(code, file).toContain(scene);
            expect(existsSync(`public${scene}`), scene).toBe(true);
        }
    });

    it("les fiches publiques boss/monstre héritent de la portée Gouache + filtres", () => {
        for (const file of [
            "src/app/boss/[dungeonId]/page.tsx",
            "src/app/bestiaire/[slug]/page.tsx",
        ]) {
            const code = read(file);
            expect(code, file).toContain('data-da="wakfu"');
            expect(code, file).toContain("<DaWakfuFilters />");
            expect(code, file).toContain('surface="wakfu"');
        }
    });

    it("le bouton overlay est une planche Gouache, plus une capsule dégradée", () => {
        const button = codeOf("src/components/boss-overlay/boss-overlay-button.tsx");
        expect(button).toContain("da-btn");
        expect(button).toContain("da-overlay-open-btn");
        expect(button).not.toContain("hover:border-warning/70");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain("[data-da=\"wakfu\"] .da-overlay-open-btn");
        expect(css).toContain(".da-public .da-public-hero");
        expect(css).toContain(".da-public .da-public-card");
        expect(css).toContain(".da-overlay-encyclo .da-overlay-tabs");
    });

    it("catalogues publics : cartes, filtres et états vides en classes Gouache", () => {
        const boss = read("src/app/boss/_components/PublicBossCatalogClient.tsx");
        expect(boss).toContain("da-boss-catalog");
        expect(boss).toContain("da-public-card");
        expect(boss).toContain("da-public-filterbar");
        const bestiaryPage = read("src/app/bestiaire/page.tsx");
        expect(bestiaryPage).toContain("da-bestiaire-page");
        expect(bestiaryPage).toContain("da-public-card");
        const bestiaryFilters = read("src/app/bestiaire/_components/bestiary-filters.tsx");
        expect(bestiaryFilters).toContain("da-bestiaire-filters");
        expect(bestiaryFilters).toContain("da-public-filterbar");
        const bestiaryCard = read("src/app/bestiaire/_components/bestiary-monster-card.tsx");
        expect(bestiaryCard).toContain("da-public-card");
        expect(bestiaryCard).toContain("da-bestiaire-card");
        const dir = read("src/components/public/PublicBestiaryDirectory.tsx");
        expect(dir).toContain("da-public-tabs");
        expect(dir).toContain("da-public-tab");
    });

    it("landing + header : une seule entrée publique Encyclopédie (plus 2 onglets Boss/Bestiaire)", () => {
        for (const file of [
            "src/components/layout/public-header.tsx",
            "src/components/landing/wakfu/hero.tsx",
            "src/components/landing/wakfu/tools.tsx",
        ]) {
            const code = read(file);
            expect(code, file).toContain("encyclopedieTitle");
            expect(code, file).not.toContain('href: "/bestiaire"');
        }
    });
});

describe("Simulateur — habillage Gouache", () => {
    const sim = read("src/components/succes/SpellRangeGrid.tsx");
    const css = read("src/app/da-wakfu.css");

    it("la surface et le plein écran héritent des tokens et de la matière Gouache", () => {
        expect(sim).toContain('"da-sim"');
        expect(sim).toContain("da-sim-frame");
        expect(sim).toContain("DA_DASHBOARD_SCOPE");
        expect(sim).toContain("da-portal da-sim-dialog");
        expect(css).toContain("[data-da=\"wakfu\"] .da-sim.da-sim-frame");
    });
});
