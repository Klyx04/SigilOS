// @vitest-environment jsdom
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SKULL_KING_CARDS, suitNameFr } from "@/lib/games/skull-king/catalog";
import {
    SKULL_KING_CANNONBALL_NOTE,
    SKULL_KING_OPTION_COPY,
    SKULL_KING_SCORING_COPY,
    SKULL_KING_TEMPO_HINT,
    describeSkullKingTempo,
} from "@/lib/games/skull-king/lobby-copy";
import {
    SKULL_KING_PRESETS,
    SKULL_KING_TEMPO_LABELS,
} from "@/lib/games/skull-king/protocol";
import {
    SKULL_KING_REFERENCE,
    type SkullKingReferenceDoc,
} from "@/lib/games/skull-king/reference-copy";
import { SkullKingReference } from "@/components/games/skull-king/SkullKingReference";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const socketMock = vi.hoisted(() => {
    type Handler = (...args: unknown[]) => void;
    const handlers = new Map<string, Set<Handler>>();
    const socket = {
        on(event: string, handler: Handler) {
            const set = handlers.get(event) ?? new Set<Handler>();
            set.add(handler);
            handlers.set(event, set);
            return socket;
        },
        emit() {
            return socket;
        },
        disconnect() {},
        removeAllListeners() {
            handlers.clear();
            return socket;
        },
    };
    return { socket, handlers };
});

vi.mock("socket.io-client", () => ({ io: () => socketMock.socket }));

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;
const PALETTE_TAILWIND =
    /\b(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|shadow|accent|caret|divide)-(?:rose|amber|emerald|zinc|indigo|red|blue|green|yellow|slate|gray|neutral|stone|orange|lime|teal|cyan|sky|violet|purple|fuchsia|pink|white|black)(?:-\d+)?(?:\/\d+)?\b/;

function docText(doc: SkullKingReferenceDoc = SKULL_KING_REFERENCE): string {
    const parts: string[] = [doc.kicker, doc.title, doc.lead];
    for (const section of doc.sections) {
        parts.push(section.title, section.lead);
        for (const block of section.blocks) {
            if (block.kind === "paragraph" || block.kind === "note") {
                parts.push(block.text);
            } else if (block.kind === "list") {
                parts.push(...block.items);
            } else {
                for (const row of block.rows) parts.push(row.label, row.text);
            }
        }
    }
    return parts.join("\n");
}

const roots: Root[] = [];
const containers: HTMLElement[] = [];

function mount(element: React.ReactElement) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    containers.push(container);
    act(() => {
        root.render(element);
    });
    return container;
}

function click(element: Element) {
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

function buttonByLabel(container: ParentNode, label: string): HTMLButtonElement {
    const find = (scope: ParentNode) =>
        Array.from(scope.querySelectorAll("button")).find(
            (item) => item.getAttribute("aria-label") === label,
        );
    const button = find(container) ?? find(document);
    if (!button) throw new Error(`Bouton introuvable : ${label}`);
    return button;
}

function buttonByText(container: ParentNode, text: string): HTMLButtonElement {
    const find = (scope: ParentNode) =>
        Array.from(scope.querySelectorAll("button")).find(
            (item) => item.textContent?.trim() === text,
        );
    const button = find(container) ?? find(document);
    if (!button) throw new Error(`Bouton introuvable : ${text}`);
    return button;
}

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    socketMock.handlers.clear();
});

describe("Le Roi des Crânes — module de référence", () => {
    it("expose des sections typées, non vides et sans emoji", () => {
        expect(SKULL_KING_REFERENCE.id).toBe("skull-king-reference");
        expect(SKULL_KING_REFERENCE.title).toContain("référence");
        expect(SKULL_KING_REFERENCE.sections.map((section) => section.id)).toEqual([
            "deroulement",
            "hierarchie",
            "scores",
            "pouvoirs",
            "cartes",
            "chronos",
            "salon",
            "glossaire",
        ]);
        for (const section of SKULL_KING_REFERENCE.sections) {
            expect(section.title.trim().length, section.id).toBeGreaterThan(0);
            expect(section.lead.trim().length, section.id).toBeGreaterThan(0);
            expect(section.blocks.length, section.id).toBeGreaterThan(0);
            for (const block of section.blocks) {
                if (block.kind === "paragraph" || block.kind === "note") {
                    expect(block.text.trim().length).toBeGreaterThan(0);
                } else if (block.kind === "list") {
                    expect(block.items.length).toBeGreaterThan(0);
                    for (const item of block.items) expect(item.trim().length).toBeGreaterThan(0);
                } else {
                    expect(block.rows.length).toBeGreaterThan(0);
                    for (const row of block.rows) {
                        expect(row.label.trim().length).toBeGreaterThan(0);
                        expect(row.text.trim().length).toBeGreaterThan(0);
                    }
                }
            }
        }
        expect(docText()).not.toMatch(EMOJI);
        expect(docText()).not.toMatch(/<[a-z][^>]*>/i);
    });

    it("couvre le déroulement, la hiérarchie et les cas Tigresse / 0-14 / 15 joker", () => {
        const text = docText();
        expect(text).toContain("10 manches");
        expect(text).toContain("Mise simultanée");
        expect(text).toContain("contrat exact");
        expect(text).toContain("Pirate > Sirène > Chouque > atout (Pavillon du Chouque) > couleur demandée > autres");
        expect(text).toContain("Pirate bat Sirène, Sirène bat le Chouque, le Chouque bat Pirate");
        expect(text).toContain("la Sirène gagne toujours");
        expect(text).toContain("Déclare Pirate ou Fuite à la pose");
        expect(text).toContain("Déclare 0 ou 14 à la pose");
        expect(text).toContain("Valeur 15 et couleur joker");
        expect(text).toContain("jamais le Pavillon du Chouque");
        for (const suit of ["G", "Y", "B", "K"] as const) {
            expect(text).toContain(suitNameFr(suit));
        }
    });

    it("reprend les barèmes Classique, Rascal, Cannonball et tous les bonus", () => {
        const text = docText();
        expect(text).toContain("+20 points par pli annoncé");
        expect(text).toContain("−10 points par pli d'écart");
        expect(text).toContain("+10 points par carte distribuée");
        expect(text).toContain("−10 points par carte distribuée");
        expect(text).toContain("10 points par carte distribuée (10 × cartes) + 100 % des bonus");
        expect(text).toContain("5 points par carte distribuée");
        expect(text).toContain("Math.round");
        expect(text).toContain("15 points par carte distribuée si la mise est exacte, 0 sinon");
        expect(text).toContain("Choix simultané après révélation des mises");
        expect(text).toContain("Grapeshot");
        expect(text).toContain("Cannonball");
        expect(text).toContain("+10 par 14");
        expect(text).toContain("+20, dans un pli gagné par le joueur");
        expect(text).toContain("+5 par 8 supplémentaire capturé");
        expect(text).toContain("−5 par 7 supplémentaire capturé");
        expect(text).toContain("+20 par Sirène");
        expect(text).toContain("+30 par Pirate");
        expect(text).toContain("+40");
        expect(text).toContain("+30 ; Kaponor (Second du Chouque) ne rapporte aucun bonus");
        expect(text).toContain("DEUX mises sont exactes");
        expect(text).toContain("+20 au joueur de l'Œuf de Kokoko et +20 au gagnant");
        expect(text).toContain("+20 par Créature marine détruite");
        expect(text).toContain("0, 10 ou 20 points pariés");
        expect(text).toContain(SKULL_KING_SCORING_COPY.classic.help);
        expect(text).toContain(SKULL_KING_SCORING_COPY.rascal.help);
    });

    it("détaille les 5 pirates, La Tisseuse et le Second du Roi", () => {
        const text = docText();
        expect(text).toContain("Jack Martel");
        expect(text).toContain("Désigner n'importe quel joueur, soi inclus, pour entamer le pli suivant");
        expect(text).toContain("Pilpoil");
        expect(text).toContain("Piocher 2 cartes");
        expect(text).toContain("défausser 2 cartes face cachée");
        expect(text).toContain("Gros Bob");
        expect(text).toContain("Parie 0, 10 ou 20 points");
        expect(text).toContain("Nomoon");
        expect(text).toContain("Regarder en privé les cartes de la pioche non distribuée");
        expect(text).toContain("L'Égorgeur");
        expect(text).toContain("Ajuster sa mise de ±1");
        expect(text).toContain("Seul pouvoir utilisable après le dernier pli");
        expect(text).toContain("Mamie Voudou");
        expect(text).toContain("carte au hasard de sa main");
        expect(text).toContain("Kaponor, Second du Chouque");
        expect(text).toContain("copier les pouvoirs des Pirates capturés");
        expect(text).toContain("Tigrokoko n'a pas de pouvoir");
    });

    it("liste les cartes spéciales du catalogue, les avancées et les légendaires", () => {
        const text = docText();
        for (const card of SKULL_KING_CARDS) {
            if (card.kind === "special") {
                expect(text, card.nameFr).toContain(card.nameFr);
            }
        }
        for (const needle of [
            "70 cartes de base",
            "4 cartes avancées (74 au total)",
            "19 cartes légendaires (93 au total)",
            "La Tortue Colossale de Moon",
            "La Baleine de Moon",
            "Œuf de Kokoko",
            "Mamie Voudou",
            "Kaponor, Second du Chouque",
            "La Raie de Moon (Raie tachetée)",
            "La Planche du Chouque",
            "Le Casier des Noyés",
            "La Dernière Salve du Chouque",
            "Le 15 de Moon",
            "0/14 du Cycle de Moon",
            "7 et 8 de la Marée",
            "Créatures marines",
        ]) {
            expect(text, needle).toContain(needle);
        }
    });

    it("aligne chronos, presets et options de salon sur lobby-copy et protocol", () => {
        const text = docText();
        expect(text).toContain("Mise 30 s · Carte 20 s · Pouvoirs 20 s · Scores 20 s.");
        expect(text).toContain("30 s par joueur et par partie");
        for (const tempo of ["tranquille", "normal", "rapide"] as const) {
            expect(text).toContain(SKULL_KING_TEMPO_LABELS[tempo]);
            expect(text).toContain(describeSkullKingTempo(tempo));
        }
        expect(text).toContain("Mise 30 s · Carte 20 s + réserve 30 s · Pouvoirs 20 s · Scores 20 s.");
        expect(text).toContain("Mise 60 s");
        expect(text).toContain("Mise 18 s");
        expect(text).toContain(SKULL_KING_TEMPO_HINT);
        for (const copy of Object.values(SKULL_KING_OPTION_COPY)) {
            expect(text).toContain(copy.label);
            expect(text).toContain(copy.help);
        }
        expect(text).toContain(SKULL_KING_CANNONBALL_NOTE);
        for (const preset of SKULL_KING_PRESETS) {
            expect(text).toContain(preset.label);
            expect(text).toContain(preset.cards);
            expect(text).toContain(preset.description);
        }
        expect(text).toContain("Preset Mousse — 70 cartes");
        expect(text).toContain("Preset Flibustier — 74 cartes + pouvoirs");
        expect(text).toContain("Preset Capitaine du Chouque — 93 cartes + pouvoirs");
        expect(text).toContain("De 2 à 9 joueurs");
    });

    it("contient un glossaire français et les alias officiels utiles", () => {
        const text = docText();
        for (const needle of [
            "Pli (Trick)",
            "Manche (Round)",
            "Mise (Bid)",
            "Couleur demandée (Lead suit)",
            "Atout (Trump)",
            "Chouque (Skull King)",
            "Fuite / Repli (Escape)",
            "Œuf de Kokoko (Loot)",
            "Dernière salve (The Last Volley)",
            "Second (First Mate)",
            "Créature marine (Sea Monster)",
            "Rascal scoring",
            "Grapeshot / Cannonball",
            "Kaponor",
            "Planche du Chouque",
            "Raie tachetée",
        ]) {
            expect(text, needle).toContain(needle);
        }
    });
});

describe("Le Roi des Crânes — composant Aide & référence", () => {
    it("rend une modale accessible fermée puis ouverte (SSR)", () => {
        expect(
            renderToStaticMarkup(
                React.createElement(SkullKingReference, {
                    open: false,
                    onClose: () => undefined,
                }),
            ),
        ).toBe("");

        const html = renderToStaticMarkup(
            React.createElement(SkullKingReference, {
                open: true,
                onClose: () => undefined,
            }),
        );
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const dialog = parsed.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.getAttribute("aria-modal")).toBe("true");
        expect(dialog?.getAttribute("aria-labelledby")).toBe("skull-king-reference-title");
        expect(dialog?.getAttribute("aria-describedby")).toBe("skull-king-reference-desc");
        expect(dialog?.querySelector("h2")?.textContent).toBe(SKULL_KING_REFERENCE.title);
        expect(dialog?.querySelector("h2")?.textContent).toContain("Le Chouque");
        expect(dialog?.textContent).toContain(SKULL_KING_REFERENCE.lead);

        const nav = dialog?.querySelector('nav[aria-label="Sommaire de l\'aide et de la référence"]');
        expect(nav).not.toBeNull();
        const links = Array.from(nav?.querySelectorAll("a") ?? []);
        expect(links).toHaveLength(SKULL_KING_REFERENCE.sections.length);
        for (const [index, section] of SKULL_KING_REFERENCE.sections.entries()) {
            const link = links[index];
            expect(link.textContent).toBe(section.title);
            const href = link.getAttribute("href");
            expect(href).toBe(`#skull-king-reference-${section.id}`);
            const target = parsed.querySelector(`section${href ?? ""}`);
            expect(target, href ?? section.id).not.toBeNull();
            expect(target?.querySelector("h3")?.textContent).toBe(section.title);
        }
        expect(dialog?.querySelector('button[aria-label="Fermer l\'aide et la référence"]')).not.toBeNull();
        expect(dialog?.textContent).toContain("Fermer");
        expect(html).not.toMatch(HEX_COLOR);
        expect(html).not.toMatch(EMOJI);
    });

    it("ferme par le bouton d'en-tête, le bouton Fermer, Échap et le fond", () => {
        const onClose = vi.fn();
        const container = mount(
            React.createElement(SkullKingReference, { open: true, onClose }),
        );
        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        // Portail hors du conteneur d'origine, sous un hôte DA dans document.body.
        expect(container.querySelector('[role="dialog"]')).toBeNull();
        expect(dialog?.closest(".da-minijeux-dialog-portal")).not.toBeNull();
        expect(dialog?.closest('[data-da="wakfu"]')).not.toBeNull();
        expect(document.activeElement).toBe(dialog);

        click(buttonByLabel(container, "Fermer l'aide et la référence"));
        expect(onClose).toHaveBeenCalledTimes(1);

        click(buttonByText(container, "Fermer"));
        expect(onClose).toHaveBeenCalledTimes(2);

        act(() => {
            document.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
            );
        });
        expect(onClose).toHaveBeenCalledTimes(3);

        const backdrop = document.querySelector(".da-minijeux-dialog-backdrop");
        expect(backdrop).not.toBeNull();
        act(() => {
            dialog!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        });
        expect(onClose).toHaveBeenCalledTimes(3);
        act(() => {
            backdrop!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        });
        expect(onClose).toHaveBeenCalledTimes(4);
    });

    it("garde le focus dans la modale au clavier (Tab)", () => {
        const container = mount(
            React.createElement(SkullKingReference, { open: true, onClose: () => undefined }),
        );
        const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
        const closeBtn = buttonByLabel(container, "Fermer l'aide et la référence");
        closeBtn.focus();
        expect(document.activeElement).toBe(closeBtn);
        act(() => {
            document.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
            );
        });
        expect(dialog.contains(document.activeElement)).toBe(true);
        act(() => {
            document.dispatchEvent(
                new KeyboardEvent("keydown", {
                    key: "Tab",
                    shiftKey: true,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        });
        expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it("respecte la DA et ne laisse aucun debug dans le composant", () => {
        const source = read("src/components/games/skull-king/SkullKingReference.tsx");
        expect(source).not.toContain("console.log");
        expect(source).not.toContain("localStorage");
        expect(source).not.toMatch(HEX_COLOR);
        expect(source).not.toMatch(EMOJI);
        expect(source).not.toMatch(PALETTE_TAILWIND);
        expect(source).not.toContain("backdrop-blur");
        expect(source).not.toMatch(/rounded-(?:2xl|3xl|\[[^\]]+\])/);
        expect(source).not.toMatch(/linear-gradient|radial-gradient/);
        expect(source).not.toContain("style={");
    });
});

describe("Le Roi des Crânes — bouton Règles dans la partie", () => {
    let gameRoot: Root | null = null;
    let gameContainer: HTMLElement | null = null;

    beforeEach(() => {
        gameContainer = document.createElement("div");
        document.body.appendChild(gameContainer);
        gameRoot = createRoot(gameContainer);
        act(() => {
            gameRoot!.render(
                React.createElement(SkullKingGame, {
                    guildId: "g-1",
                    userId: "u-self",
                    initialRoomId: "SK-TABLE1",
                }),
            );
        });
    });

    afterEach(() => {
        if (gameRoot) {
            act(() => gameRoot!.unmount());
            gameRoot = null;
        }
        gameContainer?.remove();
        gameContainer = null;
    });

    it("regroupe tutoriel, référence, aide-mémoire et raccourcis dans un seul menu Aide", () => {
        const container = gameContainer!;
        // Plus de boutons séparés RÈGLES / COMMENT JOUER ? dans l'en-tête.
        expect(
            Array.from(container.querySelectorAll("button")).some(
                (button) => button.textContent?.trim() === "Règles",
            ),
        ).toBe(false);
        expect(
            Array.from(container.querySelectorAll("button")).some(
                (button) => button.textContent?.trim() === "Comment jouer ?",
            ),
        ).toBe(false);
        const helpButton = container.querySelector<HTMLButtonElement>(
            'button[aria-label="Aide"]',
        );
        expect(helpButton).toBeTruthy();
        expect(helpButton?.getAttribute("aria-haspopup")).toBe("menu");
        expect(document.querySelector('[role="dialog"]')).toBeNull();

        click(helpButton!);
        const menu = document.querySelector('[role="menu"][aria-label="Aide"]');
        expect(menu).not.toBeNull();
        for (const label of ["Tutoriel", "Règles & référence", "Aide-mémoire", "Raccourcis"]) {
            expect(menu?.textContent).toContain(label);
        }
        const rulesItem = buttonByLabel(container, "Aide et référence du jeu");
        expect(rulesItem.getAttribute("aria-label")).toBe("Aide et référence du jeu");
        click(rulesItem);
        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.querySelector("h2")?.textContent).toBe(SKULL_KING_REFERENCE.title);
        expect(dialog?.textContent).toContain("Barèmes de score et bonus");
        expect(dialog?.textContent).toContain("Chronos et réserve");

        click(buttonByLabel(container, "Fermer l'aide et la référence"));
        expect(document.querySelector('[role="dialog"]')).toBeNull();

        click(helpButton!);
        click(buttonByLabel(container, "Aide et référence du jeu"));
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
        act(() => {
            document.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
            );
        });
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        click(helpButton!);
        expect(buttonByLabel(container, "Aide et tutoriel")).toBeTruthy();
    });
});
