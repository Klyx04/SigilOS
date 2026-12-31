// @vitest-environment jsdom
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SKULL_KING_REFERENCE } from "@/lib/games/skull-king/reference-copy";
import { cardAssetUrl } from "@/lib/games/skull-king/protocol";
import { SkullKingReference } from "@/components/games/skull-king/SkullKingReference";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;
const CSS_MODULE = "src/components/games/skull-king/skull-king-reference.module.css";
const HERO_ILLUSTRATION = "/images/songes-bosses/230_Le Chouque.png";

function renderReferenceHtml(): string {
    return renderToStaticMarkup(
        React.createElement(SkullKingReference, { open: true, onClose: () => undefined }),
    );
}

const roots: Root[] = [];
const containers: HTMLElement[] = [];

function mountReference() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    containers.push(container);
    act(() => {
        root.render(
            React.createElement(SkullKingReference, {
                open: true,
                onClose: () => undefined,
            }),
        );
    });
    return container;
}

function click(element: Element) {
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
});

describe("Le Chouque — fiche de référence illustrée", () => {
    it("affiche un en-tête illustré, le titre complet et des repères chiffrés", () => {
        const html = renderReferenceHtml();
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const dialog = parsed.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.querySelector("h2")?.textContent).toBe("Aide & référence — Le Chouque");

        const heroImages = Array.from(dialog?.querySelectorAll("header img") ?? []);
        const portrait = heroImages.find((img) => img.getAttribute("src") === HERO_ILLUSTRATION);
        expect(portrait, "portrait du Chouque").not.toBeUndefined();
        expect(portrait?.getAttribute("alt")).toBe("");
        expect(portrait?.closest('[aria-hidden="true"]')).not.toBeNull();
        expect(existsSync(resolve(process.cwd(), "public", HERO_ILLUSTRATION.replace(/^\//, "")))).toBe(
            true,
        );

        const heroCard = heroImages.find(
            (img) => img.getAttribute("src") === cardAssetUrl("X_SKULL_KING", 280),
        );
        expect(heroCard).not.toBeUndefined();
        expect(heroCard?.getAttribute("alt")).toBe("");

        const heroText = dialog?.querySelector("header")?.textContent ?? "";
        for (const stat of SKULL_KING_REFERENCE.stats ?? []) {
            expect(heroText).toContain(stat.label);
            expect(heroText).toContain(stat.value);
        }
        expect(heroText).toContain("Joueurs");
        expect(heroText).toContain("2 à 9");
    });

    it("affiche des vignettes réelles de cartes dans la hiérarchie et la galerie", () => {
        const html = renderReferenceHtml();
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const hierarchy = parsed.querySelector("section#skull-king-reference-hierarchie");
        expect(hierarchy).not.toBeNull();

        const expectedHierarchyCards = [
            "X_ESCAPE_1",
            "G14",
            "Y14",
            "B14",
            "K14",
            "P_ROSIE",
            "X_MERMAID_1",
            "X_SKULL_KING",
            "G00_14",
            "X_WILD15",
            "X_KRAKEN",
            "X_WHALE",
            "X_LOOT_1",
        ];
        const hierarchyImages = Array.from(hierarchy?.querySelectorAll("img") ?? []);
        expect(hierarchyImages.length).toBeGreaterThanOrEqual(expectedHierarchyCards.length);
        for (const cardId of expectedHierarchyCards) {
            const src = cardAssetUrl(cardId, 280);
            const image = hierarchyImages.find((img) => img.getAttribute("src") === src);
            expect(image, cardId).not.toBeUndefined();
            expect(image?.getAttribute("alt")?.trim().length ?? 0, cardId).toBeGreaterThan(0);
            expect(existsSync(resolve(process.cwd(), "public", src.replace(/^\//, ""))), cardId).toBe(
                true,
            );
        }

        const cards = parsed.querySelector("section#skull-king-reference-cartes");
        expect(cards).not.toBeNull();
        const cardImages = Array.from(cards?.querySelectorAll("img") ?? []);
        for (const cardId of [
            "P_MARY",
            "X_FIRST_MATE",
            "X_STINGRAY",
            "X_WALK_PLANK",
            "X_DAVY_JONES",
            "X_LAST_VOLLEY",
            "G07X",
            "G08X",
        ]) {
            const src = cardAssetUrl(cardId, 280);
            const image = cardImages.find((img) => img.getAttribute("src") === src);
            expect(image, cardId).not.toBeUndefined();
            expect(image?.getAttribute("alt")).toContain("Carte ");
        }

        const powers = parsed.querySelector("section#skull-king-reference-pouvoirs");
        expect(powers).not.toBeNull();
        for (const cardId of [
            "P_ROSIE",
            "P_BENDT",
            "P_RASCAL",
            "P_JUANITA",
            "P_HARRY",
            "P_MARY",
            "X_FIRST_MATE",
        ]) {
            const src = cardAssetUrl(cardId, 280);
            expect(
                Array.from(powers?.querySelectorAll("img") ?? []).some(
                    (img) => img.getAttribute("src") === src && img.getAttribute("alt"),
                ),
                cardId,
            ).toBe(true);
        }
    });

    it("rend des exemples de score lisibles et des blocs structurés par section", () => {
        const html = renderReferenceHtml();
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const scores = parsed.querySelector("section#skull-king-reference-scores");
        expect(scores).not.toBeNull();
        const scoreText = scores?.textContent ?? "";
        for (const needle of [
            "Pli réussi · mise 2",
            "+40 pts",
            "Pli raté · mise 2, 1 pli",
            "−10 pts",
            "Mise 0 sur 5 cartes",
            "+50 pts",
            "Mise 0 ratée sur 5 cartes",
            "−50 pts",
            "Barèmes de manche",
            "Bonus de cartes, captures et alliances",
            "À retenir",
        ]) {
            expect(scoreText, needle).toContain(needle);
        }
        expect(scores?.querySelectorAll("dl").length).toBeGreaterThanOrEqual(2);
        expect(scores?.querySelectorAll("h4").length).toBeGreaterThanOrEqual(2);
        expect(scores?.querySelector('[data-tone="good"]')?.textContent).toContain("+");
        expect(scores?.querySelector('[data-tone="bad"]')?.textContent).toContain("−");

        expect(parsed.querySelectorAll("section h3").length).toBe(
            SKULL_KING_REFERENCE.sections.length,
        );
        for (const section of SKULL_KING_REFERENCE.sections) {
            const node = parsed.querySelector(`section#skull-king-reference-${section.id}`);
            expect(node?.querySelector("h3")?.textContent).toBe(section.title);
            expect(node?.querySelector("h4")).not.toBeNull();
        }
    });

    it("la CSS module respecte la DA : jetons --da-*, sans hex, dégradé, flou ni rayon > 12 px", () => {
        const css = read(CSS_MODULE);
        expect(css).not.toMatch(HEX_COLOR);
        expect(css).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        expect(css).not.toContain("!important");
        expect(css).toContain("var(--da-");
        expect(css).toContain("@media (prefers-reduced-motion: reduce)");
        const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
        expect(reduced).toContain("transition: none");
        for (const match of css.matchAll(/border-radius:\s*([^;]+);/g)) {
            for (const value of match[1].match(/(\d+(?:\.\d+)?)px/g) ?? []) {
                expect(parseFloat(value), match[0]).toBeLessThanOrEqual(12);
            }
        }
        for (const match of css.matchAll(/url\("(\/assets\/games\/skull-king\/ui\/[^"]+)"\)/g)) {
            expect(
                existsSync(resolve(process.cwd(), "public", match[1].replace(/^\//, ""))),
                match[1],
            ).toBe(true);
        }
        expect(css).toContain("max-height: calc(100dvh - 2rem)");
        expect(css).toContain("position: sticky");
        expect(css).toContain("/assets/games/skull-king/ui/texture-parchment.svg");
        expect(css).toContain("/assets/games/skull-king/ui/compass-rose.svg");
        expect(css).toContain("/assets/games/skull-king/ui/texture-sail.svg");
        const component = read("src/components/games/skull-king/SkullKingReference.tsx");
        expect(component).not.toMatch(EMOJI);
        expect(component).not.toContain("console.log");
        expect(component).not.toContain("localStorage");
    });

    it("pilote le sommaire par ancres : onglet actif, aria-current et défilement", () => {
        const scrollIntoView = vi.fn();
        const original = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = scrollIntoView;
        try {
            mountReference();
            const nav = document.querySelector(
                'nav[aria-label="Sommaire de l\'aide et de la référence"]',
            );
            expect(nav).not.toBeNull();
            const links = Array.from(nav?.querySelectorAll("a") ?? []);
            expect(links).toHaveLength(SKULL_KING_REFERENCE.sections.length);
            expect(links[0]?.getAttribute("aria-current")).toBe("true");
            expect(links[0]?.getAttribute("data-active")).toBe("true");

            const scoresLink = links.find((link) =>
                link.textContent?.includes("Barèmes de score et bonus"),
            );
            expect(scoresLink).not.toBeUndefined();
            click(scoresLink!);
            expect(scoresLink?.getAttribute("aria-current")).toBe("true");
            expect(scoresLink?.getAttribute("data-active")).toBe("true");
            expect(links[0]?.getAttribute("aria-current")).toBeNull();
            expect(scrollIntoView).toHaveBeenCalledTimes(1);
            expect(scrollIntoView.mock.instances[0]).toBe(
                document.querySelector("section#skull-king-reference-scores"),
            );
        } finally {
            if (original) Element.prototype.scrollIntoView = original;
            else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
        }
    });

    it("garde chaque carte référencée dans le catalogue et sur disque", () => {
        const ids = new Set<string>();
        for (const section of SKULL_KING_REFERENCE.sections) {
            for (const group of section.cardGroups ?? []) {
                for (const card of group.cards) ids.add(card.id);
            }
            for (const block of section.blocks) {
                if (block.kind !== "rows") continue;
                for (const row of block.rows) {
                    if (row.cardId) ids.add(row.cardId);
                }
            }
        }
        expect(ids.size).toBeGreaterThan(30);
        for (const id of ids) {
            const src = cardAssetUrl(id, 280);
            expect(src, id).toMatch(/^\/assets\/games\/skull-king\/cards\/v1\/[A-Z0-9_]+-280\.webp$/);
            expect(existsSync(resolve(process.cwd(), "public", src.replace(/^\//, ""))), id).toBe(
                true,
            );
        }
    });
});
