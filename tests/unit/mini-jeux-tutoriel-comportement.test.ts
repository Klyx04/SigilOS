// @vitest-environment jsdom
import { act } from "react";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MiniGameTutorial } from "@/components/games/tutorial/MiniGameTutorial";
import { useMiniGameTutorial } from "@/components/games/tutorial/useMiniGameTutorial";
import type { TutorialDeck } from "@/lib/games/tutorials";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
    return {
        root,
        rerender: (next: React.ReactElement) =>
            act(() => {
                root.render(next);
            }),
        unmount: () =>
            act(() => {
                root.unmount();
            }),
    };
}

function key(target: EventTarget, value: string, init: KeyboardEventInit = {}) {
    act(() => {
        target.dispatchEvent(
            new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...init }),
        );
    });
}

function click(element: Element) {
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

function dialog(): HTMLElement | null {
    return document.body.querySelector('[role="dialog"]');
}

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    window.localStorage.clear();
    vi.restoreAllMocks();
});

describe("MiniGameTutorial — comportement accessible", () => {
    it("rend un dialogue modal, navigue aux flèches / Entrée et piège le focus", () => {
        const opener = document.createElement("button");
        opener.textContent = "Ouvrir";
        document.body.appendChild(opener);
        opener.focus();

        const onClose = vi.fn();
        mount(
            React.createElement(MiniGameTutorial, {
                gameId: "bomb",
                open: true,
                onClose,
                viewerKey: "user-1",
                persist: false,
            }),
        );

        const node = dialog();
        expect(node).toBeTruthy();
        expect(node?.getAttribute("aria-modal")).toBe("true");
        const labelledBy = node?.getAttribute("aria-labelledby");
        expect(labelledBy).toBeTruthy();
        const title = document.getElementById(labelledBy!);
        expect(title?.textContent).toContain("Comment jouer à Sigil-Bomb");
        expect(document.activeElement).toBe(title);
        expect(node?.textContent).toContain("Étape 1/6");

        key(node!, "ArrowRight");
        expect(dialog()?.textContent).toContain("Étape 2/6");
        key(node!, "ArrowLeft");
        expect(dialog()?.textContent).toContain("Étape 1/6");
        key(node!, "Enter");
        expect(dialog()?.textContent).toContain("Étape 2/6");

        // Piège de focus : Tab sur le dernier élément revient au premier.
        const focusable = Array.from(
            node!.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
        );
        expect(focusable.length).toBeGreaterThan(2);
        focusable[focusable.length - 1].focus();
        key(focusable[focusable.length - 1], "Tab");
        expect(document.activeElement).toBe(focusable[0]);
        key(focusable[0], "Tab", { shiftKey: true });
        expect(document.activeElement).toBe(focusable[focusable.length - 1]);

        // Échap ferme sans bloquer et rend le focus à l'ouvreur.
        expect(onClose).not.toHaveBeenCalled();
        key(dialog()!, "Escape");
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("restaure le focus au bouton d'ouverture quand le parent ferme", () => {
        const opener = document.createElement("button");
        opener.textContent = "Ouvrir";
        document.body.appendChild(opener);
        opener.focus();

        function Harness() {
            const [open, setOpen] = React.useState(true);
            return React.createElement(MiniGameTutorial, {
                gameId: "bomb",
                open,
                onClose: () => setOpen(false),
                viewerKey: "user-1",
                persist: false,
            });
        }
        mount(React.createElement(Harness));
        expect(dialog()).toBeTruthy();
        key(dialog()!, "Escape");
        expect(dialog()).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it("persiste la version vue (Passer = skipped, C'est parti = completed)", () => {
        const deck: TutorialDeck = {
            gameId: "guesser",
            version: 3,
            estimatedSeconds: 20,
            kicker: "Test",
            title: "Tutoriel test",
            subtitle: "Deux étapes",
            steps: [
                {
                    id: "un",
                    kind: "narrative",
                    title: "Étape une",
                    body: "Un contenu de test suffisamment long pour être lisible.",
                    scene: "guesser-tile",
                },
                {
                    id: "deux",
                    kind: "tip",
                    title: "Étape deux",
                    body: "Un second contenu de test suffisamment long pour être lisible.",
                    scene: "guesser-map",
                },
            ],
        };
        const onClose = vi.fn();
        const mounted = mount(
            React.createElement(MiniGameTutorial, {
                gameId: "guesser",
                deck,
                open: true,
                onClose,
                viewerKey: "user-42",
            }),
        );
        const passButton = Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "Passer",
        );
        expect(passButton).toBeTruthy();
        click(passButton!);
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(
            JSON.parse(window.localStorage.getItem("sigilos:mg-tutorial:v1:guesser:user-42") ?? "{}"),
        ).toMatchObject({ seenVersion: 3, skippedAt: expect.any(String) });

        mounted.rerender(
            React.createElement(MiniGameTutorial, {
                gameId: "guesser",
                deck,
                open: true,
                onClose,
                viewerKey: "user-42",
            }),
        );
        const nextButton = Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent?.includes("Suivant"),
        );
        click(nextButton!);
        const finishButton = Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent?.includes("C'est parti"),
        );
        expect(finishButton).toBeTruthy();
        click(finishButton!);
        const saved = JSON.parse(
            window.localStorage.getItem("sigilos:mg-tutorial:v1:guesser:user-42") ?? "{}",
        );
        expect(saved.seenVersion).toBe(3);
        expect(saved.completedAt).toEqual(expect.any(String));
    });

    it("donne un retour immédiat aria-live sur les micro-démos", () => {
        mount(
            React.createElement(MiniGameTutorial, {
                gameId: "bomb",
                open: true,
                onClose: () => {},
                viewerKey: "user-1",
                persist: false,
            }),
        );
        key(dialog()!, "ArrowRight");
        expect(dialog()?.textContent).toContain("Étape 2/6");
        const feedback = dialog()?.querySelector(".da-mg-demo-feedback");
        expect(feedback).toBeTruthy();
        expect(feedback?.getAttribute("role")).toBe("status");
        expect(feedback?.getAttribute("aria-live")).toBe("polite");
        const wrong = Array.from(dialog()!.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "BOUFTOU",
        );
        const right = Array.from(dialog()!.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "LARVE",
        );
        expect(wrong && right).toBeTruthy();
        click(wrong!);
        expect(feedback?.textContent).toContain("ne contient pas");
        click(right!);
        expect(feedback?.textContent).toContain("Bien vu");
    });

    it("anime les micro-démos Atelier et Guesser avec un retour immédiat", () => {
        mount(
            React.createElement(MiniGameTutorial, {
                gameId: "atelier",
                open: true,
                onClose: () => {},
                viewerKey: "local",
                persist: false,
            }),
        );
        key(document.activeElement!, "ArrowRight");
        key(document.activeElement!, "ArrowRight");
        expect(dialog()?.textContent).toContain("Étape 3/6");
        const atelierRight = Array.from(dialog()!.querySelectorAll("button")).find((button) =>
            button.textContent?.includes("Racine de Mandragore"),
        );
        expect(atelierRight).toBeTruthy();
        click(atelierRight!);
        expect(dialog()?.querySelector(".da-mg-demo-feedback")?.textContent).toContain("Exact");

        const firstRoot = roots.shift();
        const firstContainer = containers.shift();
        act(() => firstRoot?.unmount());
        firstContainer?.remove();
        document.body.innerHTML = "";

        mount(
            React.createElement(MiniGameTutorial, {
                gameId: "guesser",
                open: true,
                onClose: () => {},
                viewerKey: "local",
                persist: false,
            }),
        );
        key(document.activeElement!, "ArrowRight");
        key(document.activeElement!, "ArrowRight");
        expect(dialog()?.textContent).toContain("Étape 3/6");
        const guesserRight = Array.from(dialog()!.querySelectorAll("button")).find((button) =>
            button.getAttribute("aria-label")?.includes("Place du village"),
        );
        expect(guesserRight).toBeTruthy();
        click(guesserRight!);
        expect(dialog()?.querySelector(".da-mg-demo-feedback")?.textContent).toContain("Bien joué");
    });

    it("anime la micro-démo Skull King (mini-pli Pirate / Sirène / Roi des Crânes)", () => {
        mount(
            React.createElement(MiniGameTutorial, {
                gameId: "skullking",
                open: true,
                onClose: () => {},
                viewerKey: "local",
                persist: false,
            }),
        );
        expect(dialog()?.textContent).toContain("Étape 1/7");
        key(document.activeElement!, "ArrowRight");
        key(document.activeElement!, "ArrowRight");
        key(document.activeElement!, "ArrowRight");
        expect(dialog()?.textContent).toContain("Étape 4/7");
        const feedback = dialog()?.querySelector(".da-mg-demo-feedback");
        expect(feedback?.getAttribute("role")).toBe("status");
        expect(feedback?.getAttribute("aria-live")).toBe("polite");
        const wrong = Array.from(dialog()!.querySelectorAll("button")).find((button) =>
            button.getAttribute("aria-label")?.includes("Pirate"),
        );
        const right = Array.from(dialog()!.querySelectorAll("button")).find((button) =>
            button.getAttribute("aria-label")?.includes("Sirène"),
        );
        expect(wrong && right).toBeTruthy();
        click(wrong!);
        expect(feedback?.textContent).toContain("ne remporte pas ce pli");
        click(right!);
        expect(feedback?.textContent).toContain("Bien joué");
        expect(feedback?.textContent?.toLowerCase()).toContain("sirène");
    });

    it("coupe les transitions et passe en qualité basse avec reduced-motion", () => {
        const matchMedia = vi.fn().mockReturnValue({
            matches: true,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            addListener: vi.fn(),
            removeListener: vi.fn(),
        });
        Object.defineProperty(window, "matchMedia", {
            writable: true,
            configurable: true,
            value: matchMedia,
        });
        mount(
            React.createElement(MiniGameTutorial, {
                gameId: "atelier",
                open: true,
                onClose: () => {},
                viewerKey: "local",
                persist: false,
            }),
        );
        const backdrop = document.body.querySelector(".da-mg-tutorial-backdrop");
        expect(backdrop?.getAttribute("data-reduced")).toBe("true");
        expect(backdrop?.getAttribute("data-quality")).toBe("low");
    });
});

describe("useMiniGameTutorial — ouverture automatique seulement hors partie", () => {
    function Harness({ canAutoOpen }: { canAutoOpen: boolean }) {
        const tutorial = useMiniGameTutorial({
            gameId: "atelier",
            viewerKey: "user-7",
            canAutoOpen,
        });
        return React.createElement(
            React.Fragment,
            null,
            React.createElement(
                "button",
                { type: "button", onClick: tutorial.openTutorial },
                "Ouvrir",
            ),
            tutorial.open
                ? React.createElement(MiniGameTutorial, {
                      gameId: "atelier",
                      open: true,
                      onClose: tutorial.closeTutorial,
                      viewerKey: "user-7",
                  })
                : null,
        );
    }

    it("ne s'ouvre jamais en partie et ne s'auto-ouvre qu'une fois par version", () => {
        const mounted = mount(React.createElement(Harness, { canAutoOpen: false }));
        expect(dialog()).toBeNull();

        // Entrée dans le lobby : première visite => ouverture automatique.
        mounted.rerender(React.createElement(Harness, { canAutoOpen: true }));
        expect(dialog()).toBeTruthy();
        expect(dialog()?.textContent).toContain("Comment jouer à L'Atelier");

        // Fermeture : la version est mémorisée, plus de réouverture automatique.
        key(dialog()!, "Escape");
        expect(dialog()).toBeNull();
        expect(
            JSON.parse(window.localStorage.getItem("sigilos:mg-tutorial:v1:atelier:user-7") ?? "{}")
                .seenVersion,
        ).toBe(1);

        mounted.rerender(React.createElement(Harness, { canAutoOpen: false }));
        mounted.rerender(React.createElement(Harness, { canAutoOpen: true }));
        expect(dialog()).toBeNull();

        // Le bouton manuel reste disponible à tout moment.
        const manual = Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent === "Ouvrir",
        );
        click(manual!);
        expect(dialog()).toBeTruthy();
        key(dialog()!, "Escape");
        expect(dialog()).toBeNull();
    });
});
